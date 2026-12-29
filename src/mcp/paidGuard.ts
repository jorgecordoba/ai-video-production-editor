/**
 * Guard for tools that spend provider credits: they take `confirm: true`
 * and refuse without it (same pattern as upscaleTools).
 */
import { providerJobs } from '../services/providerTasks.ts';
import type { JsonSchema, StudioTool, StudioToolModule } from './toolModules.ts';

export const CONFIRM_PROP: Record<'confirm', JsonSchema> = {
  confirm: { type: 'boolean', description: 'Must be true (spends provider credits).' },
};

export function requireConfirm(args: Record<string, unknown>, what: string): void {
  if (args.confirm !== true) {
    throw new Error(`${what} spends provider credits. Check the settings/cost first, then call again with confirm: true.`);
  }
}

/**
 * Adds the confirm parameter, the check and a description note to every tool
 * of a module that has `cost: 'paid'` (tools that already declare `confirm`
 * are left alone).
 */
export function guardPaidTools(module: StudioToolModule): StudioToolModule {
  return {
    ...module,
    tools: module.tools.map((tool) => {
      if (tool.cost !== 'paid' || tool.parameters.properties?.confirm) return tool;
      return {
        ...tool,
        description: `${tool.description} Spends credits: requires confirm: true.`,
        parameters: { ...tool.parameters, properties: { ...(tool.parameters.properties ?? {}), ...CONFIRM_PROP } },
        handler: (args, ctx) => {
          requireConfirm(args, tool.name);
          const { confirm: _confirm, ...rest } = args;
          return tool.handler(rest, ctx);
        },
      } satisfies StudioTool;
    }),
  };
}

/**
 * The arguments of a paid tool as it declares them, for the question and for the run alike: what the user reads is what runs
 * (#153). One that the tool does not have, or of another type, is refused, as it could only mislead.
 */
export function checkedArgs(tool: string, parameters: { properties?: Record<string, { type?: unknown; items?: { type?: unknown } }> } | undefined, args: Record<string, unknown> = {}): Record<string, unknown> {
  const wrong = (name: string, type: string): never => { throw new Error(`${tool}: "${name.slice(0, 60)}" must be ${type}. Nothing was paid.`); };
  const asType = (name: string, value: unknown, schema: { type?: unknown; items?: { type?: unknown } }): unknown => {
    const type = String(schema.type ?? '').toLowerCase();
    if (type === 'number' || type === 'integer') {
      const number = typeof value === 'string' && value.trim() ? Number(value) : value;
      return typeof number === 'number' && Number.isFinite(number) ? number : wrong(name, 'a number');
    }
    if (type === 'array') return (Array.isArray(value) ? value : [value]).map((entry) => (schema.items ? asType(name, entry, schema.items) : entry));
    if (type === 'object') return typeof value === 'object' && !Array.isArray(value) ? value : wrong(name, 'an object');
    if (type === 'string' || type === 'boolean') return typeof value === type ? value : wrong(name, `a ${type}`);
    return value;
  };
  return Object.fromEntries(Object.entries(args).filter(([, value]) => value !== undefined && value !== null).map(([name, value]) => {
    const schema = Object.hasOwn(parameters?.properties ?? {}, name) ? parameters!.properties![name] : undefined;
    if (schema) return [name, asType(name, value, schema)];
    if (['confirm', 'wait', 'background'].includes(name)) return [name, value === true];
    throw new Error(`${tool} has no argument "${name.slice(0, 60)}". It has: ${Object.keys(parameters?.properties ?? {}).join(', ') || 'none'}. Nothing was paid.`);
  }));
}

/** The last yes must come before the agent stops waiting for its tool (15 minutes): after that nobody expects the payment. */
const ASK_FOR_MS = 12 * 60_000;

/**
 * Asks with what would run now, and again when that changed while the user decided: another call can change the page meanwhile.
 * A yes for the next minutes, which is what `ask` may give back, counts only from when what the user read is what runs.
 */
export async function askWithQuote<T>(quote: () => T | Promise<T>, ask: (quote: T) => Promise<(() => void) | void>): Promise<void> {
  // Said before the user is asked: a yes could not be used.
  const problem = providerJobs.nowhereToKeep();
  if (problem) throw new Error(`${problem} Nothing was sent.`);
  const began = Date.now();
  const project = providerJobs.scope();
  let shown = await quote();
  for (let tries = 0; tries < 3; tries += 1) {
    const keepYes = await ask(shown);
    if (Date.now() - began > ASK_FOR_MS) throw new Error('The answer came too late, so nothing was paid.');
    if (providerJobs.scope() !== project) throw new Error('Another project was opened while the user was asked, so nothing was paid.');
    const now = await quote();
    if (JSON.stringify(now) === JSON.stringify(shown)) { if (keepYes) keepYes(); return; }
    shown = now;
  }
  throw new Error('What this would run kept changing while the user was asked, so nothing was paid.');
}
