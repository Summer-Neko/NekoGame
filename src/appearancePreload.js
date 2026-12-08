const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    invoke: channel => channel === 'get-appearance' ? ipcRenderer.invoke(channel) : Promise.reject(new Error('Invalid request')),
    onAppearanceUpdated: callback => { ipcRenderer.on('appearance-updated', (_event, appearance) => callback(appearance)); }
});
