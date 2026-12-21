import type { SupabaseClient } from '@supabase/supabase-js';
import nodemailer from 'nodemailer';
import PDFDocument from 'pdfkit';
import { BRAND_LOGO_PNG } from './brand-logo.js';

/** As shown on www.saplaya.org. */
export const MOTTO = 'You order, We deliver';
const COMPANY_LINE = 'Dodoma, Tanzania  ·  info@saplaya.org  ·  +255 752 444 010  ·  www.saplaya.org';
const EMAIL_LOGO_URL = 'https://www.saplaya.org/email-logo.png';
const GOLD = '#C9A227';

/**
 * Receipt and invoice email for every order that has an email address.
 * The email body is the receipt; the invoice is attached as a PDF.
 * Sent once per order (orders.documents_emailed_at), and only when email is configured
 * (EMAIL_USER and EMAIL_PASSWORD, with EMAIL_HOST / EMAIL_PORT / EMAIL_SECURE / EMAIL_FROM).
 */

export type OrderDocumentLine = { name: string; qty: number; unit: string; packaging: string | null; unitPrice: number; total: number };

export type OrderDocument = {
  orderId: string;
  reference: string;
  invoiceNumber: string;
  createdAt: Date;
  customer: { name: string; email: string; phone: string | null };
  recipient: { name: string; phone: string | null } | null;
  address: string | null;
  delivery: string;
  note: string | null;
  lines: OrderDocumentLine[];
  subtotal: number;
  deliveryFee: number;
  /** Promo discount, 0 when none. */
  discount?: number;
  promoCode?: string | null;
  total: number;
  payment:
    | { kind: 'on_delivery' }
    | { kind: 'paid'; provider: string; paidAt: Date | null; amount: number | null; currency: string | null };
};

const GREEN = '#2E7D32';
const TIME_ZONE = 'Africa/Dar_es_Salaam';
const PACKAGING: Record<string, string> = { essential: 'Essential', classic: 'Classic', premium: 'Premium' };
const PROVIDERS: Record<string, string> = { pesapal: 'Pesapal', snippe: 'mobile money', stripe: 'card', paypal: 'PayPal' };

export function formatTzs(amount: number) {
  return `TZS ${Math.round(amount).toLocaleString('en-US')}`;
}

