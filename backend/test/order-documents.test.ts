import { strict as assert } from 'node:assert';
import { writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import { emergencySlotProblem } from '../src/delivery-time.js';
import { deliveryWording, emailConfigured, invoicePdf, receiptHtml, receiptText, type OrderDocument } from '../src/order-documents.js';

const sample: OrderDocument = {
  orderId: '3f2a9c1e-0000-4000-8000-000000000000',
  reference: '3F2A9C1E',
  invoiceNumber: 'INV-3F2A9C1E',
  createdAt: new Date('2026-12-18T09:15:00Z'),
  customer: { name: 'Asha <b>M</b>', email: 'shopper@example.com', phone: '+255754000000' },
  recipient: null,
  address: 'Mikocheni, Dar es Salaam',
  delivery: deliveryWording('emergency', new Date('2026-12-18T18:30:00Z')),
  note: 'Call when you arrive',
  lines: [
    { name: 'African eggplant', qty: 2.5, unit: 'kg', packaging: null, unitPrice: 2200, total: 5500 },
    { name: 'Avocado - Grade A', qty: 4, unit: 'piece', packaging: 'Premium', unitPrice: 4000, total: 16000 },
  ],
  subtotal: 21500,
  deliveryFee: 35000,
  total: 56500,
  payment: { kind: 'on_delivery' },
};

test('delivery wording names the window, and the emergency time when one was picked', () => {
  assert.equal(deliveryWording('morning', null), 'Morning window (07:00 to 10:00)');
  assert.equal(deliveryWording('emergency', null), 'Emergency delivery, as soon as it is packed');
  assert.equal(deliveryWording('emergency', new Date('2026-12-18T18:30:00Z')), 'Emergency delivery at 18 Dec 2026, 21:30');
  assert.equal(deliveryWording('48h', null), 'Within 48 hours');
});

test('the receipt lists lines, totals, payment, delivery and the note, with names escaped', () => {
  const html = receiptHtml(sample);
  assert.ok(html.includes('Asha &lt;b&gt;M&lt;/b&gt;'));
  assert.ok(!html.includes('<b>M</b>'));
  assert.ok(html.includes('TZS 56,500'));
  assert.ok(html.includes('Premium packaging'));
  assert.ok(html.includes('Call when you arrive'));
  const text = receiptText(sample);
  assert.ok(text.includes('Pay on delivery: TZS 56,500 due when your order arrives'));
  assert.ok(text.includes('African eggplant: 2.5 kg x TZS 2,200 = TZS 5,500'));
  assert.ok(receiptText({ ...sample, payment: { kind: 'paid', provider: 'pesapal', paidAt: null, amount: 56500, currency: 'TZS' } })
    .includes('Paid TZS 56,500 online with Pesapal'));
});

test('the invoice is a PDF', async () => {
  const pdf = await invoicePdf(sample);
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.ok(pdf.length > 1000);
  if (process.env.INVOICE_SAMPLE) await writeFile(process.env.INVOICE_SAMPLE, pdf);
});

test('emails stay off until an account is set', () => {
  assert.equal(emailConfigured({}), false);
  assert.equal(emailConfigured({ EMAIL_USER: 'a', EMAIL_PASSWORD: 'b' }), true);
});

test('emergency time is optional, any hour, half-hourly, at least an hour ahead, within a week', () => {
  const now = new Date('2026-12-18T10:00:00Z');
  assert.equal(emergencySlotProblem(undefined, now), null);
  assert.equal(emergencySlotProblem('2026-12-18T23:30:00Z', now), null);
  assert.match(emergencySlotProblem('2026-12-18T10:30:00Z', now) ?? '', /at least an hour/);
  assert.match(emergencySlotProblem('2026-12-18T12:10:00Z', now) ?? '', /half hour/);
  assert.match(emergencySlotProblem('2026-12-27T10:00:00Z', now) ?? '', /seven days/);
});
