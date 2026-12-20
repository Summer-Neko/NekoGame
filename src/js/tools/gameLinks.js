// Custom display names are secondary to the actual program.
function analysisTool(game) {
    const names = [
        ['gachaGenshin', /^(YuanShen|GenshinImpact)\.exe$/i, /^(原神|Genshin Impact)$/i],
        ['gachaZzz', /^ZenlessZoneZero\.exe$/i, /^(绝区零|絕區零|Zenless Zone Zero)$/i],
        ['gachaStarRail', /^StarRail\.exe$/i, /^(?:崩[坏壞][：:]?\s*)?(?:星穹[铁鐵]道|崩[铁鐵])$|^Honkai:? Star Rail$/i],
        ['gachaWuwa', /^(Wuthering Waves|Client-Win64-Shipping)\.exe$/i, /^(鸣潮|鳴潮|Wuthering Waves)$/i],
        ['gachaSilver', /^SilverPalace(?:Client|-Win64-Shipping)?\.exe$/i, /^(白银之城|白銀之城|Silver Palace)$/i]
    ];
    const exe = String(game.path || '').trim().replaceAll('"','').split(/[\\/]/).pop();
    return (names.find(([,file]) => file.test(exe)) ||
        names.find(([,file]) => file.test(game.processName || '')) ||
        names.find(([, ,title]) => title.test(game.name?.trim())))?.[0];
}
