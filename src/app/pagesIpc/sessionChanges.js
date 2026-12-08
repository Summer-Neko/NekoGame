const sqlite3 = require('sqlite3');
const { BrowserWindow } = require('electron');
const { db } = require('../database');

const updateTotal = `UPDATE games SET total_time = COALESCE((
    SELECT SUM(duration) FROM game_sessions
    WHERE game_id = games.id AND duration > 0 AND end_time >= start_time
), 0)`;

async function changeSessions(work) {
    // A separate connection keeps tracking queries out of this transaction.
    const connection = new sqlite3.Database(db.filename);
    connection.configure('busyTimeout', 5000);
    const run = (sql, params = []) => new Promise((resolve, reject) => {
        connection.run(sql, params, function (error) {
            if (error) reject(error);
            else resolve(this.changes);
        });
    });
    const get = (sql, params = []) => new Promise((resolve, reject) => {
        connection.get(sql, params, (error, row) => error ? reject(error) : resolve(row));
    });

    try {
        await run('BEGIN IMMEDIATE');
        try {
            const value = await work({ run, get });
            await run('COMMIT');
            return value;
        } catch (error) {
            await run('ROLLBACK');
            throw error;
        }
    } finally {
        connection.close();
    }
}

function notifySessionsChanged() {
    for (const window of BrowserWindow.getAllWindows()) {
        if (!window.webContents.isDestroyed()) window.webContents.send('game-data-updated');
    }
}

module.exports = { changeSessions, notifySessionsChanged, updateTotal };
