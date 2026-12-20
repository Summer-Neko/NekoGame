const { ipcMain } = require('electron');
const { launch } = require('../gameTracker');

ipcMain.handle('launch-game', (_event, gameId) => launch(gameId));
