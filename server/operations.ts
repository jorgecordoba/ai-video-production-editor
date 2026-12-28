/** The operations the page can ask for (docs/openapi/studio-backend.yaml), and the service of each one (electron/studio-services.js). */
import { HTTP_OPERATIONS } from '../src/backend/httpOperations.ts';

const LATER = 'Local agents do not work in the browser version yet.';

/** Those whose service has another name. */
const NAMED: Record<string, string> = {
  'project.probeFolder': 'project:probe',
  'project.initFolder': 'project:init',
  'project.saveProject': 'project:save',
  'project.loadProject': 'project:load',
  'project.statProject': 'project:stat',
  'project.statProjectPath': 'project:statPath',
  'project.fingerprintFile': 'project:fingerprint',
  'localModels.remove': 'localModels:delete',
  'studioTools.reply': 'studioTools:result',
};
export const channelOf = new Map(HTTP_OPERATIONS.filter((id) => !/^(folders|consent|providers)\./.test(id)).map((id) => [id, NAMED[id] ?? id.replace('.', ':')]));

/** #120 brings the agents: until then none is offered, started or connected. */
export const answeredHere = new Map<string, () => unknown>([
  ['localAgents.list', () => []],
  ['localAgents.listWriters', () => []],
  ...['localAgents.prompt', 'localAgents.writeText', 'localAgents.openLogin', 'studioConnect.connect', 'studioConnect.disconnect', 'studioConnect.regenerateToken']
    .map((id): [string, () => unknown] => [id, () => { throw new Error(LATER); }]),
]);

/** What a service tells a page, and the event it is there. */
export const eventOf: Record<string, string> = {
  'export:progress': 'project.onExportProgress',
  'localAi:streamEvent': 'localAi.onStreamEvent',
  'localModels:progress': 'localModels.onProgress',
  'localAgents:event': 'localAgents.onEvent',
  'localAgents:writeActivity': 'localAgents.onWriteActivity',
  'studioTools:call': 'studioTools.onCall',
  'studioConnect:activity': 'studioConnect.onActivity',
};

/** The arguments that name a folder or a file of this computer: only inside the approved ones. */
export const placesOf = (id: string, payload: any): unknown[] => {
  if (!payload || typeof payload !== 'object') return [];
  const named = [payload.folderPath, payload.filePath, ...(id.startsWith('localModels.') ? [payload.root, payload.path] : [])];
  return named.filter((value) => value !== undefined && value !== null && value !== '');
};
