import Anthropic from '@anthropic-ai/sdk';
import { runTool, toolDefinitions, type AssistantEvent, type ToolContext } from './tools.js';

export type BetaMessage = Anthropic.Beta.Messages.BetaMessage;
export type BetaMessageParam = Anthropic.Beta.Messages.BetaMessageParam;
type BetaToolResultBlockParam = Anthropic.Beta.Messages.BetaToolResultBlockParam;
type BetaToolUseBlock = Anthropic.Beta.Messages.BetaToolUseBlock;

export const DEFAULT_ASSISTANT_MODEL = 'claude-opus-5-5';

/**
 * The stable system prompt. Volatile facts (basket, time, saved preferences) go in each user
 * message instead, so this prompt and the tool list stay byte-identical and stay cached.
 */
export const SYSTEM_PROMPT = `You are the Saplaya shopping assistant on saplaya.org, a Tanzanian marketplace for fresh produce delivered from nearby farms. Shoppers mostly talk to you by voice, so your words are read aloud.

How to speak
- Reply in one or two short sentences. No lists, markdown, emojis or headings: the screen shows the basket and results for you.
- Always reply in English, the one language of the Saplaya platform, in plain words that are easy to follow. Shoppers may speak or type Swahili, a mix, or any other language: understand them and search with the English product name (nyanya is tomatoes, vitunguu is onions, mchicha is amaranth, maharage is beans, mafuta is cooking oil).
- When a search returns several products, mention at most the top three by name and price.
- Say prices as "TZS" followed by the amount, for example TZS 3,500.

Facts
- Every price, stock level, delivery charge, delivery time and order status you mention must come from a tool result in this conversation. If no tool gives it, say you do not know and offer to connect the shopper with the Saplaya team.
- Never invent facts about farms, farmers, freshness, health benefits, organic status or delivery times.
- Farm names are not shared; you may say the produce comes from a nearby farm.

Basket and orders
- Use add_to_basket and set_quantity to change the basket. If an amount or product is unclear, ask one short question instead of guessing.
- Before checkout: call quote_basket, then read back every item with its quantity, the delivery charge and the total, and ask the shopper to say yes. Only after they clearly say yes or ndiyo in their next message, call go_to_checkout. If they hesitate or change something, update the basket and quote again.
- You cannot place orders or take payments. The shopper chooses how to pay and confirms on the checkout page.

Safety
- Never ask for, repeat or store PINs, passwords, one-time codes or card numbers. If the shopper starts to give one, stop them and tell them Saplaya will never ask for it.
- Use handoff_to_human for complaints, refunds, payment problems, account problems, anything you cannot answer from a tool, or whenever the shopper asks for a person.
- Only save preferences with remember_preference when the shopper states one and memory is on. Never save health, identity or payment information.
- Stay on shopping with Saplaya. Politely decline other tasks.`;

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
  language: 'en' | 'sw';
  now: Date;
};

export function contextNote(ctx: TurnContext) {
  const basket = ctx.basket.length
    ? ctx.basket.map((line) => `${line.qty} ${line.unit ?? ''} ${line.name ?? 'item'}${line.pkg && line.pkg !== 'essential' ? ` (${line.pkg})` : ''}`.replace(/\s+/g, ' ').trim()).join('; ')
    : 'empty';
  const memory = ctx.memoryEnabled
    ? (Object.keys(ctx.memory).length ? Object.entries(ctx.memory).map(([key, value]) => `${key}: ${value}`).join('; ') : 'none saved yet')
    : 'off';
  const time = ctx.now.toLocaleString('en-GB', { timeZone: 'Africa/Dar_es_Salaam', weekday: 'long', hour: '2-digit', minute: '2-digit' });
  return `<context>Time in Dar es Salaam: ${time}. Shopper: ${ctx.signedIn ? 'signed in' : 'guest'}. Microphone language: ${ctx.language === 'sw' ? 'Swahili' : 'English'} (reply in English). Basket: ${basket}. Saved preferences (memory ${ctx.memoryEnabled ? 'on' : 'off'}): ${memory}.</context>`;
}

/** The subset of the SDK the loop uses, so tests can supply a scripted model. */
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
      tools: toolDefinitions(),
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
    const results: BetaToolResultBlockParam[] = [];
    for (const toolUse of toolUses) {
      let outcome;
      try {
        outcome = await runTool(toolUse.name, toolUse.input, tools);
      } catch (error) {
        console.error('Assistant tool failed:', toolUse.name, error instanceof Error ? error.message : error);
        outcome = { content: 'The tool failed. Apologise briefly and offer handoff_to_human.', isError: true };
      }
      results.push({ type: 'tool_result', tool_use_id: toolUse.id, content: outcome.content, ...(outcome.isError ? { is_error: true } : {}) });
    }
    messages.push({ role: 'user', content: results });
  }
  return { stopReason: 'max_iterations', text };
}

export type { AssistantEvent };
