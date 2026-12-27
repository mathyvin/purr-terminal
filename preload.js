'use strict';
/* Narrow bridge between the interface and the main process. There are no functions beyond these. */
const { contextBridge, ipcRenderer, webUtils } = require('electron');
const call = k => (...a) => ipcRenderer.invoke(k, ...a);
const listen = k => fn => { const h = (_e, ...a) => fn(...a); ipcRenderer.on(k, h); return () => ipcRenderer.removeListener(k, h); };
contextBridge.exposeInMainWorld('bridge', Object.freeze({
  filePath: f => { try { return webUtils.getPathForFile(f); } catch { return ''; } }, /* where a dropped file lies; empty if it is not on the disk */
  start: call('start'), setLanguage: call('setLanguage'), resumeOffer: call('resumeOffer'), closedList: call('closedList'), write: call('write'), resize: call('resize'), end: call('end'), isRunning: call('isRunning'),
  branch: call('branch'), paneState: call('paneState'), limits: call('limits'), changes: call('changes'), reportFolder: call('reportFolder'), changeList: call('changeList'), patch: call('patch'), onChanges: listen('changes'), chooseFolder: call('chooseFolder'), folderExists: call('folderExists'),
  ack: call('ack'), loadState: call('loadState'), saveState: call('saveState'), copy: call('copy'), clipboard: call('clipboard'), terminalCopy: call('terminalCopy'), viewFind: call('viewFind'), viewOpen: call('viewOpen'), viewStamp: call('viewStamp'), viewOutside: call('viewOutside'),
  openCodeScript: call('openCodeScript'), openCodeChoose: call('openCodeChoose'), openCodeReset: call('openCodeReset'), controlConfigure: call('controlConfigure'), agentAnswer: call('agentAnswer'), onAgent: listen('agent'),
  titleBarHeight: call('titleBarHeight'), openLink: call('link'), platform: call('platform'), menuActive: call('menuActive'),
  onData: listen('data'), onEnd: listen('ended'), onState: listen('state'), onProgram: listen('program'), onGuard: listen('guard'), onValues: listen('values'), onLimits: listen('limits'), onCloseRequest: listen('close-request'), closeAlive: call('closeAlive'), closeAnswer: call('closeAnswer'),
  setupStatus: call('setupStatus'), setupGuide: call('setupGuide'), tipsConfigure: call('tipsConfigure'), tipsAvailable: call('tipsAvailable'), tipsState: call('tipsState'), tipsAction: call('tipsAction'), onTips: listen('tips'),
  appIcon: call('appIcon'), title: call('title'), cleanLabel: call('cleanLabel'), onTopic: listen('topic'), pickIcon: call('pickIcon'), codexLimits: call('codexLimits'), suggestProjects: call('suggestProjects'),
  rulesState: call('rulesState'), rulesConfigure: call('rulesConfigure'), rulesOpen: call('rulesOpen'), rulesPreview: call('rulesPreview'), rulesApply: call('rulesApply'), rulesUndo: call('rulesUndo'), rulesMute: call('rulesMute'), onRules: listen('rules'),
  diagnosisState: call('diagnosisState'), diagnosisChoices: call('diagnosisChoices'), diagnosisStart: call('diagnosisStart'), diagnosisCancel: call('diagnosisCancel'), picturesDraw: call('picturesDraw'), picturesCancel: call('picturesCancel'), onDiagnosis: listen('diagnosis')
}));
