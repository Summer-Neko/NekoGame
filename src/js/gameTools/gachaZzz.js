window.gachaZzzInit = function (root, signal) {
    const byId = id => root.querySelector("#" + id);
    const toolsPage = root.closest('[data-route="gameTools"]');
    const sharedDialog = id => toolsPage.querySelector("#" + id);
    const poolVisibility = createPoolVisibility(root, sharedDialog('hidePoolsModal'), 'zzz_hidden_pools');
    const analysis = createGachaAnalysis(root, signal, 'zzz');
    const playerMenu = createGachaPlayerMenu(root, signal, {
        uids: 'get-zzz-player-uids',
        lastUid: 'get-last-zzz-uid',
        table: 'zzz_gacha',
        onSelect: loadGachaRecords
    });
    const loadPlayerUIDs = playerMenu.load;

    let recordsRequest = 0;
    async function loadGachaRecords(uid) {
        const request = ++recordsRequest;
        const display = byId('record-display');
        display.setAttribute('aria-busy', 'true');
        try {
            const filtered = uid ? await window.electronAPI.invoke('get-zzz-gacha-records', uid) : [];
            if (signal.aborted || request !== recordsRequest) return;
            const language = filtered[0]?.lang || 'zh-cn';
            const commonItems = filtered.length
                ? await window.electronAPI.invoke('get-common-items', 'zzz', language)
                : [];
            if (signal.aborted || request !== recordsRequest) return;
            analysis.setRecords(filtered, commonItems);
            poolVisibility.apply();
        } finally {
            if (request === recordsRequest) display.removeAttribute('aria-busy');
        }
    }

    function gachaZzzInit() {
        mountGachaSettings(root, signal, 'zzz', { poolVisibility, loadGachaRecords, openDeleteByTimeModal });
        mountGachaRefresh(root, signal, 'fetchZzzGachaData', async (result) => {
            const preferredUid = result?.uid || (result && root.querySelector('.selected-display').dataset.value)
                || await window.electronAPI.invoke('get-last-zzz-uid');
            if (signal.aborted) return;
            const selected = await loadPlayerUIDs(preferredUid);
            if (!signal.aborted) await loadGachaRecords(selected);
        });
    }

    async function openDeleteByTimeModal() {
      const modal = sharedDialog('deleteByTimeModal');
      const closeBtn = sharedDialog('closeDeleteByTimeModal');
      const cancelBtn = sharedDialog('cancelDeleteByTime');
      const confirmBtn = sharedDialog('confirmDeleteByTime');

      const uid = root.querySelector('.selected-display').dataset.value;
      if (!uid || uid === '请先刷新数据') {
        animationMessage(false, '请先选择 UID 并刷新数据后再使用该功能');
        return;
      }

      // 拉取记录并过滤当前 uid
      const all = await window.electronAPI.invoke('get-zzz-gacha-records', uid);
      const records = all.filter(r => r.uid === uid);

      // UI 填充
      sharedDialog('deleteByTimeUidText').textContent = uid;
      sharedDialog('deleteByTimeTotalText').textContent = records.length;

      // 计算最早/最晚
      const times = records.map(parseRecordTime).filter(Boolean).sort((a,b)=>a-b);
      if (!times.length) {
        sharedDialog('deleteByTimeRangeText').textContent = '无法解析记录时间（请检查记录的时间字段）';
      } else {
        const minT = times[0];
        const maxT = times[times.length - 1];
        sharedDialog('deleteByTimeRangeText').textContent =
          `${minT.toLocaleString()}  ~  ${maxT.toLocaleString()}`;

        // 默认填满范围
        const startInput = sharedDialog('deleteStartTime');
        const endInput = sharedDialog('deleteEndTime');
        startInput.value = toDatetimeLocalValue(minT);
        endInput.value = toDatetimeLocalValue(maxT);

        // 限制可选范围（防止选到范围外）
        startInput.min = toDatetimeLocalValue(minT);
        startInput.max = toDatetimeLocalValue(maxT);
        endInput.min = toDatetimeLocalValue(minT);
        endInput.max = toDatetimeLocalValue(maxT);
      }

      // 打开 modal
      openModal(modal);

      const close = () => closeModal(modal);
      closeBtn.onclick = close;
      cancelBtn.onclick = close;

      confirmBtn.onclick = async () => {
        const startStr = sharedDialog('deleteStartTime').value;
        const endStr = sharedDialog('deleteEndTime').value;

        if (!startStr || !endStr) {
          animationMessage(false, '请选择起始时间与结束时间');
          return;
        }

        const start = new Date(startStr);
        const end = new Date(endStr);
        start.setSeconds(0, 0);
        end.setSeconds(59, 999);
        if (isNaN(start.getTime()) || isNaN(end.getTime())) {
          animationMessage(false, '时间格式无效');
          return;
        }
        if (start > end) {
          animationMessage(false, '起始时间不能晚于结束时间');
          return;
        }

        const preview = await window.electronAPI.invoke('count-gacha-records-by-time', {
          uid,
          start: start.toISOString(),
          end: end.toISOString(),
          table: 'zzz_gacha',
        });

        const first = await confirmAction(
          `确定要删除 UID:${uid} 在该时间范围内的抽卡记录吗？\n` +
          `${start.toLocaleString()} ~ ${end.toLocaleString()}\n` +
          `预计删除：${preview.count} 条`
        );
        if (!first) return;
        const second = await confirmAction('再次确认：此操作不可撤销，仍要继续删除吗？');
        if (!second) return;

        try {
            const res = await window.electronAPI.invoke('delete-gacha-records-by-time', {
              uid,
              start: start.toISOString(),
              end: end.toISOString(),
              table: 'zzz_gacha',
            });

            animationMessage(res.success, res.message);
            if (res.success) {
              await loadGachaRecords(uid);

            }
        } catch (err) {
          animationMessage(false, `删除失败: ${err.message}`);
        }
      };
    }

    // 暴露初始化函数

    return gachaZzzInit();
};
