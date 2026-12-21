const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { promisify } = require('node:util');
const { Database } = require('../src/app/sql');
const { insertLogs } = require('../src/utils/analysisGacha/miHoMo/insertLogs');

test('legacy callbacks preserve row metadata, parameter binding, and errors', async t => {
    const db = new Database(':memory:');
    t.after(() => db.close());
    db.exec('CREATE TABLE test (flag INTEGER UNIQUE, optional TEXT)');
    const info = await new Promise((resolve, reject) => {
        db.run('INSERT INTO test VALUES (?, ?)', [true, undefined], function (error) {
            if (error) reject(error);
            else resolve(this);
        });
    });
    assert.deepEqual(info, { lastID: 1, changes: 1 });
    assert.deepEqual(await promisify(db.get.bind(db))('SELECT * FROM test'), { flag: 1, optional: null });
    await assert.rejects(promisify(db.run.bind(db))('INSERT INTO test VALUES (1, NULL)'), /UNIQUE/);
    assert.throws(() => db.batch('INSERT INTO test VALUES (?, ?)', [[false, 'new'], [true, 'duplicate']]), /UNIQUE/);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM test').n, 1);
});

test('both schemas can reopen without losing games or duplicating imported pulls', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'neko-sql-'));
    const prior = process.env.NEKO_GAME_FOLDER_PATH;
    process.env.NEKO_GAME_FOLDER_PATH = dir;
    const { db, db2, initializeDatabase, deleteGame } = require('../src/app/database');
    t.after(() => {
        db.close();
        db2.close();
        if (prior === undefined) delete process.env.NEKO_GAME_FOLDER_PATH;
        else process.env.NEKO_GAME_FOLDER_PATH = prior;
        fs.rmSync(dir, { recursive: true, force: true });
    });
    initializeDatabase();
    db.run("INSERT INTO games (name, path) VALUES ('Test', 'Test.exe')");
    assert.equal(db.get('SELECT background_mute FROM games').background_mute, 0);
    db.run('UPDATE games SET background_mute = 1 WHERE id = 1');
    db.run('INSERT INTO game_sessions (game_id) VALUES (1)');
    const logs = [{ id: '99999999999999999999', uid: '100', gacha_type: '301', name: 'Test', time: '2026-01-01 00:00:00' }];
    assert.equal(insertLogs(db2, 'genshin_gacha', logs), 1);
    initializeDatabase();
    assert.equal(insertLogs(db2, 'genshin_gacha', logs), 0);
    assert.equal(db2.get('SELECT id FROM genshin_gacha').id, logs[0].id);
    assert.equal(db.get('SELECT name FROM games').name, 'Test');
    assert.equal(db.get('SELECT background_mute FROM games').background_mute, 1);
    await promisify(deleteGame)(1);
    assert.deepEqual(db.all('SELECT * FROM game_sessions'), []);
    assert.deepEqual(db.pragma('foreign_key_check'), []);
});
