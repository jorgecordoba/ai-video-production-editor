/**
 * "Do and don't" of a character in one format, without AI (#243): one rule per line, `DO: …` or `DON'T EVER: …`.
 * Whatever way it was written, only the words that say which of the two it is are taken out. A rule must never
 * end as its opposite: where a text can be read in two ways, it stays together as it was written.
 */
export type DoDontRules = { dos: string[]; donts: string[] };
type Kind = keyof DoDontRules;

const NOT = String.raw`do not(?: ever)?|don'?ts?(?: ever)?|never(?:,? ever)?|nunca(?: jam[aá]s)?|jam[aá]s`;
/** "Don't: run": what follows on the line is of that kind. */
const HEADING: Array<[Kind, RegExp]> = [
  ['donts', new RegExp(String.raw`^(?:${NOT}|no)(?: ?:| [-–—]) ?(?=\S)`, 'i')],
  ['dos', /^(?:do'?s?|always|yes|siempre|s[ií])(?: ?:| [-–—]) ?(?=\S)/i],
];
/** "Never smokes", "She always limps". */
const OPENING: Array<[Kind, RegExp]> = [
  ['donts', new RegExp(String.raw`^(?:(?:he|she|they|it) )?(?:${NOT}),? (?!ever\b)(?=[^\s:])`, 'i')],
  ['dos', /^(?:(?:he|she|they|it) )?(?:always|siempre),? (?=[^\s:])/i],
];
/** "Things she never does:" is the title of the lines below it, and so is "Never" alone. */
const TITLE = new RegExp(String.raw`^(?:.{1,80}:|(?:${NOT}|do'?s?|always|siempre)[.:!]*)$`, 'i');
/** "Things to avoid", with no colon. */
const LIST_NAME = /\b(?:things?|what|cosas?|lo que|avoid|evitar|forbidden|prohibited|prohibid[oa]s?|allowed|rules?)\b/i;
/** "Mara must never", "Things to avoid": the words that say no are the last ones. */
const ENDS_NOT = new RegExp(String.raw`^[^.?;]*(?:^|[^\p{L}])(?:${NOT}|(?:must|can|should|may|will|does) ?not(?: ever)?|(?:must|can|should|wo|does)n't(?: ever)?|avoids?|no (?:puede|debe)|evitar?)(?: (?:do|does|be|ever|hacer|hace|this|these|the following|things?|any of (?:this|these)|lo siguiente|esto))*[ .:!]*$`, 'iu');
/** Words with a "no" that ask for something. */
const ASKS = /\b(?:no matter (?:what|how|who|where)|without (?:exception|fail)|(?:not|never|don't) (?:to )?(?:forgets?|fails?)|sin (?:excepci[oó]n|falta)|(?:no|nunca) (?:se )?olvid\p{L}*|pase lo que pase)(?!\p{L})/iu;
const saysNot = (title: string) => {
  if (ASKS.test(title)) return false;
  // "When not working:" is when, not what. "When angry, never:" is what.
  if (!CONDITION.test(title)) return SAYS_NOT.test(title);
  return ENDS_NOT.test(title) || SAYS_NOT.test(title.split(',').slice(1).join(','));
};
/** "Don't:" with nothing below it. */
const BARE = new RegExp(String.raw`^(?:${NOT}|no|do'?s?|always|yes|siempre|s[ií]) ?:$`, 'i');
const SAYS_NOT = /\b(?:not|no|never|don'?ts?|can'?t|cannot|avoid(?:s|ed)?|forbidden|prohibited|banned|without|nunca|jam[aá]s|evitar?|prohibid[oa]s?)\b|n't\b/i;
const SAYS_DO = /\b(?:do'?s?|always|must|should|yes|s[ií]|siempre|hacer|debe)\b/i;
/** Words of a title that say nothing more than its kind. */
const PLAIN_TITLE = /\b(?:things?|what|that|this|these|following|be|done|doing|list|to|and|or|y|do|does|don'?ts?|do'?s|ever|not|no|never|always|must|should|allowed|he|she|they|it|avoid|forbidden|prohibited|rules?|the|character|yes|s[ií]|siempre|nunca|jam[aá]s|cosas?|que|lo|debe|hacer|hace|evitar|prohibid[oa]s?)\b/gi;

const BULLET = /^(?:[-*+•◦○●▪▫■□·‣►➤–—✓✔✅☑] ?(?=\S)|(?:\d{1,2}[.)]|[a-z]\)) )/iu;
/** A mark that says no by itself. */
const CROSS = /^[✗✘✖❌🚫⛔] ?(?=\S)/u;
/** The marks of headings, quotes and bold text of markdown. */
const withoutMarkdown = (line: string) => line.replace(/\*{2,}|_{2,}/g, '').replace(/^(?:[#>]+ )+/, '').replace(/^([-*+] )?\[[ x]?\] /i, '- ').replace(/^([*_])([^*_]+)\1(:?)$/, '$2$3').trim();
/** Another heading on the same line. */
const INLINE_HEADING = new RegExp(String.raw` (?=(?:DO|ALWAYS|(?:${NOT}|[dD][oO][nN]'?[tT](?: [eE][vV][eE][rR])?|[nN]ever)) ?:)`, 'g');
/** "…, never …", "… but always …", not between brackets. */
const INLINE_RULE = new RegExp(String.raw`(?![^(]*\))(?:(?:[;,] ?| [-–—] )(?:(?:but|and|y|pero) )?(?=(?:${NOT}|always|siempre) \S)| (?:but|and|y|pero) (?=(?:${NOT}|always|siempre) \S))`, 'gi');
/** What starts so is told of the whole sentence, or of the one before. */
const CONDITION = /^(?:if|when|whenever|while|until|in|with|at|on|after|before|during|around|near|as|by|for|from|to|because|since|although|though|si|cuando|mientras|hasta|en|con|al|ante|durante|antes|despu[eé]s|tras|aunque|como|para|por|cerca)\b/i;
const EXCEPTION = /^(?:except|unless|but|only|other than|apart from|and|or|salvo|excepto|menos|a menos|solo|s[oó]lo|pero|y|o)\b/i;
/** A line that starts so goes with the rule above it. */
const GOES_ON = /^(?:except|unless|but|other than|apart from|and|or|salvo|excepto|menos|a menos|pero|y|o)\b/i;
/** The full stop of "Mr." or of an initial ends nothing. */
const ABBREVIATION = /(?:^| )(?:mr|mrs|ms|dr|st|prof|sr|sra|jr|vs|etc|\p{L})\.$/iu;

const sentencesOf = (line: string) => line.split(/(?<=[.!?]) (?=[\p{Lu}¡¿"'])/u).reduce<string[]>((all, part) => {
  const last = all.at(-1);
  if (last !== undefined && (ABBREVIATION.test(last) || EXCEPTION.test(part))) all[all.length - 1] = `${last} ${part}`;
  else all.push(part);
  return all;
}, []);
const rulesOf = (line: string) => line.split(INLINE_HEADING).flatMap(sentencesOf)
  .flatMap((sentence) => (CONDITION.test(HEADING.reduce((rest, [, pattern]) => rest.replace(pattern, ''), sentence)) ? [sentence] : sentence.split(INLINE_RULE)));

/** Longer texts are left as they are. */
export const MAX_TEXT = 10_000;

export const parseDoDont = (text: unknown): DoDontRules => {
  const rules: DoDontRules = { dos: [], donts: [] };
  // One space between words: the expressions above count on it. Marks that are not seen say nothing.
  const lines = (typeof text === 'string' ? text : '').slice(0, MAX_TEXT).replace(/\p{Cf}/gu, '').replace(/[‘’´`]/g, "'")
    .split(/[\r\n\u2028\u2029]/).map((line) => line.replace(/\uFE0F/g, '').replace(/[\s\p{Cc}]+/gu, ' ').trim()).map(withoutMarkdown);
  let title: { kind: Kind; about: string; isUsed: boolean; hasBullets: boolean; isOver: boolean } | null = null;
  let last: Kind | null = null; // the kind of the rule written last
  let isHead = false; // that rule has bullets below: nobody can tell if they are part of it
  const join = (rule: string, mark: string) => { if (last) rules[last].push(`${rules[last].pop()}${mark}${rule}`); };
  const isMarked = (line: string) => [...HEADING, ...OPENING].some(([, pattern]) => pattern.test(line));
  const add = (kind: Kind, rule: string) => {
    const clean = rule.replace(/[ ;,]+$/, '').trim();
    const whole = clean && title?.about ? `${clean} (${title.about})` : clean;
    if (!whole) return;
    // The rule written last is always the last of its kind, for what is joined to it.
    rules[kind] = [...rules[kind].filter((other) => other !== whole), whole];
    last = kind;
  };
  lines.forEach((full, index) => {
    if (!full) { if (title?.isUsed) title = { ...title, isOver: true }; return; }
    const crossed = full.replace(BULLET, '').replace(CROSS, '');
    const isCrossed = CROSS.test(full.replace(BULLET, ''));
    const isBullet = crossed !== full;
    const next = lines.slice(index + 1).find(Boolean);
    const isAboveBullets = !isBullet && next !== undefined && (BULLET.test(next) || CROSS.test(next));
    const isPlain = !crossed.replace(PLAIN_TITLE, '').replace(/[^\p{L}\p{N}]/gu, '');
    const isTitle = TITLE.test(crossed) || (ENDS_NOT.test(crossed) && !ASKS.test(crossed)) || (isPlain && SAYS_NOT.test(crossed) && (isAboveBullets || LIST_NAME.test(crossed) || !/\b(?:it|that|this|these)\b/i.test(crossed)));
    const line = isCrossed && !isTitle && !isMarked(crossed) ? `DON'T EVER: ${crossed}` : crossed;
    if (!isTitle && !isMarked(line)) {
      if (last && GOES_ON.test(line)) { join(line, ' '); return; }
      if (last && isHead && isBullet) { join(line, ' - '); return; }
      if (last === 'donts' && title?.kind === 'donts' && title.isUsed && !isBullet) {
        // After "Don't:", a line without the mark of the others, or after an empty one: is it one more, or not?
        // A paragraph after a list with marks is not.
        if (title.hasBullets !== title.isOver) { join(line, '; '); return; }
      }
    }
    isHead = false;
    if (title?.isUsed && !isBullet && (title.hasBullets || title.isOver)) title = null;
    if (BARE.test(line) && next === undefined) return;
    if (isTitle && next !== undefined) {
      const isBoth = /\bdo'?s?\b.*\b(?:and|or|y|&|\/)\b.*\bdon'?ts?\b/i.test(line);
      const kind: Kind = isBoth ? 'dos' : saysNot(line) ? 'donts' : ASKS.test(line) || SAYS_DO.test(line) || !title || title.isUsed ? 'dos' : title.kind;
      const words = line.replace(/[:.!]+$/, '');
      title = { kind, about: words.replace(PLAIN_TITLE, '').replace(/[^\p{L}\p{N}]/gu, '') ? words : '', isUsed: false, hasBullets: false, isOver: false };
      return;
    }
    let headed: Kind | null = null; // the last rule came from a heading on this line
    for (const part of rulesOf(line)) {
      let rule = part.trim();
      const heading = HEADING.find(([, pattern]) => pattern.test(rule));
      if (heading) rule = rule.replace(heading[1], '');
      let kind: Kind = heading?.[0] ?? title?.kind ?? 'dos';
      let isOpened = false;
      for (let opening; (opening = OPENING.find(([, pattern]) => pattern.test(rule)));) {
        // "Never always agree" is not a thing to do. "Always wears gloves" is, though the list above was of the other kind.
        if (opening[0] === 'dos' && kind === 'donts' && (heading || isOpened || isBullet)) break;
        [kind] = opening;
        isOpened = true;
        rule = rule.replace(opening[1], '');
      }
      if (!heading && !isOpened && headed && rules[headed].length) {
        // "Don't: shout. Speaks softly.": nobody can tell what the second one is.
        rules[headed].push(`${rules[headed].pop()} ${rule}`);
        continue;
      }
      add(kind, rule);
      headed = heading ? kind : null;
    }
    if (title) title = { ...title, isUsed: true, hasBullets: title.hasBullets || isBullet, isOver: false };
    else isHead = isAboveBullets && (!/[.!?]$/.test(line) || /\b(?:following|these|this|siguientes?|esto)[.!]$/i.test(line));
  });
  return rules;
};

export const joinDoDont = ({ dos, donts }: DoDontRules) => [...dos.map((rule) => `DO: ${rule}`), ...donts.map((rule) => `DON'T EVER: ${rule}`)].join('\n');
export const isTooLongToSort = (text: unknown) => typeof text === 'string' && text.length > MAX_TEXT;
export const formatDoDont = (text: string | null | undefined) => (isTooLongToSort(text) ? String(text) : joinDoDont(parseDoDont(text)));

/** The rules that fit, whole: half of one could say the opposite. */
export const rulesWithin = (rules: string[], max: number) => {
  let left = max;
  const kept: string[] = [];
  for (const rule of rules) {
    left -= rule.length + 2;
    if (left < 0) break;
    kept.push(rule);
  }
  return kept;
};
/** How much of each kind goes into the request of a shot. */
export const MAX_RULES_IN_SHOT = 400;
