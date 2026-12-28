// 白银之城账号的本地存储键。
// 国服官服与 B 服共用同一套服务器和 UID，因此继续存原始数字 UID。
// 国际服不同区服的账号体系互相独立，用「区服代码 + 数字 UID」避免重号。
'use strict';

const GLOBAL_REGIONS = ['asia', 'hmt', 'eu', 'na'];
const NUMERIC_UID = /^\d{1,24}$/;
const GLOBAL_UID = /^(asia|hmt|eu|na) (\d{1,24})$/;
const REGION_LABELS = { asia: '亚洲服', hmt: '港澳台服', eu: '欧洲服', na: '美洲服' };

function storedUidFor(profile, roleId) {
    const uid = String(roleId ?? '').trim();
    if (!NUMERIC_UID.test(uid)) throw new Error('请检查角色 UID。');
    if (profile?.id === 'global') {
        if (!GLOBAL_REGIONS.includes(profile.region)) throw new Error('无法识别国际服区服。');
        return profile.region + ' ' + uid;
    }
    return uid;
}

function parseStoredUid(value) {
    const uid = String(value ?? '');
    const global = GLOBAL_UID.exec(uid);
    if (global) return { kind: 'global', region: global[1], roleId: global[2], rawUid: global[2] };
    if (NUMERIC_UID.test(uid)) return { kind: 'cn', region: 'cn', roleId: uid, rawUid: uid };
    return null;
}

function isValidStoredUid(value) {
    return Boolean(parseStoredUid(value));
}

function displayUid(value) {
    const parsed = parseStoredUid(value);
    if (!parsed) return String(value ?? '');
    if (parsed.kind !== 'global') return parsed.rawUid;
    return REGION_LABELS[parsed.region] + ' · ' + parsed.rawUid;
}

module.exports = {
    GLOBAL_REGIONS, REGION_LABELS,
    storedUidFor, parseStoredUid, isValidStoredUid, displayUid
};
