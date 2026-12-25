/**
 * Questions about what the app is asked to start or contact (#20). The page, a project or an agent can fill in
 * a command or an address, so the user decides in a native dialog, which none of them can answer.
 */
const nodeFs = require('fs');

/** One question at a time: ten at once would be answered without reading. */
const oneByOne = () => {
  let last = Promise.resolve();
  return (task) => { const next = last.then(task); last = next.catch(() => undefined); return next; };
};

/** Text that could look different from what it does: line breaks, control, reversed or blank letters, and gaps that push the end out of sight. */
const UNSHOWABLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]|[^\S ]| {3}/u;
const MAX_SHOWN = 600;

const showable = (text) => {
  if (UNSHOWABLE.test(text)) throw new Error('It has line breaks, long gaps or invisible characters, so it was not started.');
  if (text.length > MAX_SHOWN) throw new Error(`It is longer than ${MAX_SHOWN} characters, so it was not started.`);
  return text;
};

/** After this many refusals nothing else is asked until the app restarts, so a page or an agent cannot insist. */
const MAX_REFUSED = 5;

/**
 * What the user allowed to run, exactly as it was shown: any change asks again.
 * `ask({ kind, lines }, context)` answers true or false.
 */
const createProgramConsent = ({ storePath, ask, fs = nodeFs }) => {
  const allowed = new Set();
  const pending = new Map();
  const queue = oneByOne();
  let refusals = 0;
  try { for (const key of JSON.parse(fs.readFileSync(storePath, 'utf8'))) if (typeof key === 'string') allowed.add(key); } catch { /* none yet */ }
  return async (kind, values, context) => {
    const lines = values.map(([label, value]) => [label, showable(String(value))]);
    const key = JSON.stringify([kind, ...lines]);
    if (allowed.has(key)) return;
    if (!pending.has(key)) {
      pending.set(key, queue(() => {
        if (refusals >= MAX_REFUSED) throw new Error('Not started: several programs were refused. Restart the app to be asked again.');
        return ask({ kind, lines }, context);
      }).then((yes) => {
        if (!yes) { refusals += 1; return false; }
        allowed.add(key);
        try { fs.writeFileSync(storePath, JSON.stringify([...allowed], null, 2)); } catch { /* asked again next time */ }
        return true;
      }).finally(() => pending.delete(key)));
    }
    if (!(await pending.get(key))) throw new Error('Not started: you did not allow it.');
  };
};

/**
 * Requests to other computers on the local network: one question per computer. A refusal lasts until the app restarts.
 * Returns true, false or a promise of one of them. `unknownHost(url)` is '' when there is nothing to ask.
 */
const createNetworkGate = ({ unknownHost, trust, ask }) => {
  const refused = new Set();
  const pending = new Map();
  const queue = oneByOne();
  return (url, context) => {
    const host = unknownHost(url);
    if (!host) return true;
    if (refused.has(host)) return false;
    if (!pending.has(host)) {
      pending.set(host, queue(async () => {
        if (!unknownHost(url)) return true; // allowed while another question was open
        if (refused.size >= MAX_REFUSED) return false;
        const yes = await ask(host, context);
        if (yes) trust([host]); else refused.add(host);
        return Boolean(yes);
      }).catch(() => false).finally(() => pending.delete(host)));
    }
    return pending.get(host);
  };
};

module.exports = { createProgramConsent, createNetworkGate };
