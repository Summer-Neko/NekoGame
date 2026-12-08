window.gachaGenshinInit = function (root, signal) {
    const byId = id => root.querySelector("#" + id);
    const toolsPage = root.closest('[data-route="gameTools"]');
    const sharedDialog = id => toolsPage.querySelector("#" + id);
    const poolVisibility = createPoolVisibility(root, sharedDialog('hidePoolsModal'), 'genshin_hidden_pools');
    const analysis = createGachaAnalysis(root, signal, 'genshin');
    const playerMenu = createGachaPlayerMenu(root, signal, {
        uids: 'get-genshin-player-uids',
        lastUid: 'get-last-genshin-uid',
        table: 'genshin_gacha',
        onSelect: loadGachaRecords
    });
    const loadPlayerUIDs = playerMenu.load;

    let recordsRequest = 0;
    async function loadGachaRecords(uid) {
        const request = ++recordsRequest;
        const display = byId('record-display');
        display.setAttribute('aria-busy', 'true');
        try {
            const records = uid ? await window.electronAPI.invoke('get-genshin-gacha-records') : [];
            if (signal.aborted || request !== recordsRequest) return;
            const filtered = records.filter(record => String(record.uid) === String(uid));
            const language = filtered[0]?.lang || 'zh-cn';
            const commonItems = filtered.length
                ? await window.electronAPI.invoke('get-common-items', 'genshin', language)
                : [];
            if (signal.aborted || request !== recordsRequest) return;
            analysis.setRecords(filtered, commonItems);
            poolVisibility.apply();
        } finally {
            if (request === recordsRequest) display.removeAttribute('aria-busy');
        }
    }

    async function gachaGenshinInit() {
        const lastUid = await window.electronAPI.invoke('get-last-genshin-uid');
        const selected = await loadPlayerUIDs(lastUid);
        await loadGachaRecords(selected);
        if (signal.aborted) return;
        initSettingsMenu();
        byId('refresh-data').addEventListener('click', async () => {
            const refreshButton = byId('refresh-data');
            refreshButton.disabled = true;
            refreshButton.setAttribute('aria-busy', 'true');
            refreshButton.innerText = '请等待...';
            try {
                // 禁用按钮，防止重复点击
                const result = await window.electronAPI.invoke('fetchGenshinGachaData');
                animationMessage(result.success, result.message);
                if (result.success) {
                    const lastUid = await window.electronAPI.invoke('get-last-genshin-uid');
                    await loadPlayerUIDs(lastUid); // 更新下拉列表，把新 UID 加进去并选中
                    await loadGachaRecords(lastUid); // 真正加载这个新 UID 的数据

                }
            }catch (error) {
                console.error('发生错误:', error); // 捕获并输出异常
            } finally {
                refreshButton.innerText = '刷新数据';
                refreshButton.disabled = false;
                refreshButton.removeAttribute('aria-busy');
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
          const result = await window.electronAPI.invoke('clear-genshin-url-cache');
          // 兼容你常用返回：{success, message}
          if (result?.success !== undefined) animationMessage(result.success, result.message);
          else animationMessage(true, '已清除 URL 缓存文件');
        } catch (err) {
          animationMessage(false, `清除失败\n${err.message}`);
        }
      });

      // 导出数据
      byId('exportGenshin').addEventListener('click', async () => {
          closeMenu();
          await handleExport('Genshin', 'get-genshin-player-uids', 'export-genshin-data');
      });

      // 导入数据
      byId('importGenshin').addEventListener('click', async () => {
            closeMenu();
            byId('importGenshin').disabled = true;
            byId('importGenshin').setAttribute('aria-busy', 'true');
            byId('importGenshin').innerText = '请等待...';
            try {
                const result = await window.electronAPI.invoke('import-genshin-data');
                animationMessage(result.success, result.message);
            } catch (error) {
                console.error('导入数据时发生错误:', error);
                animationMessage(result.success, `导入失败\n${result.message}`);
            } finally {
                byId('importGenshin').disabled = false;
                byId('importGenshin').removeAttribute('aria-busy');
                byId('importGenshin').innerText = '导入数据';
            }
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

      // 拉取记录并过滤当前 uid
      const all = await window.electronAPI.invoke('get-genshin-gacha-records');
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
      modal.style.display = 'flex';

      const close = () => (modal.style.display = 'none');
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
      table: 'genshin_gacha',
    });

        const first = confirm(
          `确定要删除 UID:${uid} 在该时间范围内的抽卡记录吗？\n` +
          `${start.toLocaleString()} ~ ${end.toLocaleString()}\n` +
          `预计删除：${preview.count} 条`
        );
        if (!first) return;
        const second = confirm('再次确认：此操作不可撤销，仍要继续删除吗？');
        if (!second) return;

        try {
            const res = await window.electronAPI.invoke('delete-gacha-records-by-time', {
              uid,
              start: start.toISOString(),
              end: end.toISOString(),
              table: 'genshin_gacha',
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

    return gachaGenshinInit();
};
