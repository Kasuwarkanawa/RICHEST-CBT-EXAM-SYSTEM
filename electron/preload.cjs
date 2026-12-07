const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('richestDesktop', Object.freeze({
  platform: process.platform,
  desktopClient: true,
  getApiUrl: () => ipcRenderer.invoke('richest:get-api-url')
}));
