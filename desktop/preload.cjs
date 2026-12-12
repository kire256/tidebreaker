const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('tidebreakerDesktop', {
  isDesktop: true,
  getMode: () => ipcRenderer.invoke('display:get'),
  setMode: (m) => ipcRenderer.invoke('display:set', m),
  onModeChanged: (cb) => ipcRenderer.on('display:changed', (_e, m) => cb(m)),
});
