const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Database } = require('../src/app/sql');
const { ensureAccountKeys, insertLogs } = require('../src/utils/analysisGacha/miHoMo/insertLogs');
const { fetchGachaRecords } = require('../src/utils/analysisGacha/miHoMo/fetchGacha');
const { saveWuwaPool } = require('../src/utils/analysisGacha/wuwaStore');
const { saveRecords, SILVER_SCHEMA_SQL } = require('../src/utils/analysisGacha/silverStore');
const { parseSilverImport } = require('../src/utils/analysisGacha/silverRecords');

const time = '2026-12-19 09:05:04';
const row = {id:'9001234567891234567',uid:'123',gacha_type:'1',time,name:'test',rank_type:5};
const ignore = () => {};

test('migrates account keys without losing original IDs or rowids across all four pools', t => {
    const db = new Database(':memory:');
    t.after(() => db.close());
    const tables = ['genshin_gacha','zzz_gacha','miliastra_gacha','starRail_gacha'];
    for (const table of tables) {
        db.exec(`CREATE TABLE ${table} (id TEXT PRIMARY KEY, uid TEXT NOT NULL, gacha_id TEXT, gacha_type TEXT,
            item_id TEXT,count INTEGER,time TEXT,name TEXT,lang TEXT,item_type TEXT,rank_type INTEGER)`);
        db.run(`INSERT INTO ${table} (rowid,id,uid,gacha_id,gacha_type,time,name) VALUES (7,?,?,'','1',?,?)`,
            [row.id,row.uid,time,row.name]);
    }
    db.transaction(()=>ensureAccountKeys(db))();
    for (const table of tables) {
        assert.equal(insertLogs(db,table,[row]),0);
        assert.equal(insertLogs(db,table,[{...row,uid:'124'}]),1);
        assert.equal(db.get('SELECT rowid FROM '+table+' WHERE uid=?',[row.uid]).rowid,7);
        assert.throws(()=>insertLogs(db,table,[{...row, id:'10'},{...row,id: Number(row.id)}]));
        assert.equal(db.get('SELECT count(*) n FROM '+table).n,2);
    }
    assert.equal(insertLogs(db,'miliastra_gacha',[{...row,id:'11',item_name:'dress',op_gacha_type:1000}]),1);
    assert.equal(db.get("SELECT name FROM miliastra_gacha WHERE gacha_type='1000'").name,'dress');
});

test('Wuthering Waves keeps same-second duplicates and backfills gaps without duplicating a replay', t => {
    const db = new Database(':memory:');
    t.after(()=>db.close());
    db.exec('CREATE TABLE gacha_logs (id INTEGER PRIMARY KEY, player_id TEXT, card_pool_type TEXT, resource_id TEXT, quality_level INTEGER,resource_type TEXT,name TEXT,count INTEGER,timestamp TEXT,draw_order INTEGER)');
    const a = {resourceId:301,name:'A',time,qualityLevel:3};
    const b = {...a,resourceId:302,name:'B'};
    const older = {...a,time:'2025-12-31 23:59:59'};
    const save = rows=>saveWuwaPool(db,'12','角色活动唤取',rows);
    assert.equal(save([a,b]),2);
    assert.equal(save([a,a,b,older]),2);
    assert.equal(save([a,a,b,older]),0);
    assert.equal(save([{...a,name:'translated'},a,b]),0);
    assert.equal(saveWuwaPool(db,'13','角色活动唤取',[a]),1);
    assert.throws(()=>save([a,{...a,time:''}]));
    assert.deepEqual(db.all("SELECT name FROM gacha_logs WHERE player_id='12' ORDER BY timestamp DESC,draw_order").map(r=>r.name),['A','A','B','A']);
});

test('invalid pages and stalled cursors never commit partial pool histories', async () => {
    const fetch = (pools, fn) => fetchGachaRecords(pools, 'https://example.invalid/', ignore, async url=>{
        const p = new URL(url).searchParams;
        return {data:{retcode:0,data:{list:fn(p.get('gacha_type'),p.get('page'))}}};
    }, ignore);
    const partial = await fetch({1:'ok',2:'bad'},(type,page)=>type==='1' && page==='2' ? [] : [row]);
    assert.deepEqual(partial,{records:[row],failed:['bad']});
    await assert.rejects(fetch({1:'bad'},()=>null), /未完成/);
    await assert.rejects(fetch({1:'bad'},()=>[row]), /未完成/);
    await assert.rejects(fetch({1:'bad'},(_,page)=>page==='1'?[row,{...row,uid:'2'}]:[]), /账号/);
});

test('Silver rejects mixed UIDs and empty snapshots retain the stored count', async t => {
    const db = new Database(':memory:');
    t.after(()=>db.close());
    db.exec(SILVER_SCHEMA_SQL);
    const data = {id:'A',position:0,timestamp:time};
    await saveRecords(db,'123',[data]);
    await assert.rejects(saveRecords(db,'123',[data,data]), /重复/);
    await assert.rejects(saveRecords(db,'123',[{...data,uid:'456'}]), /账号/);
    assert.throws(()=>parseSilverImport([{uid:'456'}],'123'), /UID/);
    assert.equal((await saveRecords(db,'123',[])).total,1);
});

test('ZZZ handles overlapping subchannel pages without losing later records or committing a failed page',async t=>{
    const fs = require('node:fs');
    const vm = require('node:vm');
    const db = new Database(':memory:');
    t.after(()=>db.close());
    db.transaction(()=>ensureAccountKeys(db))();
    const base = {...row,gacha_type:'2'};
    const source = fs.readFileSync(require.resolve('../src/utils/analysisGacha/miHoMo/gachaAnalysisZzz'),'utf8');
    const mocks = {
        '../../../app/database': {db2:db},
        './getZZZUrl': {getZZZUrl: async()=>({
            success:true, url:'https://example.invalid/',firstPage:{list:[base]},
            pools:['2001','2012','2013'].map((type,index)=>({type,realType:'2',name:type,optional:index>0}))
        })},
        './insertLogs':{insertLogs},
        './zzzRequests':{
            poolUrl:(base,pool)=>new URL(pool.type,base),
            requestPage:async url=>{
                const page = url.searchParams.get('page');
                if(url.pathname==='/2012'){
                    if(page==='1') return {list:[base]};
                    if(page==='2') return {list:[{...base,id:'123'}]};
                }
                if(url.pathname==='/2013'){
                    if(page==='1') return {list:[{...base,id:'456'}]};
                    throw Error('unavailable');
                }
                return {list:[]};
            }
        }
    };
    const {fetchZzzGachaData}=vm.runInNewContext(source+';module.exports',{module:{},require:id=>mocks[id]});
    const updates = [];
    const result=await fetchZzzGachaData(message => updates.push(message));
    assert.deepEqual(updates.slice(0,-1).map(line => Number(line.match(/第 (\d+) 页/)[1])), [1,2,3,4,5,6,7]);
    assert.ok(updates.slice(0,-1).every(line => line.includes('请耐心等待')));
    assert.doesNotMatch(updates.at(-1), /请耐心等待/);
    assert.ok(result.success && result.partial);
    assert.deepEqual(db.all('SELECT id FROM zzz_gacha ORDER BY id').map(r=>r.id),['123',row.id]);
});
