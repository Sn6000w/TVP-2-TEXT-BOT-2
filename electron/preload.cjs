'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Zachowana zgodność z oryginalnym interfejsem React (Pasek Życzeń)
contextBridge.exposeInMainWorld('pasekDesktop', {
  isDesktop: true,
  getScreenSources: () => ipcRenderer.invoke('pasek:get-screen-sources'),
  selectScreenSource: (sourceId) => ipcRenderer.invoke('pasek:select-screen-source', sourceId),
});

// Rozszerzenia PRO przeniesione z TVP-2-TEXT-BOT (pełna walidacja po stronie procesu głównego)
contextBridge.exposeInMainWorld('tvp2Pro', {
  isDesktop: true,
  getAppInfo: () => ipcRenderer.invoke('pro:get-app-info'),
  saveVideoMp4: (filename, binaryData, isNativeMp4) =>
    ipcRenderer.invoke('pro:save-video-mp4', { filename, binaryData, isNativeMp4 }),
  saveImagePng: (filename, base64Data) =>
    ipcRenderer.invoke('pro:save-image-png', { filename, base64Data }),
  openOutputFolder: () => ipcRenderer.invoke('pro:open-output-folder'),
  openUpdateFolder: () => ipcRenderer.invoke('pro:open-update-folder'),
  checkLocalUpdates: () => ipcRenderer.invoke('pro:check-local-updates'),
  saveSecureKey: (keyText) => ipcRenderer.invoke('pro:save-secure-key', keyText),
  loadSecureKey: () => ipcRenderer.invoke('pro:load-secure-key'),
  getGithubRepo: () => ipcRenderer.invoke('pro:get-github-repo'),
  setGithubRepo: (repoSlug) => ipcRenderer.invoke('pro:set-github-repo', repoSlug),
  checkGithubUpdate: (repoOverride) => ipcRenderer.invoke('pro:check-github-update', repoOverride),
  installGithubUpdate: (repoOverride) => ipcRenderer.invoke('pro:install-github-update', repoOverride),
  openExternalHttps: (urlStr) => ipcRenderer.invoke('pro:open-external-https', urlStr),
});
