const { contextBridge } = require('electron');
contextBridge.exposeInMainWorld('richestDesktop', Object.freeze({ platform: process.platform, desktopClient: true }));
