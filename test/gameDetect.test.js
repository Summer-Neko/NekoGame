const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {
    normalizeName, matchCatalogByName, matchCatalogForDirectory,
    parseLibraryFolders, parseAppManifest, extractExecutablePath,
    findExecutable, findGenericExecutable, normalizePathKey, classifyDetectedGames
} = require('../src/app/gameDetect');

test('path changes include renamed games, ignore case, and never guess between duplicate executables', () => {
    const existing = [
        {id: 1, name: '原始人', path: 'C:/old/YuanShen.exe'},
        {id: 2, name: '绝区零', path: 'C:/old/ZenlessZoneZero.exe'},
        {id: 3, name: 'Game A', path: 'C:/a/Client-Win64-Shipping.exe'},
        {id: 4, name: 'backup', path: 'E:/a/StarRail.exe'},
        {id: 5, name: 'main', path: 'F:/b/StarRail.exe'}
    ];
    const result = classifyDetectedGames([
        {name: 'zzz', path: 'c:/OLD/zenlesszonezero.EXE'},
        {name: '原神', path: 'D:/new/YuanShen.exe'},
        {name: 'Zenless Zone Zero', path: 'D:/new/ZenlessZoneZero.exe'},
        {name: 'Game B', path: 'D:/new/Client-Win64-Shipping.exe'},
        {name: '星铁', path: 'D:/new/StarRail.exe'},
        {name: 'Other', path: 'D:/new/Other.exe'}
    ], existing);
    assert.deepEqual(result.map(game => game.update?.id), [1, 2, undefined, undefined, undefined]);
    assert.deepEqual(result[0].update, existing[0]);
});

test('confirmed scan changes only path and rejects missing, unscanned or stale targets', async t => {
    const { Database } = require('../src/app/sql');
    const db = new Database(':memory:');
    t.after(() => db.close());
    db.exec(`CREATE TABLE games(id INTEGER PRIMARY KEY, name TEXT, path TEXT UNIQUE, icon TEXT, total_time INTEGER);
        INSERT INTO games VALUES(7,'原始人','C:/old/YuanShen.exe','mine.png',4321);
        CREATE TABLE game_sessions(game_id INTEGER, duration INTEGER);
        INSERT INTO game_sessions VALUES(7,4321);`);
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'neko-move-'));
    t.after(() => fs.rm(folder, { recursive: true, force: true }));
    const target = path.join(folder, 'YuanShen.exe');
    await fs.writeFile(target, '');
    const handlers = {};
    let reloads = 0;
    t.mock.method(require('../src/app/gameDetect'), 'detectInstalledGames', async () => [{ name: '原神', path: target }]);
    for (const [name, exports] of Object.entries({
        electron: {ipcMain: {handle: (channel, fn) => { handlers[channel] = fn; }}},
        '../src/app/database': {db},
        '../src/app/gameTracker': {initializeTrackedGames: () => reloads++}
    })) {
        const id = require.resolve(name);
        const prior = require.cache[id];
        require.cache[id] = {id, loaded: true, exports};
        t.after(() => { if (prior) require.cache[id] = prior; else delete require.cache[id]; });
    }
    require('../src/app/gameDetectIpc');
    const event = {sender: {}};
    const scan = () => handlers['detect-installed-games'](event);
    const apply = (file = target) => handlers['update-detected-game-path'](event, {id: 7, path: file});
    const before = db.get('SELECT * FROM games');
    assert.equal((await scan()).games[0].update.id, 7);
    assert.deepEqual(db.get('SELECT * FROM games'), before);
    await assert.rejects(apply('unscanned.exe'));
    await fs.unlink(target);
    await assert.rejects(apply());
    await fs.writeFile(target, '');
    db.run("UPDATE games SET path = 'D:/manual/YuanShen.exe'");
    await assert.rejects(apply());
    assert.equal(reloads, 0);
    await scan();
    await apply();
    assert.deepEqual(db.all('SELECT * FROM games'), [{...before, path: target}]);
    assert.equal(db.get('SELECT duration FROM game_sessions WHERE game_id=7').duration, 4321);
    assert.equal(reloads, 1);
    assert.equal((await scan()).existingCount, 1);
});

