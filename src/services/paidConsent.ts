import { showable } from '../utils/showable.ts';

/**
 * The question before an agent, or the assistant in the app, spends money (#153). Only the page draws it and only the
 * user answers it: no tool can. Without a page, an answer or a yes, nothing is paid.
 */
export type PaidRequest = {
  /** Who asks, as it says of itself: "Claude Code", "The assistant". */
  agent: string;
  /** Which one it really is. Without it (a script) each call is asked about: there is nobody to remember. */
  caller?: string;
  /** What it would do, in words: "Filming shots". */
  action: string;
  /** The name of the project that is open: another agent may have opened it meanwhile (#175). */
  project?: string;
  /** What it runs with, a line each. */
  details: string[];
  /** Null when the app does not know it. */
  price: string | null;
  /** A yes "for a while" ends when this changes: another project was opened. */
  scope: string;
};
export type PaidQuestion = { title: string; message: string; detail: string; footer: string; accept: string; cancel: string; checkbox?: string; /** Its yes is not the main button. */ isRisky?: boolean };
export type AskUser = (question: PaidQuestion, signal: AbortSignal) => Promise<{ accepted: boolean; remember?: boolean }>;

const REMEMBER_MINUTES = 30;
/** Less than what an agent waits for a tool (server/services/studio-mcp-server.js). */
const ANSWER_MINUTES = 10;

let askUser: AskUser | null = null;
const allowedUntil = new Map<string, number>();
/** For the whole page, as a program can take a new name or session for each question: they must not cover the app. */
let open: AbortController | null = null;
let refusals = 0;
let quietUntil = 0;
const MOST_REFUSALS = 5;
const QUIET_MINUTES = 10;
const oneLine = (text: string) => showable(text.replace(/\s+/g, ' ').trim());

/** The page that draws the questions. Gives back how to stop. */
export const setPaidAsker = (ask: AskUser) => {
  askUser = ask;
  return () => { if (askUser === ask) askUser = null; };
};

/** The user stopped the agent: a later click on what it asked must not pay. */
export const closePaidQuestion = () => open?.abort('stopped');

/** Shows a question of the page and waits for a yes. Throws without one, and says what did not happen. */
export const askInPage = async (question: PaidQuestion, nothing: string): Promise<{ remember: boolean }> => {
  const refused = `${nothing}. Do not try again unless the user asks for it.`;
  if (!askUser) throw new Error(`There is no page of the app to ask the user in, so ${refused}`);
  if (quietUntil > Date.now()) throw new Error(`The user said no ${MOST_REFUSALS} times in a row and is not asked for ${QUIET_MINUTES} minutes, so ${refused}`);
  if (open) throw new Error(`The user is still being asked about something else, so ${nothing}. Wait for that answer first.`);
  const giveUp = open = new AbortController();
  const timer = setTimeout(() => giveUp.abort(), ANSWER_MINUTES * 60_000);
  try {
    const given = askUser(question, giveUp.signal);
    const ended = new Promise<never>((_, reject) => giveUp.signal.addEventListener('abort', () => reject(new Error(`${giveUp.signal.reason === 'stopped' ? 'The user stopped the agent' : `The user did not answer in ${ANSWER_MINUTES} minutes`}, so ${refused}`)), { once: true }));
    const { accepted, remember } = await Promise.race([given, ended]);
    refusals = accepted ? 0 : refusals + 1;
    if (refusals >= MOST_REFUSALS) { refusals = 0; quietUntil = Date.now() + QUIET_MINUTES * 60_000; }
    if (!accepted) throw new Error(`The user said no, so ${refused}`);
    return { remember: Boolean(remember) };
  } finally { clearTimeout(timer); open = null; }
};

/**
 * Waits for the yes of the user. Throws when there is none, and then nothing may be sent. What it gives back keeps the yes
 * for the next minutes, if they chose that: to be called when what they read is still what runs.
 */
export const askToPay = async ({ agent, caller, action, project, details, price, scope }: PaidRequest): Promise<() => void> => {
  const key = JSON.stringify([caller, scope]);
  if (caller && (allowedUntil.get(key) ?? 0) > Date.now()) return () => undefined;
  // Without quotes of its own, so that it cannot pass for words of the app (#175).
  const name = [...oneLine((project ?? '').replace(/["“”„‟«»]/g, ' ')).trim()].slice(0, 40).join('');
  const { remember } = await askInPage({
    title: 'Spend money on this?',
    message: `${oneLine(agent)} wants to use a paid service: ${oneLine(action)}${name ? `, in the project “${name}”` : ''}`,
    detail: details.map(oneLine).join('\n'),
    footer: `Price: ${oneLine(price ?? 'not known here; the provider bills it')}`,
    accept: 'Allow and pay',
    cancel: 'Do not pay',
    ...(caller ? { checkbox: `Do not ask again about ${oneLine(agent)} for ${REMEMBER_MINUTES} minutes. Until then it can spend without asking, in this project.` } : {}),
  }, 'nothing was paid');
  return () => { if (remember && caller) allowedUntil.set(key, Date.now() + REMEMBER_MINUTES * 60_000); };
};
