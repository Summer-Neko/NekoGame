const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const Database = require('better-sqlite3');
const { migrateGameArtwork } = require('../src/app/settings/gameArtwork');
const { createPreferences } = require('../src/app/settings/uiPreferences');
const { files } = require('../src/app/settings/dataTransfer');
const { watchTrayIdle } = require('../src/app/trayIdle');

test('migrate only referenced auto art, preserving external posters and conflicting files', t => {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(),'neko-legacy-'));
    const root = path.join(profile,'user-data');
    const db = new Database(':memory:');
    t.after(() => { db.close(); fs.rmSync(profile, {recursive:true, force:true}); });
    db.exec('CREATE TABLE games(id INTEGER PRIMARY KEY, icon TEXT, poster_horizontal TEXT, poster_vertical TEXT)');
    const poster = path.join(profile,'detected-game-art','steam-2-horizontal.jpg');
    const icon = path.join(profile,'detected-game-icons','a'.repeat(40)+'.png');
    const other = path.join(profile,'user.gif');
    const conflict = path.join(profile,'detected-game-art','steam-3-horizontal.jpg');
    const current = path.join(root,'cache','detected-game-art',path.basename(conflict));
    for (const name of [poster,icon,other,conflict,current]) {
        fs.mkdirSync(path.dirname(name),{recursive:true});
        fs.writeFileSync(name,name);
    }
    db.prepare('INSERT INTO games VALUES (1,?,?,?), (2,?,?,?)').run(icon,poster,other,icon,conflict,other);
    migrateGameArtwork(db,profile,root);
    migrateGameArtwork(db,profile,root);
    const [a,b] = db.prepare('SELECT * from games ORDER BY id').all();
    assert.equal(a.poster_horizontal, './cache/detected-game-art/steam-2-horizontal.jpg');
    assert.equal(a.icon, b.icon);
    assert.equal(files(root).length,3);
    assert.equal(fs.readFileSync(path.join(root,a.icon),'utf8'),icon);
    assert.equal(b.poster_horizontal,conflict);
    assert.equal(a.poster_vertical,other);
    assert.ok([other,current,conflict].every(file=>fs.readFileSync(file,'utf8')===file));
    assert.ok(!fs.existsSync(icon) && !fs.existsSync(poster));
});

test('legacy preferences never overwrite the selected profile and reject unrelated keys', t => {
    const db = new Database(':memory:');
    t.after(()=>db.close());
    db.exec('CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT)');
    const prefs = createPreferences(db);
    const old = {'game-tools-order':'[]','library-activity-period':'90','art.keepUpdated':'1',
        'art.games':'["genshin","silver"]','art.prompt.genshin':'1','starRail_hidden_pools':'[]'};
    assert.deepEqual(prefs.open(old),old);
    prefs.set('library-activity-period','180');
    assert.equal(prefs.open(old)['library-activity-period'],'180');
    prefs.set('art.games','["genshin"]');
    assert.equal(prefs.open(old)['art.games'],'["genshin"]');
    prefs.set('art.prompt.genshin','1');
    assert.equal(prefs.open(old)['art.prompt.genshin'],'1');
    prefs.set('gacha-region-silver', 'eu');
    prefs.set('gacha-region-starRail', 'na');
    assert.equal(prefs.open({})['gacha-region-silver'], 'eu');
    assert.equal(prefs.open({})['gacha-region-starRail'], 'na');
    assert.throws(()=>prefs.set('autoLaunch','true'));
});

test('reopening cancels stale tray requests and busy windows retry before releasing', async () => {
    const ipc = new EventEmitter();
    const win = new EventEmitter();
    const sender = {isDestroyed:()=>false,send:(_,generation)=>requests.push(generation)};
    const requests = [];
    let saved;
    Object.assign(win, {
        webContents:sender, isVisible:()=>false,isDestroyed:()=>false,
        getNormalBounds:()=>({width:1024}), isMaximized:()=>true,
        destroy:()=>win.emit('closed')
    });
    watchTrayIdle(win,ipc,state=>{saved=state},5);
    const wait = ()=>new Promise(resolve=>setTimeout(resolve,15));
    win.emit('hide');
    await wait();
    win.emit('show');
    ipc.emit('tray-idle-result',{sender},{generation:requests[0]});
    assert.ok(!saved);
    win.emit('hide');
    await wait();
    ipc.emit('tray-idle-result',{sender},{generation:requests[1],busy:true});
    await wait();
    assert.equal(requests.length,3);
    assert.ok(!saved);
    ipc.emit('tray-idle-result',{sender},{generation:requests[2],page:'gameTools',tool:'gachaZzz'});
    assert.equal(saved.route.tool,'gachaZzz');
    assert.equal(ipc.listenerCount('tray-idle-result'),0);
});

test('recent pulls mark misses only and never mark a fixed or unknown pull', () => {
    const script = fs.readFileSync(path.join(__dirname,'../src/js/gameTools/gachaAnalysis.js'),'utf8');
    const label = vm.runInNewContext(script+'\noutcomeLabel');
    assert.equal(label({featured:{}},{isStandard:false}),'');
    assert.equal(label({featured:{}},{isStandard:true}),'歪');
    assert.equal(label({featured:{}},{}),'');
    assert.equal(label({},{isStandard:true}),'');
    const silver = {silverDef:{hasUp:true}};
    assert.equal(label(silver,{record:{is_up:1}}),'');
    assert.equal(label(silver,{record:{is_up:0}}),'歪');
    assert.equal(label(silver,{record:{}}),'');
});
