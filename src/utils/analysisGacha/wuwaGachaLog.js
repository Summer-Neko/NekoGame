// 鸣潮 3.4+ 客户端日志的社区解密办法（仅做 XOR，不修改游戏文件）。
// 方案参考 WuWa Tracker 的公开导入脚本：
// https://github.com/wuwatracker/wuwatracker/blob/main/import.ps1
// 明文日志仍然兼容。
'use strict';

const URL_PATTERN = /https:\/\/aki-gm-resources(?:[.-]oversea)?\.aki-game\.(?:com|net)\/aki\/gacha\/index\.html#\/record\?[^\s"'<>]+/g;

function wuwaRegion(url) {
    const host = new URL(url).hostname;
    return host.endsWith('.net') || host.includes('oversea') ? 'global' : 'cn';
}

function findWuwaGachaUrl(text, selected = 'auto') {
    URL_PATTERN.lastIndex = 0;
    const matches = String(text || '').match(URL_PATTERN);
    return matches?.findLast(url => selected === 'auto' || wuwaRegion(url) === selected) ?? null;
}

/**
 * 解密 PC 端当前 Client.log 的 XOR 混淆。
 * 原字节为奇数时 XOR 0xA5，为偶数时 XOR 0xEF。
 */
function decodeWuwaClientLog(input) {
    const bytes = Buffer.from(input);
    for (let i = 0; i < bytes.length; i++) {
        const byte = bytes[i];
        bytes[i] = byte ^ ((byte & 1) ? 0xA5 : 0xEF);
    }
    return bytes;
}

function xorEveryByte(input, key) {
    const bytes = Buffer.from(input);
    for (let i = 0; i < bytes.length; i++) bytes[i] ^= key;
    return bytes;
}

/**
 * 从原始/加密日志字节中提取最后一次出现的抽卡记录 URL。
 * 先试解密（社区 Scheme A），再试旧日志明文和 Scheme B，避免升级或回退时读不到。
 */
function extractWuwaGachaUrlFromLog(input, selected) {
    const bytes = Buffer.from(input);
    const candidates = [
        bytes,
        decodeWuwaClientLog(bytes),
        xorEveryByte(bytes, 0x55)
    ];
    for (const candidate of candidates) {
        const url = findWuwaGachaUrl(candidate.toString('utf8'), selected);
        if (url) return url;
    }
    return null;
}

module.exports = {
    wuwaRegion,
    findWuwaGachaUrl,
    decodeWuwaClientLog,
    xorEveryByte,
    extractWuwaGachaUrlFromLog
};
