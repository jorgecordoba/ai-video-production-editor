/**
 * Who may talk to the server (#116). It listens on 127.0.0.1, but any web page the user visits can send requests there:
 * - `Host` is exactly ours: a name that a hostile page points to 127.0.0.1 (DNS rebinding) is refused;
 * - `Sec-Fetch-Site` and `Origin` say that the request comes from our own page, not from another site or port;
 * - the start address gives, once, the two halves of the session: a cookie, for the pictures and players that cannot send a
 *   header, and a key that the page sends in one. The cookie alone only opens media: a browser also sends it to other
 *   programs of 127.0.0.1, whatever their port, and they could use it.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';

export const API = '/api/v1';
/** A start address that nobody opens stops working. */
const START_MINUTES = 30;

const same = (given: string, own: string) => {
  const [one, other] = [Buffer.from(given), Buffer.from(own)];
  return one.length === other.length && timingSafeEqual(one, other);
};

export class Refused extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export const createGuards = (host: string, now: () => number = Date.now) => {
  const origin = `http://${host}`;
  // With the port: a browser keeps one cookie of a name for all the servers of 127.0.0.1, and the second one took the page of the first away (#175).
  const COOKIE = `studio_session_${/\d+$/.exec(host)?.[0] ?? ''}`;
  const session = randomBytes(32).toString('base64url');
  const key = randomBytes(32).toString('base64url');
  const starts = new Map<string, number>();

  return {
    origin,
    assertHost: (headers: Headers) => {
      if (headers.get('host') !== host) throw new Refused(403, 'This server only answers at its own address.');
    },
    /** For everything of the API but the start address. */
    assertPage: (method: string, headers: Headers, { isMedia = false } = {}) => {
      // Browsers write it, and a page cannot change it. "same-site" is another port of this computer.
      if (headers.get('sec-fetch-site') !== 'same-origin') throw new Refused(403, 'Only the page of the app can use this.');
      const from = headers.get('origin');
      const changes = method !== 'GET' && method !== 'HEAD';
      if (from === null ? changes : from !== origin) throw new Refused(403, 'Only the page of the app can use this.');
      // Another site cannot add a header without asking first (CORS), and that is never answered.
      if (changes && headers.get('x-studio-request') !== '1') throw new Refused(403, 'Only the page of the app can use this.');
      const cookies = (headers.get('cookie') ?? '').split(';').map((entry) => entry.trim()).filter((entry) => entry.startsWith(`${COOKIE}=`));
      if (!cookies.some((entry) => same(entry.slice(COOKIE.length + 1), session)) || !(isMedia || same(headers.get('x-studio-key') ?? '', key))) throw new Refused(401, 'This page has no session: the browser was closed, or this is another one.\n\nPress Enter where the server runs to get a new address, and open it. (In Docker: docker compose kill -s USR2 studio, and read its log.) Your projects are on the disk, as they were last saved.');
    },
    /** An address that opens the app once. */
    startAddress: () => {
      for (const [old, until] of starts) if (until < now()) starts.delete(old);
      const code = randomBytes(32).toString('base64url');
      starts.set(code, now() + START_MINUTES * 60_000);
      return `${origin}${API}/session?start=${code}`;
    },
    /** The cookie for a start code, which then stops working, and where the page gets its key: after "#", which is not sent anywhere. */
    openSession: (code: string) => {
      const until = starts.get(code);
      starts.delete(code);
      if (!until || until < now()) throw new Refused(403, 'This start address was used already, or is too old. Press Enter where the server runs to get another one (in Docker: docker compose kill -s USR2 studio, and read its log).');
      return { cookie: `${COOKIE}=${session}; HttpOnly; SameSite=Strict; Path=${API}`, page: `/#studio-key=${key}` };
    },
  };
};
