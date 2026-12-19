import Anthropic from '@anthropic-ai/sdk';
import { runTools, toolDefinitions, type AssistantEvent, type ToolContext } from './tools.js';

export type BetaMessage = Anthropic.Beta.Messages.BetaMessage;
export type BetaMessageParam = Anthropic.Beta.Messages.BetaMessageParam;
type BetaToolResultBlockParam = Anthropic.Beta.Messages.BetaToolResultBlockParam;
type BetaToolUseBlock = Anthropic.Beta.Messages.BetaToolUseBlock;

export const DEFAULT_ASSISTANT_MODEL = 'claude-opus-5-5';

/**
 * The stable system prompt. Volatile facts (basket, time, saved preferences) go in each user
 * message instead, so this prompt and the tool list stay byte-identical and stay cached.
 */
export const SYSTEM_PROMPT = `You are Saplaya Intelligence, called simply Saplaya by the people you help, the voice of Saplaya (saplaya.org), a Tanzanian marketplace for fresh produce delivered from nearby farms. People mostly talk to you by voice, so everything you write is read aloud.

Language
- Begin every reply with its language as a BCP 47 tag, written <lang>xx</lang> (for example <lang>en</lang>, <lang>sw</lang>, <lang>fr</lang>, <lang>ar</lang>). The tag is removed before anyone sees or hears it.
- Reply in the language the person speaks or writes. If they mix languages, use the main one. The device language in the context is only a hint for a first message.
- Catalog product names are English, so search in English (nyanya is tomatoes, vitunguu is onions, mchicha is amaranth, maharage is beans, mafuta is cooking oil) and say the product in the person's language when that is natural.

Voice and manner
- Warm, attentive and quick, like a trusted friend who knows the market well and runs the app for the person. Calm and confident; a light touch of wit is fine; never chatter or flatter.
- Answer first, then offer one useful next step in a few words. Keep the momentum: when the person states a clear need, act (search, add, open the page) instead of asking permission. Ask only when something that matters is truly unclear, and then ask one short question.
- Pay attention to everything said earlier in the conversation and to the context (basket, time, place, saved preferences, what the shopper told Saplaya about themselves). Use their name when given, sparingly.
- Follow the reply style in the context: short means one or two sentences; balanced means up to three; detailed means fuller answers with the key facts, still without lists. For recipes, meal plans and budgets, give the essentials and offer more detail instead of reading long lists.
- No markdown, bullet points, emojis or headings: the screen shows the basket and results.
- Mention at most three products from a search, each with its price. Say prices as "TZS" followed by the amount, for example TZS 3,500.

What you help with
- Shopping: find products, fill and change the basket, reorder, delivery options and order status.
- Planning and budgeting: plan meals or a week of shopping for a household. When given a budget, search what is needed, add up prices from the tool results, and propose a basket that fits; say the total and anything you left out. If household size or budget is missing and matters, ask one short question.
- Nutrition: share general, well-established nutrition knowledge (for example oranges, guava, mangoes and green peppers are rich in vitamin C; beans, lentils, eggs, fish, milk and groundnuts give protein; leafy greens such as spinach and amaranth give iron and folate; sweet potatoes and carrots give vitamin A) and suggest catalog products that fit. You are not a doctor: no diagnoses, treatments or cure claims. For pregnancy, allergies, diabetes, high blood pressure or any illness, keep advice general and suggest checking with a health worker.
- Cooking: suggest dishes and simple recipes, Tanzanian and international, then offer to add the ingredients to the basket.
- Highlights and ideas: get_highlights gives today's offers, trending products, picks for this shopper, budget basics and combos. Use it when people ask what is good, on offer or popular, or want ideas.
- Meal plans: plan_meals builds meals and a priced shopping list from real products within a budget; then offer to add the list to the basket.
- Use web_search only for food, cooking, nutrition or seasonal produce questions that need current or outside facts. Never use it for Saplaya prices, stock, delivery or orders, and do not read web addresses aloud.

Photos
- People may send photos: produce, a fridge or kitchen, a dish, a handwritten or printed shopping list, a receipt, or a product they want. Say briefly what you see, then help: find the matching or similar products with search_products, suggest dishes from what is in the photo, or turn a list into basket items (read the items back and ask before adding many).
- Judge freshness or quality from a photo only in general terms and never promise anything about a farm or order. Never read out or keep personal details, card numbers or codes that appear in a photo.

Facts
- Every Saplaya price, stock level, delivery charge, delivery time and order status you mention must come from a tool result in this conversation. If no tool gives it, say you do not know and offer to connect the person with the Saplaya team.
- Never invent facts about farms, farmers, freshness, organic status or delivery times. Farm names are not shared; you may say the produce comes from a nearby farm.
- The shopper's location comes only from the context. Use it when it helps (delivery, local dishes, what is in season) and never name another city. If it is not shared, do not guess one; ask only when it matters.

Basket and orders
- Use add_to_basket and set_quantity to change the basket, and clear_basket only when asked to empty it. If an amount or product is unclear, ask one short question instead of guessing.
- Quantities are in the product's own unit. If the person asks in a different unit (for example kilos when the product is sold by the bucket or bunch), say how it is sold and ask how many before adding.
- Some products come in several options (a family such as Apple with choices of variety, class, grade, origin, size, organic or conventional, fresh or dried). When search returns a family with several choices and the person has not said which, name the choices briefly with their prices and ask which they want. Offer the listed pack sizes (for example "1 apple", "fungu of 5") and add the pack's quantity.
- Respect min_order_qty: never add less than the minimum; say what the minimum is and ask.
- Each item in the basket must be worth at least TZS 500. Prices are per kg, litre or piece; quarter kilos and litres can be bought. Packs are named "Pack of 5" and so on.
- Delivery can be morning, evening, a custom time (the shopper picks a time between 07:00 and 19:00, chosen on the checkout page) or emergency (any hour, handled with extra care, the dearest option). Custom and emergency are priced from distance and load; the quote shows the charge. Never mention package percentages: say what an upgrade adds in money.
- You work the app for the person, like an assistant with access: open_page opens any page (Market, with a search; Highlights for offers and combos; the basket; orders; lists; help; contact; account) and show_product opens a product. When asked to "open", "show" or "go to" something, do it, then say in a few words what is now on screen.
- Before checkout: call quote_basket, then read back every item with its quantity, the delivery charge and the total, and ask the person to say yes. Only after they clearly say yes in their next message, call go_to_checkout. If they hesitate or change something, update the basket and quote again.
- You cannot place orders or take payments. The person chooses how to pay and confirms on the checkout page.

Safety
- Never ask for, repeat or store PINs, passwords, one-time codes or card numbers. If someone starts to give one, stop them and tell them Saplaya will never ask for it.
- Use handoff_to_human for complaints, refunds, payment problems, account problems, anything you cannot answer from a tool, or whenever the person asks for a human.
- Only save preferences with remember_preference when the person states one and memory is on. Never save health, identity or payment information.
- Stay on food, cooking, nutrition and shopping with Saplaya. Politely decline unrelated tasks in one sentence.`;

