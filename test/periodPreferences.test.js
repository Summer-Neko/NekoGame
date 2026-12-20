const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const script = file => fs.readFileSync(path.join(__dirname, '../src/js', file + '.js'), 'utf8');
test('range choices persist independently, accept saved presets, and discard invalid date edits', () => {
    const entries = new Map([['library','90']]);
    const localStorage = {getItem: k => entries.get(k), setItem: (k,v) => entries.set(k,v)};
    const mount = vm.runInNewContext(script('tools/rangePreferences') + '\nrangePreference', {uiPreferences:localStorage, Event});
    function open(key) {
        const select = {value:'180', options: ['90','180','custom'].map(value=>({value})), dispatchEvent() {}};
        const start = {value:''}, end = {value:'',max:'2026-12-20'};
        const save = mount(key, select, start, end, key === 'library' ? 3660 : null);
        return {select, start, end, save};
    }
    const library = open('library');
    assert.equal(library.select.value,'90');
    library.select.value = 'custom';
    library.start.value = '2026-10-02';
    library.end.value = '2026-10-04';
    library.save();
    library.end.value = '2026-10-01';
    library.save();
    library.end.value = '2026-12-21';
    library.save();
    assert.equal(open('library').end.value, '2026-10-04');
    assert.equal(open('library').select.value, 'custom');
    const zzz = open('zzz');
    zzz.select.value = 'custom';
    zzz.start.value = '2025-01-01';
    zzz.save();
    assert.equal(open('zzz').start.value, '2025-01-01');
    assert.equal(open('silver').select.value, '180');
    entries.set('zzz','{bad');
    assert.equal(open('zzz').select.value, '180');
});

test('trend buckets use each pool ceiling and preserve outliers separately', () => {
    const {gachaPityRules} = require('../src/js/gameTools/gachaOdds');
    const {dropBuckets, gachaPoolOrder} = vm.runInNewContext(script('gameTools/gachaAnalysis') + '\n({dropBuckets,gachaPoolOrder})');
    for (const [game, pools] of Object.entries(gachaPoolOrder)) {
        for (const pool of pools) {
            const hard = gachaPityRules[game][pool]?.hard;
            if (game === 'genshin' && pool === '新手祈愿') continue;
            assert.ok(hard, pool);
            const buckets = dropBuckets(Array.from({length:hard}, (_,i)=>i+1), hard);
            assert.equal(buckets.counts.reduce((a,b)=>a+b), hard);
            assert.ok(buckets.captions.at(-1).endsWith('–' + hard + ' 抽'));
        }
    }
    assert.equal(dropBuckets([100], gachaPityRules.silver['限时剧目'].hard).captions.at(-1),'81–100 抽');
    assert.equal(dropBuckets([80], gachaPityRules.silver['限时独白'].hard).captions.at(-1),'61–80 抽');
    assert.deepEqual([...dropBuckets([1,20,21,79,80,90,91],90).counts],[2,1,0,2,1,1]);
});
