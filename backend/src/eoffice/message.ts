/**
 * The quotation as a plain text message for the customer (SMS, WhatsApp or copy and paste).
 * The English text is built here from the saved quote, so numbers are always right. For any
 * other language it is translated by Claude with the codes, numbers and prices left untouched;
 * if translation is unavailable the English text is returned.
 */
import type Anthropic from '@anthropic-ai/sdk';

export type MessageQuote = {
  code: string; customer_name: string; delivery_area: string; delivery_date: string; delivery_window: string;
  delivery_fee: number; subtotal: number; discount?: number;
  lines: { name: string; qty: number; unit: string; line_total: number }[];
};

const money = (value: number) => `TZS ${Math.round(value).toLocaleString('en-US')}`;
const qty = (value: number) => (Number.isInteger(value) ? String(value) : String(Number(value.toFixed(3))));

export function englishMessage(quote: MessageQuote, mallName: string) {
  const first = quote.customer_name.trim().split(/\s+/)[0] || quote.customer_name;
  const day = new Date(`${quote.delivery_date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  return [
    `Hello ${first}, here is your Saplaya quotation ${quote.code}.`,
    '',
    ...quote.lines.map((line) => `- ${line.name}, ${qty(Number(line.qty))} ${line.unit}: ${money(line.line_total)}`),
    `Delivery: ${money(quote.delivery_fee)}`,
    ...(quote.discount ? [`Promo: -${money(quote.discount)}`] : []),
    `Total: ${money(quote.subtotal + quote.delivery_fee - (quote.discount ?? 0))}`,
    '',
    `Delivery to ${quote.delivery_area} on ${day}, in the ${quote.delivery_window}.`,
    'Reply YES to confirm, or tell us what to change.',
    '',
    `${mallName}, Saplaya. You order, We deliver.`,
  ].join('\n');
}

/** BCP 47-ish language code, lower-case primary subtag. */
export const languageCode = (value: string | null | undefined) => {
  const code = (value ?? '').trim().toLowerCase();
  return /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/.test(code) && code !== 'und' ? code : null;
};

export async function translateMessage(client: Anthropic | null, model: string, text: string, language: string) {
  if (!client || language === 'en' || language.startsWith('en-')) return { text, language: 'en', translated: false };
  try {
    const response = await client.messages.create({
      model,
      max_tokens: 2000,
      system: [
        'You translate short customer messages for a grocery delivery company.',
        'Translate the user message into the language with this code, in a warm, natural and polite tone a local shop would use.',
        'Keep line breaks and the list layout. Do not change the quotation code, numbers, amounts, the "TZS" currency, phone numbers or the company name Saplaya.',
        'Translate product names into the common local name when there is one; otherwise keep them.',
        'Reply with the translated message only.',
      ].join('\n'),
      messages: [{ role: 'user', content: `Language code: ${language}\n\n${text}` }],
      output_config: { effort: 'low' },
    });
    const out = response.content.filter((block) => block.type === 'text').map((block) => block.text).join('').trim();
    // Never send a translation that lost an amount.
    const amounts = text.match(/TZS [\d,]+/g) ?? [];
    if (!out || response.stop_reason !== 'end_turn' || amounts.some((amount) => !out.includes(amount))) return { text, language: 'en', translated: false };
    return { text: out, language, translated: true };
  } catch (error) {
    console.warn('eOffice message translation failed; sending English:', error instanceof Error ? error.message : error);
    return { text, language: 'en', translated: false };
  }
}

export type MessageOrder = {
  code: string; customer_name: string; status: string; area: string;
  delivery_fee: number; discount?: number; lines: { name: string; qty: number; unit: string; line_total: number }[];
};

export const ORDER_MESSAGE_KINDS = ['summary', 'packing', 'on_the_way', 'delivered', 'call_back'] as const;
export type OrderMessageKind = typeof ORDER_MESSAGE_KINDS[number];

/** A message about a platform order, in English, built from the saved order so amounts are exact. */
export function orderMessage(order: MessageOrder, kind: OrderMessageKind) {
  const first = order.customer_name.trim().split(/\s+/)[0] || 'there';
  const subtotal = order.lines.reduce((sum, line) => sum + line.line_total, 0) - (order.discount ?? 0);
  const summary = [
    ...order.lines.map((line) => `- ${line.name}, ${qty(Number(line.qty))} ${line.unit}: ${money(line.line_total)}`),
    `Delivery: ${money(order.delivery_fee)}`,
    ...(order.discount ? [`Promo: -${money(order.discount)}`] : []),
    `Total: ${money(subtotal + order.delivery_fee)}`,
  ];
  const opening: Record<OrderMessageKind, string[]> = {
    summary: [`Hello ${first}, thank you for your Saplaya order ${order.code}.`, '', ...summary, '', `We deliver to ${order.area}.`],
    packing: [`Hello ${first}, we are packing your Saplaya order ${order.code} now.`, '', ...summary],
    on_the_way: [`Hello ${first}, your Saplaya order ${order.code} is on the way to ${order.area}.`, `Total to pay if not paid yet: ${money(subtotal + order.delivery_fee)}.`],
    delivered: [`Hello ${first}, your Saplaya order ${order.code} has been delivered. Thank you for shopping with us.`],
    call_back: [`Hello ${first}, this is Saplaya about your order ${order.code}. We tried to reach you. Please call or reply when you can.`],
  };
  return [...opening[kind], '', 'Saplaya. You order, We deliver.'].join('\n');
}
