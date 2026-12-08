const Database = require('better-sqlite3');
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const filepath = path.join(process.env.NEKO_GAME_FOLDER_PATH, 'neko_game.db');
if (fs.existsSync(filepath)) {
    let db;
    try {
        db = new Database(filepath, { readonly: true });
        const hasSettings = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'settings'").get();
        const setting = hasSettings && db.prepare("SELECT value FROM settings WHERE key = 'hardwareAcceleration'").get();
        if (setting?.value === 'false') app.disableHardwareAcceleration();
    } catch (error) {
        console.error('读取硬件加速设置失败:', error.message);
    } finally {
        db?.close();
    }
}
