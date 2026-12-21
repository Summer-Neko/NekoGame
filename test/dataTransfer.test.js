const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const Database = require('better-sqlite3');
const { files, checkPaths, clean, transfer, moveMarker } = require('../src/app/settings/dataTransfer');
const { detectedArtwork } = require('../src/app/gameDetect');

function setup(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'neko-profile-test-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    function profile(name) {
        const folder = path.join(root,name,'NekoGame');
        fs.mkdirSync(folder,{recursive:true});
        for (const [file,table] of [['neko_game.db','games'],['gacha_data.db','gacha_logs']]) {
            const db = new Database(path.join(folder,file));
            db.exec('CREATE TABLE '+table+'(value TEXT)');
            db.prepare('INSERT INTO '+table+' VALUES (?)').run(name);
            db.close();
        }
        fs.writeFileSync(path.join(folder,'NekoGame.exe'),'installer');
        fs.writeFileSync(path.join(folder,'commonItems.json'),name);
        return folder;
    }
    return [profile('source'),profile('target')];
}
test('profile migration preserves the installation and only cleans managed data after opening', t=>{
    const [a,b]=setup(t);
    fs.mkdirSync(path.join(a,'cache/gacha-art'),{recursive:true});
    fs.writeFileSync(path.join(a,'cache/gacha-art/a.webp'),'art');
    fs.mkdirSync(path.join(a,'cache/game-art'),{recursive:true});
    fs.writeFileSync(path.join(a,'cache/game-art/icon-test.webp'),'crop');
    fs.writeFileSync(path.join(a,'silver-history-consent-v1'),'yes');
    moveMarker(a);
    const names=transfer(a,b,false,()=>{});
    assert.ok(files(a).length);
    assert.ok(files(b).includes('key/silver-history-consent-v1'));
    assert.equal(fs.readFileSync(path.join(b,'commonItems.json'),'utf8'),'source');
    clean(a,names);
    assert.deepEqual(fs.readdirSync(a),['NekoGame.exe']);
    assert.equal(fs.readFileSync(path.join(b,'cache/gacha-art/a.webp'),'utf8'),'art');
    assert.equal(fs.readFileSync(path.join(b,'cache/game-art/icon-test.webp'),'utf8'),'crop');
});
test('use existing never mixes profiles and removes old managed data',t=>{
    const [a,b]=setup(t);
    clean(a,transfer(a,b,true,()=>{}));
    assert.deepEqual(files(a),[]);
    assert.equal(fs.readFileSync(path.join(b,'commonItems.json'),'utf8'),'target');
});
test('invalid existing database, nested selection or failed config commit cannot destroy source',t=>{
    const [a,b]=setup(t);
    assert.equal(checkPaths(a,a),false);
    assert.throws(()=>checkPaths(a,path.join(a,'NekoGame')));
    assert.throws(()=>transfer(a,b,false,()=>{throw Error('commit');}),/commit/);
    assert.equal(fs.readFileSync(path.join(b,'commonItems.json'),'utf8'),'target');
    fs.writeFileSync(path.join(b,'neko_game.db'),'broken');
    assert.throws(()=>transfer(a,b,true,()=>{}));
    assert.ok(files(a).includes('gacha_data.db'));
});
test('detected games have all three packaged images, executable wins and Miliastra is excluded',()=>{
    for (const exe of ['YuanShen.exe','StarRail.exe','Wuthering Waves.exe','ZenlessZoneZero.exe','SilverPalaceClient.exe']) {
        const art=detectedArtwork({name:'原神',path:'D:\\Game\\'+exe});
        assert.equal(art.icon.includes('genshin'),exe==='YuanShen.exe');
        for(const file of Object.values(art)) assert.ok(fs.statSync(path.join(__dirname,'../src',file)).size);
    }
    assert.equal(detectedArtwork({name:'千星奇域',path:'a.exe'}),null);
    assert.equal(detectedArtwork({name:'Other',path:'Client-Win64-Shipping.exe'}),null);
});

test('cancelId covers the X button, and accepted moves clean only after successful initialization', async t=>{
    const [source,target]=setup(t);
    const profile=path.dirname(source);
    const config=path.join(profile,'customDataPath.json');
    const env={};
    let confirm=false,restarts=0;
    const handlers={};
    const electron={
        app:{getPath:()=>profile,relaunch(){restarts++;},exit(){},whenReady:()=>Promise.resolve()},
        dialog:{
            showOpenDialog:async()=>({filePaths:[target]}),
            showMessageBox:async options=>{
                assert.equal(options.buttons[options.cancelId],'取消');
                assert.equal(options.defaultId,options.cancelId);
                return {response:confirm?1:options.cancelId};
            }
        },
        ipcMain:{handle:(name,fn)=>{handlers[name]=fn;}}
    };
    function boot() {
        const file=require.resolve('../src/app/settings/dataFile');
        const load=require('node:module').createRequire(file);
        const context={require:id=>id==='electron'?electron:load(id),process:{env},exports:{},console};
        require('node:vm').runInNewContext(fs.readFileSync(file,'utf8'),context);
        return context.exports;
    }
    boot();
    assert.equal((await handlers['browse-dataFile']()).canceled,true);
    assert.equal(restarts,0);
    assert.equal(fs.existsSync(config),false);
    confirm=true;
    await handlers['browse-dataFile']();
    assert.equal(restarts,1);
    const restarted=boot();
    assert.equal(env.NEKO_GAME_FOLDER_PATH,target);
    assert.ok(files(source).length);
    restarted.finishTransfer();
    assert.deepEqual(files(source),[]);
    assert.equal(fs.readFileSync(path.join(target,'commonItems.json'),'utf8'),'source');
});

test('development mode keeps test profiles out of the installation and live data folders', async t => {
    const [source, install] = setup(t);
    const profile = path.dirname(source);
    const appData = path.dirname(profile);
    const production = path.join(appData, 'nekogame');
    const live = path.join(appData, 'custom', 'NekoGame');
    fs.mkdirSync(production);
    fs.mkdirSync(live, {recursive:true});
    fs.writeFileSync(path.join(production,'customDataPath.json'),JSON.stringify({currentPath:live}));
    const handlers = {};
    let selected;
    const env = { NEKOGAME_DEV:'1' };
    const electron = {
        app:{ isPackaged:false, getPath:name=>name==='appData' ? appData : profile },
        dialog:{showOpenDialog:async()=>({filePaths:[selected]})},
        ipcMain:{handle:(name,fn)=>{handlers[name]=fn;}}
    };
    const file = require.resolve('../src/app/settings/dataFile');
    const load = require('node:module').createRequire(file);
    const context = { require:id=>id==='electron' ? electron : load(id), process:{env}, exports:{}, console };
    require('node:vm').runInNewContext(fs.readFileSync(file,'utf8'),context);
    for (selected of [install,live,production]) {
        const result = await handlers['browse-dataFile']();
        assert.equal(result.success,false);
        assert.match(result.message,/测试版不能使用/);
        assert.equal(env.NEKO_GAME_FOLDER_PATH,source);
        assert.equal(fs.existsSync(path.join(profile,'customDataPath.json')),false);
    }
});
