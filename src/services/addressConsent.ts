import { fileAddress } from '../utils/fileUrl.ts';
import { visible } from '../utils/showable.ts';
import { askInPage } from './paidConsent.ts';

/**
 * The question before an agent, or the assistant in the app, makes the app load an address of the internet (#262). The
 * address itself can carry what the agent has read, so it is shown whole. Only the user answers; without a yes, nothing is loaded.
 */
const LONGEST = 2000;
const MOST = 30;
/** The sites with a yes, until the page closes. */
const allowedSites = new Set<string>();

/** As the browser reads it: it leaves out line breaks and what is before the address, as the tools do with any space of Unicode (trim). Null when it is no address of a network. */
const networkAddress = (text: string): URL | null => {
  if (!/^[\s\u0000-\u0020]*[h\\/]/i.test(text)) return null; // most texts, some of many MB
  const read = text.trim().replace(/[\t\n\r]/g, '').replace(/^[\s\u0000-\u0020]+/, '');
  if (!/^(?:https?:|[\\/]{2})/i.test(read)) return null;
  try { return new URL(read, 'http://localhost/'); } catch {
    if (!/^https?:/i.test(read)) return null; // words after two bars
    throw new Error('This web address cannot be read, so nothing was loaded. Write it whole and without spaces.');
  }
};

/**
 * The addresses to look at in a text of a call. Only the LoRA field is a list by commas (`loraWeightsOf`, which refuses
 * what is not an address or a name). Any other field is loaded as one address, so it is always looked at whole: its parts
 * may be known, and what they are together not. Parts are looked at too, but for text with spaces between its words.
 */
const addressesOf = (text: string, field: string): string[] => {
  const isList = /loraUrl$/i.test(field);
  if (!isList && !/,\s*https?:/i.test(text)) return [text];
  const parts = text.split(',').map((part) => part.trim()).filter(Boolean);
  if (isList) return parts;
  return parts.some((part) => /\s/.test(part)) ? [text] : [text, ...parts];
};

/** What the project loads from. An address in a text of the project was perhaps written there by an agent, inside other words. */
const LOADED = /(?:url|uri|versions)s?$/i;
/** Every text in it with the name of its field, however deep, and in the texts that are JSON. `isLoaded`: only of the fields that hold what is loaded. */
const textsIn = function* (value: unknown, isLoaded = false): Generator<[text: string, field: string]> {
  const pending: Array<[value: unknown, isWanted: boolean, field: string]> = [[value, !isLoaded, '']];
  const seen = new Set<object>();
  while (pending.length) {
    const [next, isWanted, field] = pending.pop()!;
    if (typeof next === 'string') {
      if (isWanted) yield [next, field];
      if (!isLoaded && /^\s*[[{"]/.test(next)) try { pending.push([JSON.parse(next), true, '']); } catch { /* not JSON */ }
    } else if (next && typeof next === 'object' && !seen.has(next)) {
      seen.add(next);
      for (const [key, child] of Object.entries(next)) {
        if (!isLoaded) pending.push([key, true, '']);
        pending.push([child, !isLoaded || (Array.isArray(next) ? isWanted : LOADED.test(key)), key]);
      }
    }
  }
};

export type Declared = { type?: unknown; properties?: Record<string, unknown>; items?: unknown };
/** A list where a tool expects a text would be joined into one address that nobody has seen (#262). */
const assertTexts = (value: unknown, declared: unknown, name = 'arguments') => {
  const { type, properties, items } = (declared ?? {}) as Declared;
  const types = [type].flat().map((entry) => String(entry).toLowerCase());
  if (!value || typeof value !== 'object') return;
  if (types.includes('string') && !types.includes('array') && !types.includes('object')) throw new Error(`"${name}" must be a text. Nothing was done.`);
  if (Array.isArray(value)) value.forEach((entry) => assertTexts(entry, items, name));
  else for (const [key, entry] of Object.entries(value)) if (properties && Object.hasOwn(properties, key)) assertTexts(entry, properties[key], key);
};

/** Throws unless the user allows the addresses that a call names. Those that the project already uses are not asked about. */
export const allowAddresses = async (args: unknown, agent: string, project: () => unknown, declared?: unknown) => {
  assertTexts(args, declared);
  const asked = new Map<string, URL>();
  for (const [text, field] of textsIn(args)) for (const one of addressesOf(text, field)) {
    const url = networkAddress(one);
    if (url && fileAddress(one.trim()) === one.trim() && !allowedSites.has(url.origin)) asked.set(url.href, url); // but for a file of an open project
  }
  if (!asked.size) return;
  for (const [text] of textsIn(project(), true)) {
    let url: URL | null = null;
    try { url = networkAddress(text); } catch { /* a damaged one of the project is no yes */ }
    if (url && asked.delete(url.href) && !asked.size) return;
  }
  const all = [...asked.values()];
  if (all.length > MOST) throw new Error(`One call can name ${MOST} new addresses at most, as the user reads each one. Nothing was loaded.`);
  if (all.some(({ href }) => href.length > LONGEST)) throw new Error(`An address of more than ${LONGEST} characters cannot be shown to the user, so nothing was loaded. Save the file in the project and name it by its path.`);
  const sites = [...new Set(all.map(({ origin }) => origin))];
  const { remember } = await askInPage({
    title: all.length === 1 ? 'Open this web address?' : `Open these ${all.length} web addresses?`,
    message: `${visible(agent.replace(/\s+/g, ' ')).slice(0, 80)} wants the app to load ${all.length === 1 ? 'a web address' : `${all.length} web addresses`} from ${sites.length === 1 ? visible(sites[0]) : `${sites.length} sites`}`,
    detail: all.map(({ href }) => visible(href)).join('\n\n'),
    footer: `${sites.length === 1 ? 'This site receives the full address above.' : 'Each site receives its full address above.'} Choose “Do not open” if it has text of yours, or if you do not know the site.`,
    accept: 'Allow',
    cancel: 'Do not open',
    checkbox: `Do not ask again about ${sites.length === 1 ? visible(sites[0]) : `these ${sites.length} sites`} until I close the app.`,
    isRisky: true,
  }, 'nothing was loaded');
  if (remember) sites.forEach((site) => allowedSites.add(site));
};
