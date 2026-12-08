window.gachaWuwaInit = function (root, signal) {
    const byId = id => root.querySelector("#" + id);
    const toolsPage = root.closest('[data-route="gameTools"]');
    const sharedDialog = id => toolsPage.querySelector("#" + id);
    const poolVisibility = createPoolVisibility(root, sharedDialog('hidePoolsModal'), 'wuwa_hidden_pools');
    const analysis = createGachaAnalysis(root, signal, 'wuWa');
    const playerMenu = createGachaPlayerMenu(root, signal, {
        uids: 'get-player-uids',
        lastUid: 'get-last-query-uid',
        table: 'gacha_logs',
        onSelect: loadGachaRecords
    });
    const loadPlayerUIDs = playerMenu.load;

    let recordsRequest = 0;
    async function loadGachaRecords(uid) {
        const request = ++recordsRequest;
        const display = byId('record-display');
        display.setAttribute('aria-busy', 'true');
        try {
            const records = uid ? await window.electronAPI.invoke('get-gacha-records') : [];
            if (signal.aborted || request !== recordsRequest) return;
            const filtered = records.filter(record => String(record.player_id) === String(uid));
            const language = filtered[0]?.lang || 'zh-cn';
            const commonItems = filtered.length
                ? await window.electronAPI.invoke('get-common-items', 'wuWa', language)
                : [];
            if (signal.aborted || request !== recordsRequest) return;
            analysis.setRecords(filtered, commonItems);
            poolVisibility.apply();
        } finally {
            if (request === recordsRequest) display.removeAttribute('aria-busy');
        }
    }

    async function gachaWuwaInit() {
        const lastUid = await window.electronAPI.invoke('get-last-query-uid');
        const selected = await loadPlayerUIDs(lastUid);
        await loadGachaRecords(selected);
        if (signal.aborted) return;
        initSettingsMenu();
        byId('refresh-data').addEventListener('click', async () => {
            const refreshButton = byId('refresh-data');
            // 禁用按钮，防止重复点击
            refreshButton.disabled = true;
            refreshButton.setAttribute('aria-busy', 'true');
            refreshButton.innerText = '请等待...';
            try {
                const result = await window.electronAPI.refreshGachaRecords();
                if (result.success) {
                    const current = root.querySelector('.selected-display').dataset.value;
                    const latest = await window.electronAPI.invoke('get-last-query-uid');
                    await loadGachaRecords(await loadPlayerUIDs(current || latest));

                } else {
                    console.error(result.error);
                }
            } catch (error) {
                console.error('发生错误:', error);
            } finally {
                // 无论请求是否成功，启用按钮
                refreshButton.disabled = false;
                refreshButton.removeAttribute('aria-busy');
                refreshButton.innerText = '刷新数据';
            }
        });
    }



    function initSettingsMenu() {
      const btn = byId('settings-btn');
      const menu = byId('settings-menu');

      btn.setAttribute('aria-haspopup', 'menu');
      menu.setAttribute('role', 'menu');
      menu.classList.remove('hidden');
      menu.querySelectorAll('button').forEach(item => item.setAttribute('role', 'menuitem'));
      const dropdown = mountDropdown(btn, menu, signal);
      const closeMenu = () => dropdown.close(true);
      mountGachaCommonItems(root, signal, closeMenu, loadGachaRecords);

      byId('menu-clear-url-cache').addEventListener('click', async () => {
        closeMenu();
        try {
          const result = await window.electronAPI.invoke('clear-wuwa-url-cache');
          // 兼容你常用返回：{success, message}
          if (result?.success !== undefined) animationMessage(result.success, result.message);
          else animationMessage(true, '已清除 URL 缓存文件');
        } catch (err) {
          animationMessage(false, `清除失败\n${err.message}`);
        }
      });

      // 导出数据
      byId('exportWuWa').addEventListener('click', async () => {
          let result = await window.electronAPI.invoke('exportGachaData');
          animationMessage(result.success, result.message);
      });

      // 隐藏卡池
      byId('menu-hide-pools').addEventListener('click', async () => {
        closeMenu();
        poolVisibility.open();
      });
      // 按时间删除抽卡数据
      byId('menu-delete-by-time').addEventListener('click', () => {
        closeMenu();
        openDeleteByTimeModal(); // 新弹窗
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

      // 拉取抽卡记录并过滤当前 uid
      const all = await window.electronAPI.getGachaRecords();
      const records = Array.isArray(all) ? all.filter(r => String(r.player_id) === String(uid)) : [];

      // UI 填充
      sharedDialog('deleteByTimeUidText').textContent = uid;
      sharedDialog('deleteByTimeTotalText').textContent = records.length;

      // 计算最早/最晚
      const times = records.map(parseRecordTime).filter(Boolean).sort((a, b) => a - b);

      const startInput = sharedDialog('deleteStartTime');
      const endInput = sharedDialog('deleteEndTime');

      if (!times.length) {
        sharedDialog('deleteByTimeRangeText').textContent =
          '无法解析记录时间（请检查记录的时间字段）';

        // 避免留着旧值
        startInput.value = '';
        endInput.value = '';
        startInput.min = '';
        startInput.max = '';
        endInput.min = '';
        endInput.max = '';
      } else {
        const minT = times[0];
        const maxT = times[times.length - 1];

        sharedDialog('deleteByTimeRangeText').textContent =
          `${minT.toLocaleString()}  ~  ${maxT.toLocaleString()}`;

        // 默认填满范围
        startInput.value = toDatetimeLocalValue(minT);
        endInput.value = toDatetimeLocalValue(maxT);

        // 限制可选范围
        startInput.min = toDatetimeLocalValue(minT);
        startInput.max = toDatetimeLocalValue(maxT);
        endInput.min = toDatetimeLocalValue(minT);
        endInput.max = toDatetimeLocalValue(maxT);
      }

      // 打开 modal
      modal.style.display = 'flex';

      const close = () => (modal.style.display = 'none');
      closeBtn.onclick = close;
      cancelBtn.onclick = close;

      confirmBtn.onclick = async () => {
        const startStr = startInput.value;
        const endStr = endInput.value;

        if (!startStr || !endStr) {
          animationMessage(false, '请选择起始时间与结束时间');
          return;
        }

        const start = new Date(startStr);
        const end = new Date(endStr);

        // 覆盖整分钟范围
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

        // 预览删除条数
        let previewCount = 0;
        try {
          const preview = await window.electronAPI.invoke('count-gacha-records-by-time', {
            uid,
            start: start.toISOString(),
            end: end.toISOString(),
            table: 'gacha_logs',
          });

          if (!preview?.success) {
            animationMessage(false, preview?.message || '预览失败：无法统计将删除的条数');
            return;
          }
          previewCount = Number(preview.count || 0);
        } catch (e) {
          animationMessage(false, `预览失败: ${e.message}`);
          return;
        }

        if (previewCount <= 0) {
          const goOn = confirm(
            `该时间范围内预计删除 0 条记录。\n` +
            `UID:${uid}\n${start.toLocaleString()} ~ ${end.toLocaleString()}\n` +
            `仍要继续吗？`
          );
          if (!goOn) return;
        } else {
          const first = confirm(
            `确定要删除 UID:${uid} 在该时间范围内的抽卡记录吗？\n` +
            `${start.toLocaleString()} ~ ${end.toLocaleString()}\n` +
            `预计删除：${previewCount} 条`
          );
          if (!first) return;
        }

        const second = confirm('再次确认：鸣潮需要从最新的数据开始删,且此操作不可撤销，仍要继续删除吗？');
        if (!second) return;

        try {
          const res = await window.electronAPI.invoke('delete-gacha-records-by-time', {
            uid,
            start: start.toISOString(),
            end: end.toISOString(),
            table: 'gacha_logs',
          });

          animationMessage(res?.success, res?.message || '删除完成');
          if (res?.success) {
            close();
            await loadGachaRecords(uid);

          }
        } catch (err) {
          animationMessage(false, `删除失败: ${err.message}`);
        }
      };
    }

    // 暴露初始化函数

    return gachaWuwaInit();
};
