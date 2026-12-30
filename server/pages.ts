/**
 * The open pages (#116). Each tab has an event stream, and is the `sender` of what it asks for: when it goes, its export
 * stops and its questions count as a no. A question goes to the page that caused it, and only a page can answer it: the
 * tools of agents have no way to.
 */
import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { eventOf } from './operations.ts';

/** A stream that breaks is opened again at once; a page that was closed or loaded again is not coming back. */
const GRACE_MS = 10_000;
/** A tab in the background without a stream (#236): browsers let its clocks run once a minute. */
const HIDDEN_GRACE_MS = 150_000;
const MOST_KEPT = 2000;
const MOST_PAGES = 50;

/** Something waits for these: they are never dropped to make room for text that comes in small pieces. */
const ALWAYS_KEPT = /^(consent\.onQuestion|calls\.onDone|studioTools\.onCall)$/;

type Sent = { id: number; event: string; text: string };
export class Page extends EventEmitter {
  readonly id: string;
  /** Of this opening: after a restart of the server the same page counts its events again. */
  readonly #opening = randomBytes(6).toString('hex');
  #kept: Sent[] = [];
  #last = 0;
  #write: ((text: string) => void) | null = null;
  #leaving: NodeJS.Timeout | undefined;
  #isGone = false;
  #graceMs: number;
  constructor(id: string, graceMs: number) { super(); this.id = id; this.#graceMs = graceMs; this.setMaxListeners(0); this.#leaveSoon(); }

  isDestroyed() { return this.#isGone; }
  /** As a service sends it. */
  send(channel: string, payload: unknown) { if (eventOf[channel]) this.tell(eventOf[channel], payload); }
  tell(event: string, payload: unknown) {
    if (this.#isGone) return;
    const sent = { id: ++this.#last, event, text: `id: ${this.#opening}-${this.#last}\nevent: ${event}\ndata: ${JSON.stringify(payload ?? null)}\n\n` };
    this.#kept.push(sent);
    if (this.#kept.length > MOST_KEPT) this.#kept.splice(Math.max(0, this.#kept.findIndex((one) => !ALWAYS_KEPT.test(one.event))), 1);
    this.#write?.(sent.text);
  }
  /** Opens its stream, from the event after `lastId`. Returns what closes it. */
  listen(write: (text: string) => void, lastId: string) {
    clearTimeout(this.#leaving);
    this.#write = write;
    for (const text of this.#after(lastId)) write(text);
    return () => {
      if (this.#write !== write) return; // another one took its place
      this.#write = null;
      this.#leaveSoon();
    };
  }
  /** What was told after `lastId`, for a tab that asks now and then instead of keeping a stream. */
  missed(lastId: string, isHidden: boolean) {
    if (!this.#write) this.#leaveSoon(isHidden ? Math.max(this.#graceMs, HIDDEN_GRACE_MS) : this.#graceMs); // its stream may be open already
    return this.#after(lastId).join('');
  }
  #after(lastId: string) {
    const last = lastId.startsWith(`${this.#opening}-`) ? Number(lastId.split('-')[1]) || 0 : 0;
    this.#kept = this.#kept.filter((sent) => sent.id > last); // the page has the others
    return this.#kept.map((sent) => sent.text);
  }
  #leaveSoon(graceMs = this.#graceMs) {
    clearTimeout(this.#leaving);
    this.#leaving = setTimeout(() => this.leave(), graceMs);
    this.#leaving.unref();
  }
  leave() {
    if (this.#isGone) return;
    clearTimeout(this.#leaving);
    this.#isGone = true;
    this.#kept = [];
    this.emit('destroyed');
  }
}

export const createPages = ({ graceMs = GRACE_MS } = {}) => {
  const pages = new Map<string, Page>();
  return {
    /** The page with this id, which it gives itself when it loads. */
    open: (id: string) => {
      if (!/^[\w-]{16,64}$/.test(id)) throw new Error('A page needs an id.');
      const known = pages.get(id);
      if (known) return known;
      if (pages.size >= MOST_PAGES) throw new Error('Too many pages of the app are open.');
      const page = new Page(id, graceMs);
      page.once('destroyed', () => pages.delete(id));
      pages.set(id, page);
      return page;
    },
    all: () => [...pages.values()],
    /** The one that has this id now: a tab that lost its connection for a while comes back as another. */
    living: (id: string) => { const page = pages.get(id); return page && !page.isDestroyed() ? page : null; },
    closeAll: () => { for (const page of pages.values()) page.leave(); },
  };
};

export type Question = { title: string; message: string; detail?: string; accept: string; cancel?: string; checkbox?: string; pick?: 'folder' | 'file' | 'save'; startFolder?: string; fileName?: string; extensions?: string[] };
export type Answer = { accepted: boolean; remember?: boolean; path?: string };

export const createQuestions = () => {
  const open = new Map<string, { page: Page; settle: (answer: Answer) => void; check?: (answer: Answer) => Promise<void> }>();
  return {
    /** Waits for the user. `check` throws when an answer cannot be used, and the question stays open. */
    ask: (page: Page | null | undefined, question: Question, check?: (answer: Answer) => Promise<void>) => new Promise<Answer>((resolve, reject) => {
      if (!page || page.isDestroyed()) { reject(new Error('There is no open page to ask in.')); return; }
      const questionId = randomBytes(24).toString('base64url');
      const gone = () => { open.delete(questionId); reject(new Error('The page was closed.')); };
      page.once('destroyed', gone);
      open.set(questionId, { page, check, settle: (answer) => { page.removeListener('destroyed', gone); resolve(answer); } });
      page.tell('consent.onQuestion', { questionId, ...question });
    }),
    answer: async (page: Page, questionId: string, answer: Answer) => {
      const question = open.get(questionId);
      if (!question || question.page !== page) throw new Error('This question is not open any more.');
      if (typeof answer?.accepted !== 'boolean') throw new Error('The answer is a yes or a no.');
      if (answer.accepted) await question.check?.(answer);
      if (!open.delete(questionId)) throw new Error('This question is not open any more.'); // answered meanwhile
      question.settle(answer);
    },
  };
};
