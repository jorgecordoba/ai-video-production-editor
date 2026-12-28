/** The operations the page can ask for (docs/openapi/studio-backend.yaml), and the service of each one (server/services/studio-services.js). */
import { HTTP_OPERATIONS } from '../src/backend/httpOperations.ts';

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
export const channelOf = new Map(HTTP_OPERATIONS.filter((id) => !/^(folders|consent|providers|desktop)\./.test(id)).map((id) => [id, NAMED[id] ?? id.replace('.', ':')]));

/** Those of the programs of agents on this computer: refused where there are none (`--no-agents`, Docker). */
export const isForAgents = (id: string) => /^(localAgents|studioConnect)\./.test(id);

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
  const named = [payload.folderPath, payload.filePath, ...(id === 'localAgents.prompt' ? [payload.cwd] : []), ...(id.startsWith('localModels.') ? [payload.root, payload.path] : [])];
  return named.filter((value) => value !== undefined && value !== null && value !== '');
};
