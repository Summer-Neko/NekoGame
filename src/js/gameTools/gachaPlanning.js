window.gachaPlanningInit = function (root, signal) {
  async function renderGameCards() {
    const games = [
      {
        name: "原神",
        key: "genshin",
        repo: "genshin.json",
        currencyName: "原石",
        uidMethod: "get-genshin-player-uids",
        lastUidMethod: "get-last-genshin-uid",
        recordMethod: "get-genshin-gacha-records",
      },
      {
        name: "崩坏：星穹铁道",
        key: "starRail",
        repo: "starRail.json",
        currencyName: "星琼",
        uidMethod: "get-starRail-player-uids",
        lastUidMethod: "get-last-starRail-uid",
        recordMethod: "get-starRail-gacha-records",
      },
      {
        name: "鸣潮",
        key: "wuWa",
        repo: "wuWa.json",
        currencyName: "星声",
        uidMethod: "get-player-uids",
        lastUidMethod: "get-last-query-uid",
        recordMethod: "get-gacha-records",
      },
      {
        name: "绝区零",
        key: "zzz",
        repo: "ZZZ.json",
        currencyName: "菲林",
        uidMethod: "get-zzz-player-uids",
        lastUidMethod: "get-last-zzz-uid",
        recordMethod: "get-zzz-gacha-records",
      },
    ];

    const container = root.querySelector("#game-card-container");
    container.innerHTML = "";

    await Promise.all(games.map(async game => {
      const card = document.createElement("div");
      card.className = "game-card";
      card.innerHTML = `
        <div class="game-card-layout">
          <div class="details-info">
            <h2 class="game-title">${game.name}</h2>
            <div class="controls">
              <p class="game-version"><strong>版本:</strong> 加载中...</p>
              <p class="game-time"><strong>持续时间:</strong> 加载中...</p>
              <label for="uid-select-${game.repo}"><strong>当前 UID:</strong> </label>
              <select id="uid-select-${game.repo}" class="custom-select"></select>
              <p class="game-avg-character-up"><strong>平均角色 UP:</strong> 加载中...</p>
              <p class="game-avg-weapon-up"><strong>平均武器 UP:</strong> 加载中...</p>
              <label for="version-select-${game.repo}"><strong>当前版本:</strong></label>
              <select id="version-select-${game.repo}" class="custom-select"></select>
            </div>
            <p class="game-data-source"><a href="#" target="_blank" hidden></a></p>
          </div>
          <div class="details-chart">
             <div class="controls">
              <span class="highlight"><p class="game-currency"><strong>预计 ${game.currencyName}:</strong> 加载中...</p></span>
              <span class="highlight1"><p class="game-draws"><strong>抽数:</strong> 加载中...</p></span>
              <span class="highlight"><p class="game-currency-s"><strong>预计 ${game.currencyName}:</strong> 加载中...</p></span>
              <span class="highlight1"><p class="game-draws-s"><strong>抽数:</strong> 加载中...</p></span>
              <span class="highlight"><p class="game-currency-l"><strong>预计 ${game.currencyName}:</strong> 加载中...</p></span>
              <span class="highlight1"><p class="game-draws-l"><strong>抽数:</strong> 加载中...</p></span>
            </div>
            <div class="chart-surface chart-surface--planning"></div>
          </div>
        </div>
      `;
      container.appendChild(card);
      card.setAttribute('aria-busy', 'true');
      mountSelects(card, signal);

      try {
        const [data, uids, lastUid] = await Promise.all([
          window.electronAPI.invoke('get-game-data', game.repo),
          window.electronAPI.invoke(game.uidMethod),
          window.electronAPI.invoke(game.lastUidMethod)
        ]);
        if (signal.aborted) return;
        const uidSelect = card.querySelector('[id^="uid-select-"]');
        const versionSelect = card.querySelector('[id^="version-select-"]');
        const chart = card.querySelector('.chart-surface');
        const versions = Object.keys(data?.history ?? {});

        uidSelect.replaceChildren(...uids.map(uid => new Option(uid, uid)));
        if (!uids.length) {
          uidSelect.add(new Option('暂无 UID', ''));
          uidSelect.disabled = true;
        } else if (uids.some(uid => String(uid) === String(lastUid))) {
          uidSelect.value = lastUid;
        }
        versionSelect.replaceChildren(...versions.map(version => new Option(version, version)));
        if (!versions.length) {
          versionSelect.add(new Option('暂无版本', ''));
          versionSelect.disabled = true;
        }

        function displayVersion() {
          const version = versionSelect.value;
          const info = data?.history?.[version];
          card.querySelector('.game-version').textContent = version ? '版本 ' + version : '暂无版本数据';
          card.querySelector('.game-time').textContent = info ? info.start_date + ' – ' + info.end_date : '—';
          for (const [suffix, type, field] of [['', '免费', 'currency'], ['-s', '月卡', 'currencyS'], ['-l', '大月卡', 'currencyL']]) {
            const value = info?.[field];
            card.querySelector('.game-currency' + suffix).textContent = type + ' ' + game.currencyName + ' ' + (value ?? '—');
            card.querySelector('.game-draws' + suffix).textContent = value == null ? '—' : (Number(value) / 160).toFixed(1) + ' 抽';
          }
          const source = card.querySelector('.game-data-source a');
          source.hidden = !info?.source_url;
          if (info?.source_url) source.href = info.source_url;
          source.textContent = '查看数据来源';
          renderChart(chart, info?.sources);
        }

        let revision = 0;
        async function displayUid() {
          const current = ++revision;
          try {
            const records = uidSelect.value ? await loadUidRecords(uidSelect.value, game) : [];
            const items = records.length
              ? await window.electronAPI.invoke('get-common-items', game.key, records[0].lang || 'zh-cn')
              : [];
            if (!signal.aborted && current === revision) {
              updateCardWithPoolAverages(card, categorizeRecords(records), game.name, items);
            }
          } catch (error) {
            console.error('读取抽卡规划账号统计失败:', error);
          }
        }

        versionSelect.addEventListener('change', displayVersion);
        uidSelect.addEventListener('change', displayUid);
        displayVersion();
        await displayUid();
      } catch (error) {
        if (!signal.aborted) {
          card.querySelector('.game-version').textContent = '版本数据加载失败';
          renderChart(card.querySelector('.chart-surface'));
          console.error('读取抽卡规划失败:', error);
        }
      } finally {
        card.removeAttribute('aria-busy');
      }
    }));
  }

  function updateCardWithPoolAverages(card, categorizedRecords, gameName, commonItems) {
    const CHARACTER_POOLS = ["角色活动跃迁", "角色活动唤取", "角色活动祈愿", "独家频段"];
    const WEAPON_POOLS = ["光锥活动跃迁", "武器活动祈愿", "音擎频段", "武器活动唤取"];

    const characterPools = CHARACTER_POOLS.filter(pool => Array.isArray(categorizedRecords[pool]));
    const weaponPools = WEAPON_POOLS.filter(pool => Array.isArray(categorizedRecords[pool]));

    const characterUpElement = card.querySelector(".game-avg-character-up");
    const weaponUpElement = card.querySelector(".game-avg-weapon-up");

    if (!characterUpElement || !weaponUpElement) {
      console.error("Missing required DOM elements in card:", card);
      return;
    }

    if (gameName === "绝区零") {
      // 绝区零的特殊处理
      characterUpElement.innerText = characterPools.length
        ? `平均角色UP: ${
            characterPools[0] && typeof calculateUpAverageZzz(categorizedRecords[characterPools[0]], commonItems) === "number"
              ? calculateUpAverageZzz(categorizedRecords[characterPools[0]], commonItems).toFixed(2)
              : "--"
          }`
        : "平均角色UP: --";

      weaponUpElement.innerText = weaponPools.length
        ? `平均武器UP: ${
            weaponPools[0] && typeof calculateUpAverageZzz(categorizedRecords[weaponPools[0]], commonItems) === "number"
              ? calculateUpAverageZzz(categorizedRecords[weaponPools[0]], commonItems).toFixed(2)
              : "--"
          }`
        : "平均武器UP: --";
    } else {
      characterUpElement.innerText = characterPools.length
        ? `平均角色UP: ${
            characterPools[0] && typeof calculateUpAverage(categorizedRecords[characterPools[0]], commonItems) === "number"
              ? calculateUpAverage(categorizedRecords[characterPools[0]], commonItems).toFixed(2)
              : "--"
          }`
        : "平均角色UP: --";

      weaponUpElement.innerText = weaponPools.length
        ? `平均武器UP: ${
            weaponPools[0] && typeof calculateUpAverage(categorizedRecords[weaponPools[0]], commonItems) === "number"
              ? calculateUpAverage(categorizedRecords[weaponPools[0]], commonItems).toFixed(2)
              : "--"
          }`
        : "平均武器UP: --";
    }
  }


  async function loadUidRecords(uid, game) {
    const records = await window.electronAPI.invoke(game.recordMethod);
    // 根据游戏类型选择过滤字段
    const idField = game.name === "鸣潮" ? "player_id" : "uid";
    return records.filter(record => String(record[idField]) === String(uid));
  }


  function renderChart(container, sources = {}) {
    const entries = Object.entries(sources || {}).filter(([, value]) => Number(value) > 0)
      .sort((a, b) => Number(b[1]) - Number(a[1]));
    NekoCharts.donut(container, entries, {
      label: '资源来源合计',
      format: value => Number(value).toLocaleString('zh-CN')
    });
  }

  root.addEventListener('click', event => {
    const link = event.target.closest('a[target="_blank"]');
    if (!link) return;
    event.preventDefault();
    if (/^https?:/i.test(link.href)) window.electronAPI.openExternal(link.href);
  });
  return renderGameCards();
};