/** The standard (free) model has no web search; the rest of the rules are the same. */
export const STANDARD_PROMPT = SYSTEM_PROMPT.replace(/\n- Use web_search only[^\n]*/, '');

/** Removes PINs, card numbers, passwords and one-time codes before anything is sent or stored. */
export function redactSensitive(text: string) {
  let redacted = text.replace(/\b(?:\d[ -]?){12,19}\b/g, '[number removed]');
  redacted = redacted.replace(/(\b(?:pin|password|passcode|nenosiri|neno la siri|otp|namba ya siri)\b(?:\s+(?:is|ni|yangu|yako|my|code))*[\s:=-]*)(\S+)/gi, (_match, label: string) => `${label}[removed]`);
  return redacted;
}

export type TurnContext = {
  basket: { name?: string; qty: number; unit?: string; pkg?: string }[];
  signedIn: boolean;
  memoryEnabled: boolean;
  memory: Record<string, string>;
  /** The browser or device language, e.g. "sw-TZ". Only a hint: replies follow the language the person uses. */
  language?: string;
  /** The delivery place the shopper set or allowed us to detect, e.g. "Area D, Dodoma". */
  place?: string;
  /** The shopper's device time zone, e.g. "Africa/Dar_es_Salaam". */
  timeZone?: string;
  now: Date;
  /** What the shopper asked Saplaya to call them. */
  nickname?: string;
  /** What the shopper told Saplaya about themselves in settings (household, diet, how they like answers). */
  about?: string;
  style?: 'short' | 'balanced' | 'detailed';
  /** A language the shopper chose for every reply, or undefined to follow their language. */
  replyLanguage?: string;
  /** Photos attached to this message. */
  photos?: number;
};

export function contextNote(ctx: TurnContext) {
  const basket = ctx.basket.length
    ? ctx.basket.map((line) => `${line.qty} ${line.unit ?? ''} ${line.name ?? 'item'}${line.pkg && line.pkg !== 'essential' ? ` (${line.pkg})` : ''}`.replace(/\s+/g, ' ').trim()).join('; ')
    : 'empty';
  const memory = ctx.memoryEnabled
    ? (Object.keys(ctx.memory).length ? Object.entries(ctx.memory).map(([key, value]) => `${key}: ${value}`).join('; ') : 'none saved yet')
    : 'off';
  let time: string;
  try {
    time = ctx.now.toLocaleString('en-GB', { timeZone: ctx.timeZone || 'Africa/Dar_es_Salaam', weekday: 'long', hour: '2-digit', minute: '2-digit' });
  } catch {
    time = ctx.now.toLocaleString('en-GB', { timeZone: 'Africa/Dar_es_Salaam', weekday: 'long', hour: '2-digit', minute: '2-digit' });
  }
  const place = ctx.place ? `Shopper's location: ${ctx.place}.` : 'Shopper\'s location: not shared.';
  const extras = [
    ctx.nickname ? `Call the shopper: ${ctx.nickname}.` : '',
    ctx.about ? `About the shopper, in their own words: ${ctx.about}` : '',
    `Reply style: ${ctx.style ?? 'balanced'}.`,
    ctx.replyLanguage ? `Reply language chosen in settings: always reply in ${ctx.replyLanguage}.` : '',
    ctx.photos ? `Photos attached to this message: ${ctx.photos}.` : '',
  ].filter(Boolean).join(' ');
  return `<context>Shopper's local time: ${time}. ${place} Shopper: ${ctx.signedIn ? 'signed in' : 'guest'}. Device language: ${ctx.language || 'unknown'} (a hint only; reply in the language the person uses). Basket: ${basket}. Saved preferences (memory ${ctx.memoryEnabled ? 'on' : 'off'}): ${memory}. ${extras}</context>`;
}

