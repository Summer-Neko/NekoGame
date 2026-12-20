const fs = require('node:fs');
const path = require('node:path');

const kinds = {
    'detected-game-icons': /^[0-9a-f]{40}\.png$/,
    'detected-game-art': /^steam-\d+-(vertical|horizontal)\.jpg$/
};

function cacheRef(kind, name) {
    if (!Object.hasOwn(kinds, kind) || !kinds[kind].test(name)) throw Error('无效的游戏图片名称');
    return './cache/' + kind + '/' + name;
}

function cacheDirectory(root, kind) {
    if (!Object.hasOwn(kinds, kind)) throw Error('无效的缓存目录');
    let dir = root;
    for (const part of ['cache', kind]) {
        dir = path.join(dir, part);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir);
        const stat = fs.lstatSync(dir);
        if (stat.isSymbolicLink() || !stat.isDirectory()) throw Error('游戏图片目录不可用');
    }
    return dir;
}

// Only migrate files referenced by this database. Manual artwork stays at its original path.
function migrateGameArtwork(db, profile, root) {
    const originals = new Set();
    const fields = ['icon','poster_horizontal','poster_vertical'];
    const games = db.prepare('SELECT id, icon, poster_horizontal, poster_vertical FROM games').all();
    const updates = [];
    for (const game of games) {
        for (const field of fields) {
            const old = game[field];
            if (typeof old !== 'string' || !path.isAbsolute(old)) continue;
            const kind = path.basename(path.dirname(old));
            const name = path.basename(old);
            if (!Object.hasOwn(kinds, kind) || !kinds[kind].test(name) ||
                path.relative(path.join(profile,kind,name),old)) continue;
            if (!fs.existsSync(old) || fs.lstatSync(path.dirname(old)).isSymbolicLink() ||
                !fs.lstatSync(old).isFile() || !fs.statSync(old).size) continue;
            const target = path.join(cacheDirectory(root, kind), name);
            if (!fs.existsSync(target)) fs.copyFileSync(old, target, fs.constants.COPYFILE_EXCL);
            if (!fs.lstatSync(target).isFile() || !fs.readFileSync(target).equals(fs.readFileSync(old))) continue;
            updates.push([field,cacheRef(kind,name),game.id]);
            originals.add(old);
        }
    }
    if (!updates.length) return;
    db.transaction(() => {
        for (const [field, ref, id] of updates) db.prepare('UPDATE games SET ' + field + '=? WHERE id=?').run(ref,id);
    })();
    for (const old of originals) {
        try { fs.unlinkSync(old); } catch (error) { console.warn('旧游戏图片清理失败',error.code); }
    }
    for (const kind of Object.keys(kinds)) {
        try { fs.rmdirSync(path.join(profile,kind)); } catch { /* unreferenced files are left alone */ }
    }
}
module.exports = { cacheDirectory, cacheRef, migrateGameArtwork };
