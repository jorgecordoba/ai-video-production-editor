const { contextBridge, ipcRenderer } = require('electron');

const { isAppPage, appPagesFromArgv } = require('./app-pages');
const { modeFromArgv } = require('./mock/provider-mode');

// This file also runs on any other page the window goes to; those get nothing (app-pages.js).
if (isAppPage(window.location.href, appPagesFromArgv(process.argv))) contextBridge.exposeInMainWorld('electron', {
  providerMode: {
    ...modeFromArgv(process.argv),
    get: () => ipcRenderer.invoke('providerMode:get'),
    choose: (mode) => ipcRenderer.invoke('providerMode:choose', mode),
  },
  project: {
    selectFolder: (options) => ipcRenderer.invoke('project:selectFolder', options),
    selectFile: () => ipcRenderer.invoke('project:selectFile'),
    probeFolder: (payload) => ipcRenderer.invoke('project:probe', payload),
    initFolder: (payload) => ipcRenderer.invoke('project:init', payload),
    saveProject: (payload) => ipcRenderer.invoke('project:save', payload),
    loadProject: (payload) => ipcRenderer.invoke('project:load', payload),
    mockMedia: (payload) => ipcRenderer.invoke('project:mockMedia', payload),
    mediaFacts: (payload) => ipcRenderer.invoke('project:mediaFacts', payload),
    statProject: (payload) => ipcRenderer.invoke('project:stat', payload),
    readProjectFile: (payload) => ipcRenderer.invoke('project:readProjectFile', payload),
    fingerprintFile: (payload) => ipcRenderer.invoke('project:fingerprint', payload),
    clearPull: (payload) => ipcRenderer.invoke('project:clearPull', payload),
    stagePull: (payload) => ipcRenderer.invoke('project:stagePull', payload),
    applyPull: (payload) => ipcRenderer.invoke('project:applyPull', payload),
    writeTasks: (payload) => ipcRenderer.invoke('project:writeTasks', payload),
    addTasks: (payload) => ipcRenderer.invoke('project:addTasks', payload),
    adoptProject: (payload) => ipcRenderer.invoke('project:adoptProject', payload),
    writeProjectFile: (payload) => ipcRenderer.invoke('project:writeProjectFile', payload),
    deleteProjectFile: (payload) => ipcRenderer.invoke('project:deleteProjectFile', payload),
    statProjectPath: (payload) => ipcRenderer.invoke('project:statPath', payload),
    readFile: (payload) => ipcRenderer.invoke('project:readFile', payload),
    prepareVideoForEditing: (payload) => ipcRenderer.invoke('project:prepareVideoForEditing', payload),
    openFolder: (payload) => ipcRenderer.invoke('project:openFolder', payload),
    outputFolders: (payload) => ipcRenderer.invoke('project:outputFolders', payload),
    exportFilm: (payload) => ipcRenderer.invoke('project:exportFilm', payload),
    cancelExport: (payload) => ipcRenderer.invoke('project:cancelExport', payload),
    exportStoryboardPdf: (payload) => ipcRenderer.invoke('project:exportStoryboardPdf', payload),
    onExportProgress: (callback) => {
      const handler = (_event, value) => callback(value);
      ipcRenderer.on('export:progress', handler);
      return () => ipcRenderer.removeListener('export:progress', handler);
    },
  },
  handoff: {
    write: (payload) => ipcRenderer.invoke('handoff:write', payload),
  },
  paidJobs: {
    begin: (payload) => ipcRenderer.invoke('paidJobs:begin', payload),
    accepted: (payload) => ipcRenderer.invoke('paidJobs:accepted', payload),
    settle: (payload) => ipcRenderer.invoke('paidJobs:settle', payload),
    taskEnded: (payload) => ipcRenderer.invoke('paidJobs:taskEnded', payload),
    open: (payload) => ipcRenderer.invoke('paidJobs:open', payload),
    checked: (payload) => ipcRenderer.invoke('paidJobs:checked', payload),
  },
  voice: {
    sampleCacheDir: () => ipcRenderer.invoke('voice:sampleCacheDir'),
  },
  prices: {
    fetchPages: () => ipcRenderer.invoke('prices:fetchPages'),
  },
  comfyui: {
    start: (options) => ipcRenderer.invoke('comfyui:start', options),
    stop: () => ipcRenderer.invoke('comfyui:stop'),
    status: () => ipcRenderer.invoke('comfyui:status'),
    getLogs: () => ipcRenderer.invoke('comfyui:getLogs'),
    clearLogs: () => ipcRenderer.invoke('comfyui:clearLogs'),
  },
  localAgents: {
    list: () => ipcRenderer.invoke('localAgents:list'),
    prompt: (payload) => ipcRenderer.invoke('localAgents:prompt', payload),
    cancel: (payload) => ipcRenderer.invoke('localAgents:cancel', payload),
    stop: (payload) => ipcRenderer.invoke('localAgents:stop', payload),
    answerPermission: (payload) => ipcRenderer.invoke('localAgents:answerPermission', payload),
    openLogin: (payload) => ipcRenderer.invoke('localAgents:openLogin', payload),
    listWriters: () => ipcRenderer.invoke('localAgents:listWriters'),
    writeText: (payload) => ipcRenderer.invoke('localAgents:writeText', payload),
    cancelWrite: (payload) => ipcRenderer.invoke('localAgents:cancelWrite', payload),
    onWriteActivity: (callback) => {
      const handler = (_event, value) => callback(value);
      ipcRenderer.on('localAgents:writeActivity', handler);
      return () => ipcRenderer.removeListener('localAgents:writeActivity', handler);
    },
    onEvent: (callback) => {
      const handler = (_event, value) => callback(value);
      ipcRenderer.on('localAgents:event', handler);
      return () => ipcRenderer.removeListener('localAgents:event', handler);
    },
  },
  localAi: {
    request: (payload) => ipcRenderer.invoke('localAi:request', payload),
    stream: (payload) => ipcRenderer.invoke('localAi:stream', payload),
    cancelStream: (payload) => ipcRenderer.invoke('localAi:cancelStream', payload),
    onStreamEvent: (callback) => {
      const handler = (_event, value) => callback(value);
      ipcRenderer.on('localAi:streamEvent', handler);
      return () => ipcRenderer.removeListener('localAi:streamEvent', handler);
    },
  },
  localModels: {
    download: (payload) => ipcRenderer.invoke('localModels:download', payload),
    cancel: (payload) => ipcRenderer.invoke('localModels:cancel', payload),
    check: (payload) => ipcRenderer.invoke('localModels:check', payload),
    remove: (payload) => ipcRenderer.invoke('localModels:delete', payload),
    pickFolder: (payload) => ipcRenderer.invoke('localModels:pickFolder', payload),
    openFolder: (payload) => ipcRenderer.invoke('localModels:openFolder', payload),
    onProgress: (callback) => {
      const handler = (_event, value) => callback(value);
      ipcRenderer.on('localModels:progress', handler);
      return () => ipcRenderer.removeListener('localModels:progress', handler);
    },
  },
  studioTools: {
    register: (tools) => ipcRenderer.invoke('studioTools:register', tools),
    workHere: () => ipcRenderer.invoke('studioTools:workHere'),
    onCall: (callback) => {
      const handler = (_event, value) => callback(value);
      ipcRenderer.on('studioTools:call', handler);
      return () => ipcRenderer.removeListener('studioTools:call', handler);
    },
    reply: (payload) => ipcRenderer.send('studioTools:result', payload),
    allowFiles: (args) => ipcRenderer.invoke('studioTools:allowFiles', args),
  },
  studioConnect: {
    status: () => ipcRenderer.invoke('studioConnect:status'),
    connect: (payload) => ipcRenderer.invoke('studioConnect:connect', payload),
    disconnect: (payload) => ipcRenderer.invoke('studioConnect:disconnect', payload),
    regenerateToken: () => ipcRenderer.invoke('studioConnect:regenerateToken'),
    activity: () => ipcRenderer.invoke('studioConnect:activity'),
    onActivity: (callback) => {
      const handler = (_event, value) => callback(value);
      ipcRenderer.on('studioConnect:activity', handler);
      return () => ipcRenderer.removeListener('studioConnect:activity', handler);
    },
  },
  window: {
    // Windows: after a native alert/confirm/prompt, text fields stop taking focus and keys until
    // the window is blurred and focused again (Electron bug). The renderer calls this after each one.
    refocus: () => ipcRenderer.send('window:refocus'),
  },
});
