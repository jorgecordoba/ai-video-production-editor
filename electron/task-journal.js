/**
 * pending-tasks.json (src/utils/runwayTaskJournal.ts), written by several windows (#127). Each writes the whole list as it
 * knows it, so what another one put there since is kept: those are paid tasks and results.
 */
const listOf = (value) => (Array.isArray(value) ? value : []);
/** The same rules as `parseRunwayTaskJournal`: the file may come from someone else, and one odd entry must not stop the others. */
const isTask = (task) => Boolean(task && typeof task.taskId === 'string' && task.taskId && ['video', 'draft-enhance', 'image'].includes(task.kind));
/** Only its texts, numbers and yes or no, which is all that an entry has: what is nested can make the file too long to write. */
const flat = (entry) => Object.fromEntries(Object.entries(entry).filter(([name, value]) => name !== '__proto__' && ['string', 'number', 'boolean'].includes(typeof value)));
const cleaned = (journal) => ({
  shots: listOf(journal?.shots).filter((entry) => entry && Number.isFinite(entry.shot)).map(({ shot, tasks }) => ({ shot, tasks: listOf(tasks).filter(isTask).map(flat) })).filter(({ tasks }) => tasks.length),
  video: listOf(journal?.video).filter(isTask).map(flat),
  delivered: listOf(journal?.delivered).filter((entry) => entry && Number.isFinite(entry.shot))
    .map(({ shot, urls, task }) => ({ shot, urls: listOf(urls).filter((url) => typeof url === 'string' && url), ...(isTask(task) ? { task: flat(task) } : {}) })).filter(({ urls }) => urls.length),
  media: listOf(journal?.media).filter((item) => item && typeof item.id === 'string' && typeof item.url === 'string' && ['video', 'image', 'audio'].includes(item.type)
    && /^(?!javascript:|data:(?!image\/|video\/|audio\/))./i.test(item.url.trim())).map(flat),
});

/** The same names as `taskJournalKeys` in runwayTaskJournal.ts. */
const taskKey = ({ taskId }) => `task ${taskId}`;
const takeKey = ({ shot, urls }) => `take ${shot} ${urls.join(' ')}`;
const mediaKey = ({ id }) => `media ${id}`;

/** Both lists, each entry once. `gone`: what is left out of `extra`; `goneFromBase`: of `base`. */
const joinTaskJournals = (base, extra, gone = new Set(), goneFromBase = new Set()) => {
  const seen = new Set();
  const lists = { shots: new Map(), video: [], delivered: [], media: [] };
  for (const [journal, without] of [[cleaned(base), goneFromBase], [cleaned(extra), gone]]) {
    const fresh = (list, keyOf) => list.filter((entry) => { const key = keyOf(entry); return !without.has(key) && !seen.has(key) && seen.add(key); });
    for (const { shot, tasks } of journal.shots) {
      const kept = fresh(tasks, taskKey);
      if (!kept.length) continue;
      if (!lists.shots.has(shot)) lists.shots.set(shot, []);
      for (const task of kept) lists.shots.get(shot).push(task);
    }
    lists.video = lists.video.concat(fresh(journal.video, taskKey));
    lists.delivered = lists.delivered.concat(fresh(journal.delivered, takeKey));
    lists.media = lists.media.concat(fresh(journal.media, mediaKey));
  }
  const { video, delivered, media } = lists;
  return { version: 1, shots: [...lists.shots].map(([shot, tasks]) => ({ shot, tasks })), video, ...(delivered.length ? { delivered } : {}), ...(media.length ? { media } : {}) };
};

const keysOf = (journal) => {
  const { shots, video, delivered, media } = cleaned(journal);
  return new Set([...shots.flatMap(({ tasks }) => tasks.map(taskKey)), ...video.map(taskKey), ...delivered.map(takeKey), ...media.map(mediaKey)]);
};

/**
 * What a window writes over the file. `known`: what the file had when that window last read or wrote it, so what is missing
 * there now was taken off by another window and does not come back; only a task, as a result that was not saved may be nowhere
 * else, and one that is already in the project is not put there twice. `taken`: what this window took off.
 */
const writeOver = (mine, written, { known = [], taken = [] } = {}) => {
  // Without a file, or with one that cannot be read, nobody took anything off.
  const there = written && typeof written === 'object' ? keysOf(written) : null;
  return joinTaskJournals(mine, written, new Set(listOf(taken)), new Set(there ? listOf(known).filter((key) => /^task /.test(key) && !there.has(key)) : []));
};

module.exports = { joinTaskJournals, writeOver };
