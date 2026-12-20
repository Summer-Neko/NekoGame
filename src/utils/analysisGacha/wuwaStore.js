// The API has no draw ID. Count identical items within a second instead of
// treating the latest local timestamp as a complete synchronization boundary.
function saveWuwaPool(db, uid, pool, records) {
    if (!/^\d+$/.test(String(uid)) || !pool || !Array.isArray(records)) throw Error('唤取记录缺少账号或卡池');
    if (!records.length) return 0;
    const times = new Map();
    for (const row of records) {
        if (!row?.name || !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(row.time) || ![3,4,5].includes(Number(row.qualityLevel)))
            throw Error('唤取数据不完整，已保留原记录');
        if (!times.has(row.time)) times.set(row.time, []);
        times.get(row.time).push(row);
    }
    const key = (id,name) => id && String(id) !== '0' ? 'id:'+id : 'name:'+name;
    return db.transaction(() => {
        const get = db.prepare(`SELECT id,resource_id,name,draw_order FROM gacha_logs
            WHERE player_id=? AND card_pool_type=? AND timestamp=? ORDER BY draw_order ASC,id DESC`);
        const insert = db.prepare(`INSERT INTO gacha_logs
            (player_id,card_pool_type,resource_id,quality_level,resource_type,name,count,timestamp,draw_order)
            VALUES (?,?,?,?,?,?,?,?,?)`);
        const position = db.prepare('UPDATE gacha_logs SET draw_order=? WHERE id=?');
        let added = 0;
        for (const time of [...times.keys()].sort()) {
            const stored = get.all(String(uid),pool,time);
            const batch = times.get(time);
            const known = new Map();
            for (const row of stored) {
                const id = key(row.resource_id,row.name);
                if (!known.has(id)) known.set(id,[]);
                known.get(id).push(row);
            }
            // The service returns newest first. Preserve legacy insertion order for exports.
            const matches = batch.map(row => known.get(key(row.resourceId,row.name))?.shift());
            const complete = stored.length === matches.filter(Boolean).length;
            for (let i = batch.length - 1; i >= 0; i--) {
                const item = batch[i];
                const old = matches[i];
                if (old) {
                    if (complete && old.draw_order !== i) position.run(i,old.id);
                    continue;
                }
                insert.run(String(uid),pool,item.resourceId == null ? null : String(item.resourceId),
                    Number(item.qualityLevel),item.resourceType ?? '',item.name,item.count ?? 1,time,i);
                added++;
            }
        }
        return added;
    }).immediate();
}

module.exports = {saveWuwaPool};
