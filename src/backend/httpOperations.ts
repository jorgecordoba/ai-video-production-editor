/** The operations and events of the contract that the local server offers, for both of its ends: httpAdapter.ts and server/. */
const GROUPS = {
  project: ['selectFolder', 'selectFile', 'probeFolder', 'initFolder', 'saveFiles', 'saveProject', 'loadProject', 'statProject', 'statProjectPath', 'readProjectFile', 'writeProjectFile', 'deleteProjectFile', 'writeTasks', 'addTasks',
    'fingerprintFile', 'clearPull', 'stagePull', 'applyPull', 'adoptProject', 'readFile', 'mediaFacts', 'mockMedia', 'prepareVideoForEditing', 'openFolder', 'outputFolders', 'exportFilm', 'cancelExport', 'exportStoryboardPdf'],
  handoff: ['write'],
  paidJobs: ['begin', 'accepted', 'settle', 'taskEnded', 'open', 'checked'],
  providerMode: ['get', 'choose'],
  prices: ['fetchPages'],
  voice: ['sampleCacheDir'],
  comfyui: ['start', 'stop', 'status', 'getLogs', 'clearLogs'],
  localAgents: ['list', 'prompt', 'cancel', 'stop', 'answerPermission', 'openLogin', 'listWriters', 'writeText', 'cancelWrite'],
  localAi: ['request', 'stream', 'cancelStream'],
  localModels: ['download', 'cancel', 'check', 'remove', 'pickFolder', 'openFolder'],
  studioTools: ['register', 'workHere', 'reply', 'allowFiles'],
  studioConnect: ['status', 'connect', 'disconnect', 'regenerateToken', 'activity'],
  folders: ['browse', 'create'],
  consent: ['answer'],
  providers: ['status', 'setKey', 'deleteKey'],
  desktop: ['look', 'take'],
};
export const HTTP_OPERATIONS = Object.entries(GROUPS).flatMap(([group, names]) => names.map((name) => `${group}.${name}`));

export const HTTP_EVENTS = [
  'consent.onQuestion', 'providers.onKeys', 'project.onExportProgress', 'localAi.onStreamEvent', 'localModels.onProgress', 'localAgents.onEvent', 'localAgents.onWriteActivity', 'studioTools.onCall', 'studioConnect.onActivity',
];
