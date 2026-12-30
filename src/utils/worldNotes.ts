import { isRecord } from './savedLists.ts';

/** What an agent or an Assistant that still knows World is told. The server says it too (studio-mcp-server.js). */
export const WORLD_IS_GONE = 'World was replaced by Setting, in Script: write it with project_update_story (settingWhenWhere, settingAlways). What the project had in World is kept, and project_get_story gives it.';

/**
 * What a project has from the World page, which is gone (#245): kept in the file, and read in Script.
 * Everything that has a text is shown, also what this version does not know.
 */
export type WorldNote = { name?: string; lines: Array<[label: string, text: string]> };
export type WorldNotes = { title: string; notes: WorldNote[] };

const LABELS: Record<string, string> = {
  universeName: 'Name', coreConflict: 'Core conflict', magicSystem: 'Magic or supernatural', technologyLevel: 'Technology', mapLegend: 'Map legend',
  factionsSummary: 'How they relate', lookNotes: 'Art direction', containerType: 'Kind', leader: 'Leader', archetype: 'Kind', purpose: 'Purpose in the story',
};
const labelOf = (key: string) => (Object.hasOwn(LABELS, key) ? LABELS[key] : key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (letter) => letter.toUpperCase()).slice(0, 60));
const textOf = (value: unknown) => (typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '');
const recordsOf = (value: unknown) => (Array.isArray(value) ? value.filter(isRecord) : []) as Array<Record<string, unknown>>;

const LISTS = ['mapRegions', 'factions', 'environments', 'glossary', 'lookStyleIds'];
const IN_FACTIONS = ['factionsSummary'];
const IN_MAP = ['mapLegend'];
const IN_LOOK = ['lookNotes'];
/** Said in another way, or only for drawing: they are in the JSON. */
const NOT_SHOWN = new Set(['id', 'name', 'color', 'x', 'y', 'baseRegionId', 'linkedRegionId', 'factionIds', 'templateId']);

export const worldNotes = (world: unknown, styleLabel: (id: string) => string = (id) => id): WorldNotes[] => {
  if (!isRecord(world)) return [];
  const source = world as Record<string, unknown>;
  const linesOf = (record: Record<string, unknown>, keys = Object.keys(record)) => keys
    .filter((key) => !NOT_SHOWN.has(key)).map((key): [string, string] => [labelOf(key), textOf(record[key])]).filter(([, text]) => text);
  const own = (keys: string[]): WorldNote[] => { const lines = linesOf(source, keys); return lines.length ? [{ lines }] : []; };
  const [regions, factions, places] = [recordsOf(source.mapRegions), recordsOf(source.factions), recordsOf(source.environments)];
  const namesOf = (list: typeof regions) => new Map(list.map((entry) => [entry.id, textOf(entry.name).slice(0, 200)])) // many may point to one;
  const [regionNames, factionNames] = [namesOf(regions), namesOf(factions)];
  const nameIn = (names: Map<unknown, string>, id: unknown) => (id && names.get(id)) || '';
  const linked = (label: string, name: string): Array<[string, string]> => (name ? [[label, name]] : []);
  const listed = (list: typeof regions, links: (entry: Record<string, unknown>) => Array<[string, string]>) => list
    .map((entry) => ({ name: textOf(entry.name) || 'Untitled', lines: [...linesOf(entry), ...links(entry)] }));
  const styles = (Array.isArray(source.lookStyleIds) ? source.lookStyleIds : []).map(textOf).filter(Boolean).map(styleLabel);
  return [
    { title: 'Universe', notes: own(Object.keys(source).filter((key) => ![...LISTS, ...IN_FACTIONS, ...IN_MAP, ...IN_LOOK].includes(key))) },
    { title: 'Map', notes: [...own(IN_MAP), ...listed(regions, (entry) => linked('Factions here', [...new Set(Array.isArray(entry.factionIds) ? entry.factionIds : [])].map((id) => nameIn(factionNames, id)).filter(Boolean).join(', ')))] },
    { title: 'Factions', notes: [...own(IN_FACTIONS), ...listed(factions, (entry) => linked('Based in', nameIn(regionNames, entry.baseRegionId)))] },
    { title: 'Places', notes: listed(places, (entry) => linked('Region', nameIn(regionNames, entry.linkedRegionId))) },
    { title: 'Lore', notes: recordsOf(source.glossary).map((entry) => ({ name: textOf(entry.term) || 'Untitled', lines: linesOf(entry, Object.keys(entry).filter((key) => key !== 'term')) })) },
    { title: 'Look', notes: [...own(IN_LOOK), ...(styles.length ? [{ lines: [['Styles', styles.join(', ')] as [string, string]] }] : [])] },
  ].filter(({ notes }) => notes.length > 0);
};

/** "Copy all". */
export const worldNotesText = (sections: WorldNotes[]) => sections.map(({ title, notes }) => `${title.toUpperCase()}\n${notes
  .map(({ name, lines }) => [name, ...lines.map(([label, text]) => `${label}: ${text}`)].filter(Boolean).join('\n')).join('\n\n')}`).join('\n\n\n');

/** What of it could be Setting, for the user to read and shorten. */
export const settingFromWorld = (world: unknown) => {
  const source = (isRecord(world) ? world : {}) as Record<string, unknown>;
  return { whenWhere: textOf(source.era), always: [source.technologyLevel, source.rules].map(textOf).filter(Boolean).join('\n') };
};

/** The places, as a description for Concept: what is seen in them. */
export const placesOfWorld = (world: unknown) => recordsOf(isRecord(world) ? (world as Record<string, unknown>).environments : [])
  .map((entry) => ({ name: textOf(entry.name), description: [entry.description, entry.biome, entry.mood].map(textOf).filter(Boolean).join('. ') })).filter(({ name }) => name);
