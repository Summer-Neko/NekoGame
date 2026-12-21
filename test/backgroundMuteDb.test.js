const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { Database } = require('../src/app/sql');

test('existing game databases gain the background mute setting without losing games', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'neko-mute-db-'));
    const legacy = new Database(path.join(dir, 'neko_game.db'));
    legacy.exec(`
        CREATE TABLE games (
            id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, icon BLOB,
            poster_vertical BLOB, poster_horizontal BLOB, path TEXT UNIQUE NOT NULL,
            total_time INTEGER DEFAULT 0
        );
        INSERT INTO games (name, path, total_time) VALUES ('Legacy', 'C:/Games/Legacy.exe', 123);
    `);
    legacy.close();
    const prior = process.env.NEKO_GAME_FOLDER_PATH;
    process.env.NEKO_GAME_FOLDER_PATH = dir;
    const database = require('../src/app/database');
    t.after(() => {
        database.db.close();
        database.db2.close();
        if (prior === undefined) delete process.env.NEKO_GAME_FOLDER_PATH;
        else process.env.NEKO_GAME_FOLDER_PATH = prior;
        fs.rmSync(dir, { recursive: true, force: true });
    });
    database.initializeDatabase();
    assert.equal(database.db.get('SELECT name, total_time, background_mute FROM games').background_mute, 0);
    assert.equal(database.db.get('SELECT name, total_time, background_mute FROM games').name, 'Legacy');
    database.db.run('UPDATE games SET background_mute = 1 WHERE id = 1');
    const details = await promisify(database.getGameDetails)(1);
    assert.equal(details.name, 'Legacy');
    assert.equal(details.background_mute, 1);
    assert.equal(details.artwork_crops, null);
    assert.equal(details.total_time, 123);
    const crops = JSON.stringify({ icon: { x: 0.1, y: 0.2, w: 0.5, h: 0.5 } });
    database.db.run('UPDATE games SET artwork_crops = ? WHERE id = 1', [crops]);
    assert.equal((await promisify(database.getGameDetails)(1)).artwork_crops, crops);
});
