const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('tidebreakerDesktop', {
  isDesktop: true,
  edition: ipcRenderer.sendSync('edition:get'),
  unlockAchievement: (id) => ipcRenderer.invoke('steam:achievement', id),
  openStore: () => ipcRenderer.invoke('steam:store'),
  getMode: () => ipcRenderer.invoke('display:get'),
  setMode: (m) => ipcRenderer.invoke('display:set', m),
  onModeChanged: (cb) => ipcRenderer.on('display:changed', (_e, m) => cb(m)),
});
