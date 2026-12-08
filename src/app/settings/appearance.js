const { BrowserWindow, ipcMain } = require('electron');
const { getSetting, setSetting } = require('../database');

const key = 'appearance';

function normalizeAppearance(value) {
    const color = typeof value?.color === 'string' && /^#[0-9a-f]{6}$/i.test(value.color) ? value.color.toLowerCase() : '#d5bee7';
    const parsed = Number(value?.opacity);
    const opacity = Number.isFinite(parsed) && parsed >= 40 && parsed <= 100 ? Math.round(parsed) : 88;
    return { color, opacity };
}

ipcMain.handle('get-appearance', () => new Promise((resolve, reject) => {
    getSetting(key, (error, value) => {
        if (error) return reject(error);
        try {
            resolve(normalizeAppearance(JSON.parse(value)));
        } catch {
            resolve(normalizeAppearance());
        }
    });
}));

ipcMain.handle('set-appearance', (_event, value) => new Promise((resolve, reject) => {
    const appearance = normalizeAppearance(value);
    setSetting(key, JSON.stringify(appearance), error => {
        if (error) return reject(error);
        BrowserWindow.getAllWindows().forEach(window => {
            if (!window.isDestroyed()) window.webContents.send('appearance-updated', appearance);
        });
        resolve(appearance);
    });
}));
