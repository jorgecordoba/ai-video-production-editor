// node --test reporter for CI: prints failing tests as GitHub error annotations, which can be read
// without signing in. Failures are grouped by file and error so they fit GitHub's size limits.
const escape = (text) => String(text).replace(/%/g, '%25').replace(/\r/g, '').replace(/\n/g, '%0A');

const firstLine = (error) => {
  const inner = error?.cause ?? error;
  const message = inner?.message ?? String(inner ?? 'failed');
  return message.split('\n').map((line) => line.trim()).filter(Boolean).slice(0, 3).join(' | ').slice(0, 240);
};

export default async function* githubAnnotations(source) {
  const groups = new Map();
  let total = 0;
  for await (const event of source) {
    if (event.type !== 'test:fail') continue;
    const { name, file, details } = event.data;
    // Skip parent suites whose failure only repeats a child's.
    if (details?.error?.failureType === 'subtestsFailed') continue;
    total += 1;
    const where = file ? file.replace(/\\/g, '/').replace(/^.*?\/((?:src|electron)\/)/, '$1') : '?';
    const key = `${where}\u0000${firstLine(details?.error)}`;
    groups.set(key, [...(groups.get(key) || []), name]);
  }
  if (total === 0) return;
  const lines = [...groups].map(([key, names]) => {
    const [where, message] = key.split('\u0000');
    const shown = names.slice(0, 3).join(' / ') + (names.length > 3 ? ` / +${names.length - 3} more` : '');
    return `${where} [${names.length}] ${shown}: ${message}`;
  });
  const parts = [];
  let current = [];
  for (const line of lines) {
    if (current.join('\n').length + line.length > 3500) { parts.push(current); current = []; }
    current.push(line);
  }
  parts.push(current);
  for (const [index, part] of parts.slice(0, 9).entries()) {
    yield `::error title=${total} failing tests in ${groups.size} groups (part ${index + 1}/${parts.length})::${escape(part.join('\n'))}\n`;
  }
}
