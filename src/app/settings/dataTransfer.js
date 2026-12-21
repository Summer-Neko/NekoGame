const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

const main = 'neko_game.db';
const draws = 'gacha_data.db';
const marker = 'silver-history-consent-v1';
// An installation directory may also serve as a profile. Never copy or erase the whole tree.
const managed = [
    /^(neko_game|gacha_data)\.db(-wal|-shm|-journal)?$/,
    /^(commonItems\.json|silver-history-consent-v1|Client_temp\.log)$/,
    /^key\/(neko_config\.neko|secret_key\.neko|silver-history-consent-v1)$/,
    /^logs\/NekoGame-[\d_-]+.*\.log$/,
    /^backup\/(neko_game|gacha_data)\.db[-\d_]*$/,
    /^export\/(itemCache\.json|gacha_logs_\w+\.xlsx|UIGF\d+_\w+_NekoGame\.json)$/,
    /^cache\/detected-game-icons\/[a-f0-9]{40}\.png$/,
    /^cache\/detected-game-art\/steam-\d+-(vertical|horizontal)\.jpg$/,
    /^cache\/game-art\/[a-z0-9_-]+\.(?:webp|png)$/,
    /^cache\/gacha-art\/.+$/
];
function files(folder) {
    const result = [];
    function scan(prefix) {
        const dir = path.join(folder, prefix);
        if (!fs.existsSync(dir)) return;
        if (fs.lstatSync(dir).isSymbolicLink()) throw Error('不支持通过链接迁移数据目录');
        for (const item of fs.readdirSync(dir, {withFileTypes:true})) {
            const name = prefix + item.name;
            const owned = managed.some(pattern => pattern.test(name));
            const descend = ['cache','cache/gacha-art','cache/detected-game-art','cache/detected-game-icons','cache/game-art','key','logs','backup','export'].includes(name)
                || name.startsWith('cache/gacha-art/');
            if ((owned || descend) && item.isSymbolicLink()) throw Error('数据中包含链接，请先检查 ' + name);
            if (item.isDirectory() && descend) scan(name + '/');
            if (item.isFile() && owned) result.push(name);
        }
    }
    scan('');
    return result;
}
function checkDatabase(file, tables) {
    const db = new Database(file, {readonly:true, fileMustExist:true});
    try {
        const names = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name);
        if (!tables.some(t => names.includes(t)) || db.pragma('quick_check', {simple:true}) !== 'ok')
            throw Error('无法识别或数据库损坏');
    } finally { db.close(); }
}
function validate(folder) {
    checkDatabase(path.join(folder,main), ['games']);
    checkDatabase(path.join(folder,draws), ['gacha_logs','genshin_gacha','starRail_gacha','miliastra_gacha','zzz_gacha','silver_gacha']);
}
function canonical(dir) {
    return fs.existsSync(dir) ? fs.realpathSync.native(dir) : path.join(fs.realpathSync.native(path.dirname(dir)),path.basename(dir));
}
function checkPaths(source, target) {
    const a = canonical(source), b = canonical(target);
    if (!path.relative(a,b)) return false;
    const inside = (p,q) => {
        const relative = path.relative(p,q);
        return relative !== '..' && !relative.startsWith('..'+path.sep) && !path.isAbsolute(relative);
    };
    if (inside(a,b) || inside(b,a)) throw Error('新旧数据目录不能互相包含');
    if ([source,target].some(dir => path.basename(dir).toLowerCase() !== 'nekogame' ||
        (fs.existsSync(dir) && fs.lstatSync(dir).isSymbolicLink()))) throw Error('请选择独立的 NekoGame 数据目录');
    return true;
}
function moveMarker(folder) {
    const file = path.join(folder,marker);
    if (!fs.existsSync(file) || !fs.lstatSync(file).isFile()) return;
    const key = path.join(folder,'key');
    fs.mkdirSync(key,{recursive:true});
    if (fs.lstatSync(key).isSymbolicLink()) return;
    const target = path.join(key,marker);
    if (!fs.existsSync(target)) fs.renameSync(file,target);
    else if (fs.lstatSync(target).isFile() && fs.readFileSync(file).equals(fs.readFileSync(target))) fs.unlinkSync(file);
}
function clean(folder, names) {
    const trees = new Set();
    for (const name of names) {
        fs.unlinkSync(path.join(folder,name));
        for (let dir=path.dirname(name); dir!=='.'; dir=path.dirname(dir)) trees.add(dir);
    }
    for (const dir of [...trees].sort((a,b)=>b.length-a.length).concat('')) {
        const file = path.join(folder,dir);
        if (!fs.readdirSync(file).length) fs.rmdirSync(file);
    }
}
// Runs after relaunch, before opening either SQLite connection. Stage changes alongside the
// destination so a failed validation or config write can restore the original files.
function transfer(source, target, useExisting, commit) {
    if (!checkPaths(source,target)) return;
    const old = files(source);
    const existing = files(target);
    if (useExisting) {
        validate(target);
        commit();
        return old;
    }
    validate(source);
    fs.mkdirSync(target,{recursive:true});
    const stage = fs.mkdtempSync(path.join(target,'.transfer-'));
    const changes = [];
    function move(from,to) {
        fs.mkdirSync(path.dirname(to),{recursive:true});
        fs.renameSync(from,to);
        changes.push([from,to]);
    }
    try {
        for (const name of old) {
            const file = path.join(stage,'new',name);
            fs.mkdirSync(path.dirname(file),{recursive:true});
            fs.copyFileSync(path.join(source,name),file,fs.constants.COPYFILE_EXCL);
        }
        validate(path.join(stage,'new'));
        for (const name of existing) move(path.join(target,name),path.join(stage,'old',name));
        for (const name of old) move(path.join(stage,'new',name),path.join(target,name));
        validate(target);
        commit();
    } catch (error) {
        for (const [from,to] of changes.reverse()) fs.renameSync(to,from);
        fs.rmSync(stage,{recursive:true,force:true});
        throw error;
    }
    try { fs.rmSync(stage,{recursive:true,force:true}); }
    catch (error) { console.error('迁移暂存目录清理失败',error.message); }
    return old;
}
module.exports = { files, validate, checkPaths, clean, transfer, moveMarker };