test('catalog matches popular gacha, online and single-player games', () => {
    assert.equal(matchCatalogByName('原神')?.id, 'genshin');
    assert.equal(matchCatalogByName('Genshin Impact Game')?.id, 'genshin');
    assert.equal(matchCatalogByName('崩坏：星穹铁道')?.id, 'starrail');
    assert.equal(matchCatalogByName('ZenlessZoneZero Game')?.id, 'zzz');
    assert.equal(matchCatalogByName('明日方舟')?.id, 'arknights');
    assert.equal(matchCatalogByName('Arknights')?.id, 'arknights');
    assert.equal(matchCatalogByName('明日方舟：终末地')?.id, 'endfield');
    assert.equal(matchCatalogByName('Arknights Endfield')?.id, 'endfield');
    assert.equal(matchCatalogByName('崩壞：星穹鐵道')?.id, 'starrail');
    assert.equal(matchCatalogByName('絕區零')?.id, 'zzz');
    assert.equal(matchCatalogByName('鳴潮')?.id, 'wuthering');
    assert.equal(matchCatalogByName('白銀之城')?.id, 'silverpalace');
    assert.equal(matchCatalogByName('异环')?.id, 'neverness');
    assert.equal(matchCatalogByName('異環')?.id, 'neverness');
    assert.equal(matchCatalogByName('Neverness to Everness')?.id, 'neverness');
    assert.equal(matchCatalogByName('Neverness To Everness')?.id, 'neverness');
    assert.equal(matchCatalogByName('三角洲行動')?.id, 'deltaforce');
    assert.equal(matchCatalogByName('英雄聯盟')?.id, 'lol');
    assert.equal(matchCatalogByName('艾爾登法環')?.id, 'eldenring');
    assert.equal(matchCatalogByName('三角洲行动')?.id, 'deltaforce');
    assert.equal(matchCatalogByName('League of Legends')?.id, 'lol');
    assert.equal(matchCatalogByName('黑神话：悟空')?.id, 'wukong');
    assert.equal(matchCatalogByName('ELDEN RING')?.id, 'eldenring');
    assert.equal(matchCatalogByName('Unrelated Application'), null);
    assert.equal(normalizeName('  Honkai: Star Rail  '), 'honkaistarrail');
    assert.equal(normalizePathKey('C:/Games/Test.exe'), path.resolve('C:/Games/Test.exe').replace(/\//g, '\\').toLowerCase());
});

test('catalog directory matching also checks parents for launcher/anticheat paths', () => {
    const endfield = matchCatalogForDirectory(path.join('D:', 'Games', 'Arknights Endfield', 'AntiCheatExpert'));
    assert.equal(endfield?.definition.id, 'endfield');
    assert.equal(endfield.root, path.resolve('D:', 'Games', 'Arknights Endfield'));

    const delta = matchCatalogForDirectory(path.join('C:', 'Neko', 'Games', 'Delta Force', 'launcher'));
    assert.equal(delta?.definition.id, 'deltaforce');
    assert.equal(delta.root, path.resolve('C:', 'Neko', 'Games', 'Delta Force'));

    assert.equal(matchCatalogForDirectory(path.join('D:', 'Games', 'SilverPalaceLauncherCN'))?.definition.id, 'silverpalace');
    assert.equal(matchCatalogForDirectory(path.join('D:', 'Games', 'SilverPalaceLauncherGlobal'))?.definition.id, 'silverpalace');

    const neverness = matchCatalogForDirectory(path.join('D:', 'Games', '异环', 'Client'));
    assert.equal(neverness?.definition.id, 'neverness');
    assert.equal(neverness.root, path.resolve('D:', 'Games', '异环'));
    const deepNeverness = matchCatalogForDirectory(path.join('D:', 'Games', '异环', 'Client',
        'WindowsNoEditor', 'HT', 'Binaries', 'Win64'));
    assert.equal(deepNeverness?.definition.id, 'neverness');
    assert.equal(deepNeverness.root, path.resolve('D:', 'Games', '异环'));
});

test('parses Steam manifests and library folder files', () => {
    const manifest = parseAppManifest(`
        "AppState"
        {
            "appid" "1245620"
            "name" "ELDEN RING"
            "installdir" "ELDEN RING"
        }
    `);
    assert.deepEqual(manifest, { appId: '1245620', name: 'ELDEN RING', installDir: 'ELDEN RING' });
    const libraries = parseLibraryFolders(String.raw`
        "libraryfolders"
        {
            "0" { "path" "C:\\Program Files (x86)\\Steam" }
            "1" { "path" "D:\\SteamLibrary" }
        }
    `);
    assert.deepEqual(libraries, ['C:\\Program Files (x86)\\Steam', 'D:\\SteamLibrary']);
});

test('extracts executable paths from registry icon and uninstall strings', () => {
    assert.equal(extractExecutablePath('"D:\\Games\\Delta Force\\launcher\\delta_force_launcher.exe"'), 'D:\\Games\\Delta Force\\launcher\\delta_force_launcher.exe');
    assert.equal(extractExecutablePath('C:\\Program Files\\Game\\icon.exe,0'), 'C:\\Program Files\\Game\\icon.exe');
    assert.equal(extractExecutablePath('"D:\\Games\\SilverPalaceLauncherCN\\Uninstaller.exe" /S'), 'D:\\Games\\SilverPalaceLauncherCN\\Uninstaller.exe');
    assert.equal(extractExecutablePath('MsiExec.exe /I{8B4C0A3D-C135-4E1F-98D8-3926494B4D61}'), null);
    assert.equal(extractExecutablePath(''), null);
});

test('finds expected executables and skips installers/launchers for generic Steam games', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'neko-detect-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const gameDir = path.join(root, 'Some Game');
    await fs.mkdir(path.join(gameDir, 'bin'), { recursive: true });
    await fs.writeFile(path.join(gameDir, 'SomeGame.exe'), Buffer.alloc(2048));
    await fs.writeFile(path.join(gameDir, 'unins000.exe'), Buffer.alloc(4096));
    await fs.writeFile(path.join(gameDir, 'launcher.exe'), Buffer.alloc(8192));
    await fs.writeFile(path.join(gameDir, 'bin', 'helper.exe'), Buffer.alloc(2048));

    assert.equal(await findExecutable(gameDir, {
        exePaths: ['Missing.exe'], exeNames: ['SomeGame.exe']
    }), path.join(gameDir, 'SomeGame.exe'));
    assert.equal(await findGenericExecutable(gameDir), path.join(gameDir, 'SomeGame.exe'));
    await fs.rm(path.join(gameDir, 'SomeGame.exe'));
    // 只有启动器 / 安装器 / 辅助程序时不应误选。
    assert.equal(await findGenericExecutable(gameDir), null);

    const nevernessRoot = path.join(root, 'Neverness To Everness');
    const nevernessExe = path.join(nevernessRoot, 'Client', 'WindowsNoEditor', 'HT', 'Binaries', 'Win64', 'HTGame.exe');
    await fs.mkdir(path.dirname(nevernessExe), { recursive: true });
    await fs.writeFile(nevernessExe, Buffer.alloc(2048));
    assert.equal(await findExecutable(nevernessRoot, matchCatalogByName('异环')), nevernessExe);
});
