const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('x3dDesktop', {
  info: () => ipcRenderer.invoke('desktop-info'),
  ready: async () => { const f = await ipcRenderer.invoke('renderer-ready'); return f ? { name: f.name, bytes: new Uint8Array(f.bytes) } : null; },
  onOpenFile: (cb) => {
    const h = (_e, f) => cb(f.name, new Uint8Array(f.bytes));
    ipcRenderer.on('open-file', h);
    return () => ipcRenderer.removeListener('open-file', h);
  },
});