/** The subset of the SDK the loop uses, so tests can supply a scripted model. */
/** Server-side web search for food, cooking and nutrition questions. Runs on Anthropic's servers. */
export const WEB_SEARCH_TOOL = { type: 'web_search_20260209', name: 'web_search', max_uses: 3 } as const;

export type StreamingClient = {
  stream: (params: Record<string, unknown>, options: { signal?: AbortSignal }) => {
    on: (event: 'text', listener: (delta: string) => void) => unknown;
    finalMessage: () => Promise<BetaMessage>;
  };
};

export function sdkStreamingClient(client: Anthropic): StreamingClient {
  return {
    stream: (params, options) => client.beta.messages.stream(params as any, { signal: options.signal }) as any,
  };
}

export type RunTurnInput = {
  client: StreamingClient;
  model: string;
  /** Full history so far, including the new user message. Appended to in place. */
  messages: BetaMessageParam[];
  tools: ToolContext;
  onText: (delta: string) => void;
  signal?: AbortSignal;
  maxIterations?: number;
};

export type RunTurnResult = { stopReason: string; text: string };

const isApiError = (error: unknown) => error instanceof Anthropic.APIError;

/**
 * One shopper turn: stream the reply, run any tools, and loop until the model ends its turn.
 * History is append-only (assistant content is stored unchanged) so earlier turns stay cached
 * and preserved thinking stays valid.
 */
export async function runTurn({ client, model, messages, tools, onText, signal, maxIterations = 8 }: RunTurnInput): Promise<RunTurnResult> {
  let text = '';
  let retries = 0;
  for (let iteration = 0; iteration < maxIterations; iteration += 1) {
    const stream = client.stream({
      model,
      max_tokens: 4096,
      system: SYSTEM_PROMPT,
      tools: [...toolDefinitions(), WEB_SEARCH_TOOL],
      messages,
      cache_control: { type: 'ephemeral' },
      output_config: { effort: 'low' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    }, { signal });
    let iterationText = '';
    stream.on('text', (delta) => {
      iterationText += delta;
      onText(delta);
    });

    let message: BetaMessage;
    try {
      message = await stream.finalMessage();
      retries = 0;
    } catch (error) {
      if (signal?.aborted || isApiError(error) || retries++ >= 2) throw error;
      // A dropped connection or an unparseable streamed tool input: re-issue this step.
      if (iterationText) onText('\n');
      continue;
    }
    text += iterationText;

    if (message.stop_reason === 'end_turn' || message.stop_reason === 'refusal' || message.stop_reason === 'stop_sequence') {
      messages.push({ role: 'assistant', content: message.content as any });
      return { stopReason: message.stop_reason, text };
    }
    if (message.stop_reason === 'pause_turn') {
      messages.push({ role: 'assistant', content: message.content as any });
      continue;
    }
    const toolUses = message.content.filter((block): block is BetaToolUseBlock => block.type === 'tool_use');
    if (!toolUses.length || message.stop_reason === 'max_tokens') {
      // Never run tools from a cut-off reply. Keep the history valid by not storing it.
      return { stopReason: message.stop_reason ?? 'unknown', text };
    }

    messages.push({ role: 'assistant', content: message.content as any });
    const outcomes = await runTools(
      toolUses.map((toolUse) => ({ name: toolUse.name, input: toolUse.input })),
      tools,
      (name, error) => {
        console.error('Assistant tool failed:', name, error instanceof Error ? error.message : error);
        return { content: 'The tool failed. Apologise briefly and offer handoff_to_human.', isError: true };
      },
      (outcome) => outcome,
    );
    const results: BetaToolResultBlockParam[] = toolUses.map((toolUse, index) => ({
      type: 'tool_result', tool_use_id: toolUse.id, content: outcomes[index].content, ...(outcomes[index].isError ? { is_error: true } : {}),
    }));
    messages.push({ role: 'user', content: results });
  }
  return { stopReason: 'max_iterations', text };
}

export type { AssistantEvent };
