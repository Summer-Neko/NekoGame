const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');
const { Database } = require('../src/app/sql');
const { discoverSilverClients, resolveGachaProfile } = require('../src/utils/analysisGacha/silverHeSdk');
const { SILVER_SCHEMA_SQL, saveRecords, loadRecords, getUids } = require('../src/utils/analysisGacha/silverStore');
const { parseSilverImport, parseBiliImport, buildExportPayload } = require('../src/utils/analysisGacha/silverRecords');
const { storedUidFor } = require('../src/utils/analysisGacha/silverIdentity');

async function folder(t) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'neko-silver-'));
    t.after(() => fs.rm(dir, { recursive:true, force:true }));
    return dir;
}

test('launcher bindings distinguish CN and Bilibili even with identical SDK names and duplicate library entries', async t => {
    const appData = await folder(t);
    const roots = [];
    for (const name of ['CN','Bilibili','Global']) {
        const launcher = path.join(appData,'SilverPalaceLauncher' + name);
        const install = path.join(appData,String(roots.length),'Silver Palace');
        const root = path.join(install,'SilverPalace');
        await fs.mkdir(launcher);
        await fs.mkdir(path.join(root,'Content','Paks'), { recursive:true });
        await fs.mkdir(path.join(root,'Saved',name === 'Global' ? 'HeSDKGlobal' : 'HeSDK'), { recursive:true });
        await fs.writeFile(path.join(launcher,'game_install_binding.conf.dat'),
            (name === 'Bilibili' ? 'binding:' : '') + JSON.stringify({ install }));
        roots.push(root);
    }
    assert.deepEqual(await discoverSilverClients([...roots].reverse(), { appData, fallback:false }),
        roots.map((root,i) => ({ root, channel:['cn','bili','global'][i] })));
    assert.equal(resolveGachaProfile({ region:'global', serverId:979 }, 'global').region, 'na');
    assert.throws(() => resolveGachaProfile({ region:'cn', serverId:1 }, 'global'));
});

const first = { item_name:'纪念', item_type_name:'独白', date:'2026-12-25 20:12:35', level:3 };
test('Bilibili accepts original JSON without OCR, including same-second identical rewards across pages', () => {
    const pages = [
        { page:1, code:0, data:{ total_page:2, log_data:[first], next_cursor:'a' } },
        { page:2, code:0, data:{ total_page:1, log_data:[first], next_cursor:null } }
    ];
    const input = { role_id:'123', pool_id:'1001', pages };
    const before = JSON.stringify(input);
    const parsed = parseBiliImport(input);
    assert.equal(parsed.uid,'123');
    assert.equal(parsed.records.length,2);
    assert.notEqual(parsed.records[0].id,parsed.records[1].id);
    assert.equal(JSON.stringify(input),before);
    assert.throws(() => parseBiliImport(input,'124'), /UID/);
    assert.throws(() => parseBiliImport({ ...input, pages:pages.slice(0,1) }), /分页/);
    assert.throws(() => parseBiliImport({ ...input, pages:pages.slice(1) }), /分页/);
    assert.throws(() => parseBiliImport({ ...input, pages:pages.slice().reverse() }), /分页/);
    assert.throws(() => parseBiliImport({ ...input, pages:[pages[0],{ ...pages[1], role_id:'678' }] }), /UID/);
    assert.throws(() => parseBiliImport({ ...input, pages:[pages[0],{ ...pages[1], pool_id:'2001' }] }), /卡池/);
});

test('Bilibili single response requires an account and rejects incomplete pages before saving', () => {
    const row = { ...first, pool_type_name:'限时剧目', level:4 };
    const data = { log_data:[row], next_cursor:null };
    assert.throws(() => parseBiliImport({ data }), /UID/);
    assert.throws(() => parseBiliImport({ data:{ ...data, next_cursor:'more' } },'42'), /分页/);
    assert.throws(() => parseBiliImport({ data:{ ...data, total_page:10 } },'42'), /分页/);
    assert.throws(() => parseBiliImport({ code:1, data },'42'), /有效/);
    const parsed = parseBiliImport({ code:0,data },'42');
    assert.equal(parsed.uid,'42');
    assert.equal(parsed.records[0].is_up,true);
    assert.equal(parsed.records[0].quality_level,5);
    assert.equal(parsed.records[0].timestamp,first.date);
    assert.equal(parseBiliImport(buildExportPayload('42',parsed.records)).uid,'42');
});
test('Bilibili and CN share the same numeric UID and repeated imports deduplicate', async t => {
    const db = new Database(':memory:');
    db.exec(SILVER_SCHEMA_SQL);
    t.after(() => db.close());
    const rows = parseSilverImport({ uid:'42', pools:{ '1001':[first,first] } }).records;
    assert.equal((await saveRecords(db,'42',rows)).inserted,2);
    const payload = buildExportPayload('42',await loadRecords(db,'42'));
    assert.equal(payload.silverpalace[0].uid,'42');
    assert.equal(payload.silverpalace[0].channel,undefined);
    const imported = parseSilverImport(payload);
    assert.equal(imported.uid,'42');
    assert.equal((await saveRecords(db,imported.uid,imported.records)).inserted,0);
    assert.deepEqual(await getUids(db),['42']);
});

test('international UID storage is scoped by region while CN and Bilibili remain shared', async t => {
    const db = new Database(':memory:');
    db.exec(SILVER_SCHEMA_SQL);
    t.after(() => db.close());
    const rows = parseSilverImport({ uid:'42', pools:{ '1001':[first] } }).records;
    const asia = storedUidFor({ id:'global', region:'asia' }, '42');
    const na = storedUidFor({ id:'global', region:'na' }, '42');
    assert.equal(asia,'asia 42');
    assert.equal(na,'na 42');
    assert.equal(storedUidFor({ id:'cn', region:'cn' }, '42'),'42');
    assert.equal(storedUidFor({ id:'bili', region:'cn' }, '42'),'42');
    assert.equal((await saveRecords(db,asia,rows)).inserted,1);
    assert.equal((await saveRecords(db,na,rows)).inserted,1);
    assert.deepEqual(new Set(await getUids(db)),new Set(['asia 42','na 42']));
    const payload = buildExportPayload(asia,await loadRecords(db,asia));
    assert.equal(payload.silverpalace[0].uid,'42');
    assert.equal(payload.silverpalace[0].channel,'global');
    assert.equal(payload.silverpalace[0].region,'asia');
    assert.equal(parseSilverImport(payload,asia).uid,'asia 42');
    assert.equal(parseSilverImport(payload).uid,'asia 42');
});
