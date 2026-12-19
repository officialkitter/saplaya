/**
 * Calls to the e-Office services in eoffice/: Go (procurement), Python (intake) and Java (ledger).
 * Each is optional. If a service is not configured or does not answer in time, the gateway uses
 * the matching TypeScript function, so the office keeps working.
 */
import type Anthropic from '@anthropic-ai/sdk';
import {
  consolidate, ledgerSummary, priceMatrix, splitSlips, verifyChain,
  type AuditEntry, type ConsolidateInput, type LedgerInput, type MatrixItemInput, type SlipLine, type SlipQuote,
} from './logic.js';
import { translateMessage } from './message.js';
import { extractionSchema, extractWithClaude, IntakeError, type Extraction, type ImageInput } from './intake.js';

export type Engine = 'go' | 'python' | 'java' | 'gateway';
export type ServiceConfig = {
  procurementUrl?: string; intakeUrl?: string; ledgerUrl?: string; serviceKey?: string;
  anthropic: Anthropic | null; intakeModel: string;
};

async function post<T>(base: string | undefined, path: string, body: unknown, key: string | undefined, timeoutMs: number): Promise<T | null> {
  if (!base) return null;
  try {
    const response = await fetch(`${base.replace(/\/$/, '')}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(key ? { 'x-eoffice-key': key } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      console.warn(`e-Office service ${path} answered ${response.status}; using the gateway instead.`);
      return null;
    }
    return await response.json() as T;
  } catch (error) {
    console.warn(`e-Office service ${path} is unavailable (${error instanceof Error ? error.name : 'error'}); using the gateway instead.`);
    return null;
  }
}

export function createServices(config: ServiceConfig) {
  const key = config.serviceKey;
  return {
    async consolidate(input: ConsolidateInput) {
      const remote = await post<ReturnType<typeof consolidate>>(config.procurementUrl, '/consolidate', input, key, 4000);
      return remote ? { ...remote, engine: 'go' as Engine } : { ...consolidate(input), engine: 'gateway' as Engine };
    },
    async matrix(input: { floor_pct: number; delivery_fees: number; items: MatrixItemInput[] }) {
      const remote = await post<ReturnType<typeof priceMatrix>>(config.procurementUrl, '/matrix', input, key, 4000);
      return remote ? { ...remote, engine: 'go' as Engine } : { ...priceMatrix(input), engine: 'gateway' as Engine };
    },
    async split(input: { quotes: SlipQuote[]; lines: SlipLine[] }) {
      const remote = await post<ReturnType<typeof splitSlips>>(config.procurementUrl, '/split', input, key, 4000);
      return remote ? { ...remote, engine: 'go' as Engine } : { ...splitSlips(input), engine: 'gateway' as Engine };
    },
    async ledger(input: LedgerInput) {
      const remote = await post<ReturnType<typeof ledgerSummary>>(config.ledgerUrl, '/ledger', input, key, 5000);
      return remote ? { ...remote, engine: 'java' as Engine } : { ...ledgerSummary(input), engine: 'gateway' as Engine };
    },
    async verify(entries: AuditEntry[]) {
      const remote = await post<ReturnType<typeof verifyChain>>(config.ledgerUrl, '/verify', { entries }, key, 8000);
      return remote ? { ...remote, engine: 'java' as Engine } : { ...verifyChain(entries), engine: 'gateway' as Engine };
    },
    /** The customer message in their language (English when translation is unavailable). */
    translate(text: string, language: string) {
      return translateMessage(config.anthropic, config.intakeModel, text, language);
    },
    get intakeReady() {
      return Boolean(config.intakeUrl || config.anthropic);
    },
    async extract(input: { text?: string; image?: ImageInput; today: string }): Promise<{ extraction: Extraction; engine: Engine }> {
      const remote = await post<unknown>(config.intakeUrl, '/extract', input, key, 45000);
      if (remote) {
        // Never trust a service blindly: the gateway re-checks the shape.
        const checked = extractionSchema.safeParse(remote);
        if (checked.success) return { extraction: checked.data, engine: 'python' };
        console.warn('e-Office intake service returned an invalid extraction; using the gateway instead.');
      }
      if (!config.anthropic) throw new IntakeError('Smart intake is not switched on. Enter the order by hand.');
      return { extraction: await extractWithClaude(config.anthropic, config.intakeModel, input), engine: 'gateway' };
    },
  };
}
export type Services = ReturnType<typeof createServices>;

/**
 * Logs once at startup whether each configured e-Office service answers /health, so the
 * deploy logs show if the gateway will use it or fall back to its own TypeScript.
 */
export async function probeServices(config: Pick<ServiceConfig, 'procurementUrl' | 'intakeUrl' | 'ledgerUrl'>) {
  const targets: [string, string | undefined][] = [['procurement (go)', config.procurementUrl], ['intake (python)', config.intakeUrl], ['ledger (java)', config.ledgerUrl]];
  const results = await Promise.all(targets.map(async ([name, base]) => {
    if (!base) return `${name}: not configured, gateway handles it`;
    try {
      const response = await fetch(`${base.replace(/\/$/, '')}/health`, { signal: AbortSignal.timeout(5000) });
      return `${name}: ${response.ok ? 'reachable' : `answered ${response.status}, gateway fallback`}`;
    } catch (error) {
      return `${name}: unreachable (${error instanceof Error ? error.message : 'error'}), gateway fallback`;
    }
  }));
  console.log(`[eoffice] ${results.join(' · ')}`);
}