function formatMoney(amount: number, currency: string) {
  return currency === 'TZS' ? formatTzs(amount) : `${currency} ${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDate(date: Date, withTime = true) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE, day: 'numeric', month: 'short', year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' as const } : {}),
  }).format(date);
}

function formatQty(qty: number) {
  return Number.isInteger(qty) ? String(qty) : qty.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

/** "Emergency delivery, 18 Dec 2026, 21:30" style wording for the delivery choice. */
export function deliveryWording(window: string, requestedAt: Date | null) {
  if (window === 'morning') return 'Morning window (07:00 to 10:00)';
  if (window === 'evening') return 'Evening window (15:00 to 18:00)';
  if (window === 'emergency') return requestedAt ? `Emergency delivery at ${formatDate(requestedAt)}` : 'Emergency delivery, as soon as it is packed';
  if (window === 'custom') return requestedAt ? `Custom delivery at ${formatDate(requestedAt)}` : 'Custom delivery';
  const match = /^(\d+)([hd])$/.exec(window);
  if (match) return `Within ${match[1]} ${match[2] === 'h' ? 'hours' : 'days'}`;
  return window;
}

function paymentWording(document: OrderDocument) {
  if (document.payment.kind === 'on_delivery') return `Pay on delivery: ${formatTzs(document.total)} due when your order arrives`;
  const { provider, paidAt, amount, currency } = document.payment;
  const paid = amount !== null && currency ? formatMoney(amount, currency) : formatTzs(document.total);
  return `Paid ${paid} online with ${PROVIDERS[provider] ?? provider}${paidAt ? ` on ${formatDate(paidAt)}` : ''}`;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}

export function receiptSubject(document: OrderDocument) {
  return document.payment.kind === 'paid'
    ? `Your Saplaya receipt and invoice, order ${document.reference}`
    : `Your Saplaya order ${document.reference}: receipt and invoice`;
}

export function receiptText(document: OrderDocument) {
  return [
    `Hello ${document.customer.name},`,
    '',
    `Thank you for your order ${document.reference}, placed ${formatDate(document.createdAt)}.`,
    '',
    ...document.lines.map((line) => `${line.name}${line.packaging ? ` (${line.packaging})` : ''}: ${formatQty(line.qty)} ${line.unit} x ${formatTzs(line.unitPrice)} = ${formatTzs(line.total)}`),
    '',
    `Items: ${formatTzs(document.subtotal)}`,
    `Delivery: ${document.deliveryFee > 0 ? formatTzs(document.deliveryFee) : 'Free'}`,
    ...(document.discount ? [`Promo ${document.promoCode ?? ''}: -${formatTzs(document.discount)}`] : []),
    `Total: ${formatTzs(document.total)}`,
    '',
    paymentWording(document),
    `Delivery: ${document.delivery}`,
    ...(document.address ? [`Address: ${document.address}`] : []),
    ...(document.note ? [`Note for the rider: ${document.note}`] : []),
    '',
    `Your invoice ${document.invoiceNumber} is attached.`,
    '',
    'Saplaya',
  ].join('\n');
}

export function receiptHtml(document: OrderDocument) {
  const e = escapeHtml;
  const rows = document.lines.map((line) => `
        <tr>
          <td style="padding:8px 0;border-bottom:1px solid #eee">${e(line.name)}${line.packaging ? `<br><span style="color:#666;font-size:12px">${e(line.packaging)} packaging</span>` : ''}</td>
          <td style="padding:8px 0;border-bottom:1px solid #eee;text-align:right;white-space:nowrap">${e(formatQty(line.qty))} ${e(line.unit)} x ${e(formatTzs(line.unitPrice))}</td>
          <td style="padding:8px 0;border-bottom:1px solid #eee;text-align:right;white-space:nowrap;font-weight:bold">${e(formatTzs(line.total))}</td>
        </tr>`).join('');
  const paid = document.payment.kind === 'paid';
  return `<!DOCTYPE html>
<html><body style="margin:0;background:#f5f7f5;font-family:Arial,Helvetica,sans-serif;color:#1b1b1b">
  <div style="max-width:600px;margin:0 auto;padding:24px">
    <div style="background:${GREEN};color:#fff;border-radius:14px 14px 0 0;padding:20px 24px;border-bottom:3px solid #FFD54F">
      <table role="presentation" style="border-collapse:collapse"><tr>
        <td style="padding:0 14px 0 0;vertical-align:middle"><img src="${EMAIL_LOGO_URL}" width="52" height="52" alt="Saplaya" style="display:block;border:0;border-radius:12px"></td>
        <td style="vertical-align:middle">
          <div style="font-family:Georgia,'Times New Roman',serif;font-size:24px;font-weight:bold;letter-spacing:0.5px">Saplaya</div>
          <div style="font-family:Georgia,'Times New Roman',serif;font-size:13px;font-style:italic;color:#FFD54F">${MOTTO}</div>
          <div style="font-size:13px;margin-top:3px;color:#E8F5E9">${paid ? 'Payment receipt' : 'Order receipt'} &middot; Order ${e(document.reference)}</div>
        </td>
      </tr></table>
    </div>
    <div style="background:#fff;border-radius:0 0 14px 14px;padding:24px">
      <p style="margin:0 0 12px">Hello ${e(document.customer.name)},</p>
      <p style="margin:0 0 16px">Thank you for your order, placed ${e(formatDate(document.createdAt))}. Your invoice ${e(document.invoiceNumber)} is attached as a PDF.</p>
      <table style="width:100%;border-collapse:collapse;font-size:14px">${rows}
        <tr><td colspan="2" style="padding:8px 0;text-align:right">Items</td><td style="padding:8px 0;text-align:right">${e(formatTzs(document.subtotal))}</td></tr>
        <tr><td colspan="2" style="padding:4px 0;text-align:right">Delivery</td><td style="padding:4px 0;text-align:right">${e(document.deliveryFee > 0 ? formatTzs(document.deliveryFee) : 'Free')}</td></tr>
        ${document.discount ? `<tr><td colspan="2" style="padding:4px 0;text-align:right">Promo ${e(document.promoCode ?? '')}</td><td style="padding:4px 0;text-align:right">-${e(formatTzs(document.discount))}</td></tr>` : ''}
        <tr><td colspan="2" style="padding:8px 0;text-align:right;font-weight:bold;font-size:16px">Total</td><td style="padding:8px 0;text-align:right;font-weight:bold;font-size:16px;color:${GREEN}">${e(formatTzs(document.total))}</td></tr>
      </table>
      <div style="margin-top:16px;padding:12px 14px;border-radius:10px;background:${paid ? '#E8F5E9' : '#FFF8E1'};font-size:14px">${e(paymentWording(document))}</div>
      <p style="margin:16px 0 0;font-size:14px"><strong>Delivery:</strong> ${e(document.delivery)}</p>
      ${document.recipient ? `<p style="margin:6px 0 0;font-size:14px"><strong>For:</strong> ${e(document.recipient.name)}${document.recipient.phone ? `, ${e(document.recipient.phone)}` : ''}</p>` : ''}
      ${document.address ? `<p style="margin:6px 0 0;font-size:14px"><strong>Address:</strong> ${e(document.address)}</p>` : ''}
      ${document.note ? `<p style="margin:6px 0 0;font-size:14px"><strong>Note for the rider:</strong> ${e(document.note)}</p>` : ''}
    </div>
    <p style="margin:14px 0 0;text-align:center;font-size:12px;color:#6b6b6b">${e(COMPANY_LINE)}</p>
  </div>
</body></html>`;
}

/** The invoice as a PDF (A4). */
export function invoicePdf(document: OrderDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({ size: 'A4', margin: 50, info: { Title: `Invoice ${document.invoiceNumber}`, Author: 'Saplaya' } });
    const chunks: Buffer[] = [];
    pdf.on('data', (chunk: Buffer) => chunks.push(chunk));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);

    const left = 50;
    const right = pdf.page.width - 50;
    const width = right - left;
    const paid = document.payment.kind === 'paid';

    // Letterhead: the mark, the name in a classic serif, company details, and a gold rule.
    pdf.image(BRAND_LOGO_PNG, left, 36, { width: 54, height: 54 });
    pdf.fillColor(GREEN).font('Times-Bold').fontSize(26).text('Saplaya', left + 66, 40, { lineBreak: false });
    pdf.fillColor('#8D6E00').font('Times-Italic').fontSize(11).text(MOTTO, left + 67, 70, { lineBreak: false });
    pdf.fillColor(GREEN).font('Times-Bold').fontSize(22).text('INVOICE', left, 42, { width, align: 'right', characterSpacing: 2 });
    pdf.moveTo(left, 102).lineTo(right, 102).lineWidth(1.5).strokeColor(GOLD).stroke();
    pdf.moveTo(left, 105).lineTo(right, 105).lineWidth(0.5).strokeColor(GOLD).stroke();
    pdf.lineWidth(1);
    // Footer on every page.
    const footer = () => {
      const bottom = pdf.page.height - 40;
      const keepY = pdf.y;
      const keepMargin = pdf.page.margins.bottom;
      pdf.page.margins.bottom = 0;
      pdf.moveTo(left, bottom - 10).lineTo(right, bottom - 10).lineWidth(0.5).strokeColor(GOLD).stroke();
      pdf.lineWidth(1);
      pdf.fillColor('#6B6B6B').font('Helvetica').fontSize(8).text(COMPANY_LINE, left, bottom - 2, { width, align: 'center', lineBreak: false });
      pdf.page.margins.bottom = keepMargin;
      pdf.y = keepY;
      pdf.fillColor('#1B1B1B').font('Helvetica').fontSize(10);
    };
    footer();
    pdf.on('pageAdded', footer);

    pdf.fillColor('#1B1B1B').font('Helvetica').fontSize(10);
    let y = 122;
    pdf.font('Helvetica-Bold').text('Invoice number', left, y).font('Helvetica').text(document.invoiceNumber, left + 110, y);
    pdf.font('Helvetica-Bold').text('Order', left, y + 15).font('Helvetica').text(document.reference, left + 110, y + 15);
    pdf.font('Helvetica-Bold').text('Date', left, y + 30).font('Helvetica').text(formatDate(document.createdAt), left + 110, y + 30);
    pdf.font('Helvetica-Bold').fontSize(14).fillColor(paid ? GREEN : '#B26A00')
      .text(paid ? 'PAID' : 'DUE ON DELIVERY', left, y, { width, align: 'right' });

    y += 60;
    pdf.fillColor('#1B1B1B').font('Helvetica-Bold').fontSize(10).text('Bill to', left, y);
    pdf.font('Helvetica').text([document.customer.name, document.customer.phone, document.customer.email].filter(Boolean).join('\n'), left, y + 14, { width: width / 2 - 10 });
    pdf.font('Helvetica-Bold').text('Deliver to', left + width / 2, y);
    pdf.font('Helvetica').text([
      document.recipient ? `${document.recipient.name}${document.recipient.phone ? `, ${document.recipient.phone}` : ''}` : null,
      document.address,
      document.delivery,
    ].filter(Boolean).join('\n'), left + width / 2, y + 14, { width: width / 2 });

    y = Math.max(pdf.y, y + 60) + 20;
    const cols = { item: left, qty: left + 250, price: left + 340, total: right - 90 };
    pdf.rect(left, y, width, 22).fill('#E8F5E9');
    pdf.fillColor('#1B5E20').font('Helvetica-Bold').fontSize(10);
    pdf.text('Item', cols.item + 6, y + 7).text('Quantity', cols.qty, y + 7).text('Unit price', cols.price, y + 7)
      .text('Amount', cols.total, y + 7, { width: 84, align: 'right' });
    y += 30;
    pdf.fillColor('#1B1B1B').font('Helvetica');
    for (const line of document.lines) {
      if (y > pdf.page.height - 160) { pdf.addPage(); y = 60; }
      const name = `${line.name}${line.packaging ? ` (${line.packaging})` : ''}`;
      pdf.text(name, cols.item + 6, y, { width: 240 });
      const rowBottom = pdf.y;
      pdf.text(`${formatQty(line.qty)} ${line.unit}`, cols.qty, y, { width: 85 });
      pdf.text(formatTzs(line.unitPrice), cols.price, y, { width: 90 });
      pdf.text(formatTzs(line.total), cols.total, y, { width: 84, align: 'right' });
      y = Math.max(rowBottom, pdf.y) + 8;
      pdf.moveTo(left, y - 4).lineTo(right, y - 4).strokeColor('#EEEEEE').stroke();
    }

    y += 6;
    const total = (label: string, value: string, bold = false) => {
      pdf.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 12 : 10).fillColor(bold ? GREEN : '#1B1B1B');
      pdf.text(label, cols.price - 40, y, { width: 120 }).text(value, cols.total - 20, y, { width: 104, align: 'right' });
      y += bold ? 20 : 16;
    };
    total('Items', formatTzs(document.subtotal));
    total('Delivery', document.deliveryFee > 0 ? formatTzs(document.deliveryFee) : 'Free');
    if (document.discount) total(`Promo ${document.promoCode ?? ''}`.trim(), `-${formatTzs(document.discount)}`);
    total('Total', formatTzs(document.total), true);

    y += 10;
    pdf.font('Helvetica').fontSize(10).fillColor('#1B1B1B').text(paymentWording(document), left, y, { width });
    if (document.note) pdf.moveDown(0.5).text(`Note for the rider: ${document.note}`, { width });
    pdf.end();
  });
}

type OrderRow = {
  id: string; created_at: string; subtotal: number | null; delivery_fee: number | null; payment_method: string | null;
  delivery_window: string | null; requested_delivery_at: string | null; special_instructions: string | null;
  contact_name: string | null; contact_email: string | null; contact_phone: string | null;
  recipient_name: string | null; recipient_phone: string | null; delivery_address: string | null;
  discount?: number | null; promo_code?: string | null;
};
type ItemRow = { qty: number | string; unit_price: number | string; unit: string | null; package: string | null; products: { name: string; unit: string } | { name: string; unit: string }[] | null };
type PaymentRow = { provider: string; status: string; paid_at: string | null; payment_amount: number | string | null; currency: string | null };

export async function loadOrderDocument(db: SupabaseClient, orderId: string): Promise<OrderDocument | null> {
  const [orderResult, itemsResult, paymentResult] = await Promise.all([
    db.from('orders').select('id, created_at, subtotal, delivery_fee, discount, promo_code, payment_method, delivery_window, requested_delivery_at, special_instructions, contact_name, contact_email, contact_phone, recipient_name, recipient_phone, delivery_address').eq('id', orderId).maybeSingle(),
    db.from('order_items').select('qty, unit_price, unit, package, products(name, unit)').eq('order_id', orderId),
    db.from('checkout_payments').select('provider, status, paid_at, payment_amount, currency').eq('order_id', orderId).maybeSingle(),
  ]);
  if (orderResult.error) throw new Error(`Could not load the order: ${orderResult.error.message}`);
  if (itemsResult.error) throw new Error(`Could not load the order lines: ${itemsResult.error.message}`);
  const order = orderResult.data as OrderRow | null;
  const email = order?.contact_email?.trim();
  if (!order || !email) return null;
  const payment = paymentResult.data as PaymentRow | null;
  const lines = ((itemsResult.data ?? []) as ItemRow[]).map((item) => {
    const product = Array.isArray(item.products) ? item.products[0] : item.products;
    const qty = Number(item.qty);
    const unitPrice = Number(item.unit_price);
    return {
      name: product?.name ?? 'Product',
      qty,
      unit: item.unit ?? product?.unit ?? '',
      packaging: item.package && item.package !== 'essential' ? PACKAGING[item.package] ?? item.package : null,
      unitPrice,
      total: Math.round(qty * unitPrice),
    };
  });
  const subtotal = Number(order.subtotal ?? 0);
  const deliveryFee = Number(order.delivery_fee ?? 0);
  const reference = order.id.slice(0, 8).toUpperCase();
  return {
    orderId: order.id,
    reference,
    invoiceNumber: `INV-${reference}`,
    createdAt: new Date(order.created_at),
    customer: { name: order.contact_name?.trim() || 'Customer', email, phone: order.contact_phone },
    recipient: order.recipient_name ? { name: order.recipient_name, phone: order.recipient_phone } : null,
    address: order.delivery_address,
    delivery: deliveryWording(order.delivery_window ?? '', order.requested_delivery_at ? new Date(order.requested_delivery_at) : null),
    note: order.special_instructions?.trim() || null,
    lines,
    subtotal,
    deliveryFee,
    discount: Number(order.discount ?? 0),
    promoCode: order.promo_code ?? null,
    total: subtotal + deliveryFee - Number(order.discount ?? 0),
    payment: order.payment_method === 'cash_on_delivery' || !payment
      ? { kind: 'on_delivery' }
      : {
        kind: 'paid',
        provider: payment.provider,
        paidAt: payment.paid_at ? new Date(payment.paid_at) : null,
        amount: payment.payment_amount === null ? null : Number(payment.payment_amount),
        currency: payment.currency,
      },
  };
}

export function emailConfigured(env: NodeJS.ProcessEnv = process.env) {
  return Boolean(env.EMAIL_USER?.trim() && env.EMAIL_PASSWORD?.trim());
}

let transporter: ReturnType<typeof nodemailer.createTransport> | undefined;
function mailer() {
  transporter ??= nodemailer.createTransport({
    host: process.env.EMAIL_HOST || 'smtp.gmail.com',
    port: Number(process.env.EMAIL_PORT || 587),
    secure: process.env.EMAIL_SECURE === 'true',
    auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASSWORD },
  });
  return transporter;
}

let warnedUnconfigured = false;

/** Sends the receipt and invoice for an order once, in the background. Never throws. */
export function emailOrderDocuments(db: SupabaseClient, orderId: string) {
  void sendOrderDocuments(db, orderId).catch((cause: unknown) => {
    console.error('Receipt email failed:', cause instanceof Error ? cause.message : cause);
  });
}

export async function sendOrderDocuments(db: SupabaseClient, orderId: string): Promise<'sent' | 'no_email' | 'already_sent' | 'not_configured'> {
  if (!emailConfigured()) {
    if (!warnedUnconfigured) console.warn('Receipt emails are off: set EMAIL_USER and EMAIL_PASSWORD (and EMAIL_HOST, EMAIL_FROM) to send them.');
    warnedUnconfigured = true;
    return 'not_configured';
  }
  const document = await loadOrderDocument(db, orderId);
  if (!document) return 'no_email';
  // Claim the order first so two settlements of the same payment cannot send twice.
  const { data: claimed, error: claimError } = await db.from('orders')
    .update({ documents_emailed_at: new Date().toISOString() })
    .eq('id', orderId).is('documents_emailed_at', null)
    .select('id');
  if (claimError) throw new Error(`Could not mark the receipt email: ${claimError.message}`);
  if (!claimed?.length) return 'already_sent';
  try {
    const pdf = await invoicePdf(document);
    await mailer().sendMail({
      from: process.env.EMAIL_FROM || `Saplaya <${process.env.EMAIL_USER}>`,
      to: document.customer.email,
      subject: receiptSubject(document),
      text: receiptText(document),
      html: receiptHtml(document),
      attachments: [{ filename: `Saplaya-${document.invoiceNumber}.pdf`, content: pdf, contentType: 'application/pdf' }],
    });
    return 'sent';
  } catch (cause) {
    await db.from('orders').update({ documents_emailed_at: null }).eq('id', orderId);
    throw cause;
  }
}
