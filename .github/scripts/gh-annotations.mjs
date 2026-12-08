// node --test reporter for CI: collects failing tests and prints one GitHub error annotation
// listing them all (GitHub shows at most 10 annotations per step, so they are grouped).
const escape = (text) => String(text).replace(/%/g, '%25').replace(/\r/g, '').replace(/\n/g, '%0A');

const firstLine = (error) => {
  const inner = error?.cause ?? error;
  const message = inner?.message ?? String(inner ?? 'failed');
  return message.split('\n').slice(0, 3).join(' | ').slice(0, 300);
};

export default async function* githubAnnotations(source) {
  const failures = [];
  for await (const event of source) {
    if (event.type !== 'test:fail') continue;
    const { name, file, details } = event.data;
    // Skip parent suites whose failure only repeats a child's.
    if (details?.error?.failureType === 'subtestsFailed') continue;
    const where = file ? file.replace(/\\/g, '/').replace(/^.*?\/((?:src|electron)\/)/, '$1') : '?';
    failures.push(`${where} > ${name}: ${firstLine(details?.error)}`);
  }
  if (failures.length === 0) return;
  const chunks = [];
  for (let i = 0; i < failures.length; i += 40) chunks.push(failures.slice(i, i + 40));
  for (const [index, chunk] of chunks.entries()) {
    yield `::error title=${failures.length} failing tests (part ${index + 1}/${chunks.length})::${escape(chunk.join('\n'))}\n`;
  }
}
