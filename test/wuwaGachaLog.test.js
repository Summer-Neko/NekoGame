const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
    findWuwaGachaUrl, decodeWuwaClientLog, xorEveryByte, extractWuwaGachaUrlFromLog
} = require('../src/utils/analysisGacha/wuwaGachaLog');

const CN_URL = 'https://aki-gm-resources.aki-game.com/aki/gacha/index.html#/record?svr_id=1&player_id=123456789&resources_id=abc&gacha_type=1&lang=zh-Hans&record_id=42';
const GLOBAL_URL = 'https://aki-gm-resources-oversea.aki-game.net/aki/gacha/index.html#/record?svr_id=2&player_id=987654321&resources_id=def&gacha_type=1&lang=en';

// 按社区解密函数反推的加密方式：明文偶数位 XOR A5，奇数位 XOR EF。
function encodeClientLog(text) {
    const plain = Buffer.from(text, 'utf8');
    const encoded = Buffer.alloc(plain.length);
    for (let i = 0; i < plain.length; i++) {
        encoded[i] = plain[i] ^ ((plain[i] & 1) ? 0xEF : 0xA5);
    }
    return encoded;
}

test('extracts Wuthering Waves gacha URL from plaintext and encrypted Client.log', () => {
    const log = 'LogPakFile: Display: unrelated line\r\n' +
        'GET ' + CN_URL + '\r\n' +
        'another line with old url ' + GLOBAL_URL + '\r\n';
    assert.equal(findWuwaGachaUrl(log), GLOBAL_URL);
    assert.equal(extractWuwaGachaUrlFromLog(Buffer.from(log, 'utf8')), GLOBAL_URL);
    const encrypted = encodeClientLog(log);
    assert.notEqual(encrypted.toString('utf8'), log);
    assert.equal(extractWuwaGachaUrlFromLog(encrypted), GLOBAL_URL);
    assert.equal(decodeWuwaClientLog(encrypted).toString('utf8'), log);
});

test('keeps fallback for older log obfuscation and returns null when no URL exists', () => {
    const log = 'prefix ' + CN_URL + ' suffix';
    assert.equal(extractWuwaGachaUrlFromLog(xorEveryByte(Buffer.from(log), 0x55)), CN_URL);
    assert.equal(extractWuwaGachaUrlFromLog(Buffer.from('nothing useful here', 'utf8')), null);
    assert.equal(findWuwaGachaUrl(''), null);
    assert.equal(decodeWuwaClientLog(Buffer.from([0])).length, 1);
});

test('manual server selection skips newer links from the other client', () => {
    const mixed = encodeClientLog(CN_URL + '\n' + GLOBAL_URL);
    assert.equal(extractWuwaGachaUrlFromLog(mixed, 'cn'), CN_URL);
    assert.equal(extractWuwaGachaUrlFromLog(mixed, 'global'), GLOBAL_URL);
    assert.equal(findWuwaGachaUrl(CN_URL, 'global'), null);
    assert.equal(findWuwaGachaUrl(GLOBAL_URL, 'cn'), null);
});
