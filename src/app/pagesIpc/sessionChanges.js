const { BrowserWindow } = require('electron');
const { db } = require('../database');

const updateTotal = `UPDATE games SET total_time = COALESCE((
    SELECT SUM(duration) FROM game_sessions
    WHERE game_id = games.id AND duration > 0 AND end_time >= start_time
), 0)`;

async function changeSessions(work) {
    const run = (sql, params = []) => db.prepare(sql).run(params).changes;
    const get = (sql, params = []) => db.prepare(sql).get(params);
    return db.transaction(() => work({ run, get })).immediate();
}

function notifySessionsChanged() {
    for (const window of BrowserWindow.getAllWindows()) {
        if (!window.webContents.isDestroyed()) window.webContents.send('game-data-updated');
    }
}

module.exports = { changeSessions, notifySessionsChanged, updateTotal };
