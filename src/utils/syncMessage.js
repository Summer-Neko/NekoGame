const { BrowserWindow } = require('electron');

global.Notify = (success, message) => {
    const window = global.mainWindow || BrowserWindow.getFocusedWindow();
    if (window && !window.isDestroyed()) {
        window.webContents.send('app-notification', { success, message: String(message) });
    }
};
