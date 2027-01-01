import { showable, visible } from '../utils/showable.ts';
import { askInPage } from './paidConsent.ts';

/**
 * The question before an agent gives the app a workflow for ComfyUI (#273). ComfyUI runs as the user, and its nodes read any
 * picture of the computer by its name, which the rules of the app for files do not see. So the user reads what is in it first.
 */
const MOST_FILES = 40;
type Workflow = Record<string, { class_type: string; inputs?: Record<string, unknown> }>;
const isNode = (value: unknown): value is Workflow[string] => Boolean(value && typeof value === 'object' && typeof (value as { class_type?: unknown }).class_type === 'string');

/** Every workflow in the arguments, however deep, also in a text that is JSON. */
const workflowsIn = (args: unknown): Workflow[] => {
  const found: Workflow[] = [];
  const pending: unknown[] = [args];
  const seen = new Set<object>();
  while (pending.length) {
    const next = pending.pop();
    if (typeof next === 'string') {
      if (/^\s*[[{"]/.test(next)) try { pending.push(JSON.parse(next)); } catch { /* not JSON */ }
    } else if (next && typeof next === 'object' && !seen.has(next)) {
      seen.add(next);
      const values = Object.values(next);
      if (values.some(isNode)) found.push(next as Workflow);
      pending.push(...values); // also beside and inside it: a harmless one must not hide another
    }
  }
  return found;
};

/** What in it can be the name of a file: a path, or a name with an extension. */
const textsIn = (value: unknown): string[] => (typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(textsIn) : []);
const filesOf = (workflow: Workflow) => Object.values(workflow).filter(isNode).flatMap((node) => Object.entries(node.inputs ?? {}).flatMap(([name, value]) => textsIn(value).map((text) => [name, text] as const))
  .filter(([, value]) => /^\s*([\\/~]|[a-z]:|file:|\.[^\s.])|\.\.[\\/]/i.test(value) || /^\s*[^\s\\/]+([\\/][^\s\\/]+)+(\s*\[\w+\])?\s*$/.test(value) || /\[(input|output|temp)\]\s*$/.test(value) || (!value.includes('\n') && /\.[a-z0-9]{2,11}(\s*\[\w+\])?\s*$/i.test(value)))
  .map(([name, value]) => `- ${visible(node.class_type).slice(0, 60)} · ${visible(name).slice(0, 40)}: ${showable(value)}`));

/** With a yes, until the page closes: an agent that tries a workflow again with the same text is not asked about. */
const allowed = new Set<string>();

export const allowComfyWorkflows = async (args: unknown, agent: string) => {
  const workflows = workflowsIn(args).filter((workflow) => !allowed.has(JSON.stringify(workflow)));
  if (!workflows.length) return;
  const counts = new Map<string, number>();
  for (const { class_type } of workflows.flatMap((workflow) => Object.values(workflow).filter(isNode))) counts.set(class_type, (counts.get(class_type) ?? 0) + 1);
  const files = [...new Set(workflows.flatMap(filesOf))];
  if (files.length > MOST_FILES || counts.size > 200) throw new Error('This ComfyUI workflow is too large to show to the user, so it was not used. Ask the user to paste it on the Images page.');
  const nodes = [...counts].map(([name, count]) => `${visible(name).slice(0, 80)}${count > 1 ? ` ×${count}` : ''}`).join(', ');
  await askInPage({
    title: 'Use this ComfyUI workflow?',
    message: `${visible(agent.replace(/\s+/g, ' ')).slice(0, 80)} wants to run its own ComfyUI workflow`,
    detail: `Nodes:\n- ${nodes}\n${files.length ? `Files it names:\n${files.join('\n')}` : '\nIt names no files.'}`,
    footer: 'ComfyUI can read any file on your computer that a workflow names. Choose “Do not use” if you do not recognize a file or a node.',
    accept: 'Use it',
    cancel: 'Do not use',
    isRisky: true,
  }, 'the workflow was not used');
  workflows.forEach((workflow) => allowed.add(JSON.stringify(workflow)));
};
