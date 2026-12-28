window.gachaSilverInit = function (root, signal) {
    const analysis = createGachaAnalysis(root, signal, 'silver');
    const poolVisibility = createPoolVisibility(root,
        root.closest('[data-route="gameTools"]').querySelector('#hidePoolsModal'), 'silver_hidden_pools');
    const regionLabels = { asia: '亚洲服', hmt: '港澳台服', eu: '欧洲服', na: '美洲服' };
    function formatUid(value) {
        const match = /^(asia|hmt|eu|na) (\d{1,24})$/.exec(value);
        return match ? regionLabels[match[1]] + ' · ' + match[2] : value;
    }
    let revision = 0;
    async function load(uid) {
        const current = ++revision;
        const rows = uid ? await window.electronAPI.invoke('get-silver-records', uid) : [];
        if (signal.aborted || current !== revision) return;
        analysis.setRecords(rows, []);
        poolVisibility.apply();
    }
    const menu = createGachaPlayerMenu(root, signal, {
        uids: 'get-silver-uids', table: 'silver_gacha', onSelect: load,
        formatUid
    });
    async function reload(result) {
        const selected = await menu.load(result?.uid || root.querySelector('.selected-display').dataset.value);
        if (!signal.aborted) await load(selected);
    }

    const consentModal = root.querySelector('#silver-consent-modal');
    let consentPending = null;

    function askTokenConsent() {
        if (!consentModal) return Promise.resolve(false);
        if (consentPending) return consentPending;
        consentPending = new Promise(resolve => {
            const accept = consentModal.querySelector('#silver-consent-accept');
            const reject = consentModal.querySelector('#silver-consent-reject');
            const close = consentModal.querySelector('#silver-consent-close');
            const controller = new AbortController();
            const previousFocus = document.activeElement;
            let settled = false;

            function cleanup() {
                controller.abort();
                signal.removeEventListener('abort', onAbort);
            }

            function finish(accepted) {
                if (settled) return;
                settled = true;
                cleanup();
                if (!signal.aborted) {
                    closeModal(consentModal);
                    if (previousFocus && typeof previousFocus.focus === 'function' && previousFocus.isConnected) {
                        previousFocus.focus({ preventScroll: true });
                    }
                }
                consentPending = null;
                resolve(accepted);
                if (!accepted && !signal.aborted) {
                    animationMessage(false, '未同意使用客户端令牌，本次不会读取破幕记录。');
                }
            }

            function onAbort() {
                if (settled) return;
                settled = true;
                controller.abort();
                consentPending = null;
                resolve(false);
            }

            const options = { signal: controller.signal };
            accept.addEventListener('click', async () => {
                accept.disabled = true;
                reject.disabled = true;
                try {
                    const saved = await window.electronAPI.invoke('accept-silver-token-consent');
                    if (!saved) throw new Error('consent not saved');
                    finish(true);
                } catch (error) {
                    console.error('保存白银之城令牌授权失败:', error);
                    if (settled) return;
                    accept.disabled = false;
                    reject.disabled = false;
                    animationMessage(false, '保存授权选择失败，请重试。');
                }
            }, options);
            reject.addEventListener('click', () => finish(false), options);
            close.addEventListener('click', () => finish(false), options);
            consentModal.addEventListener('keydown', event => {
                if (event.key === 'Escape') {
                    event.preventDefault();
                    finish(false);
                    return;
                }
                if (event.key !== 'Tab') return;
                const items = [...consentModal.querySelectorAll('button:not(:disabled), [href], input:not(:disabled)')];
                if (!items.length) return;
                const first = items[0];
                const last = items.at(-1);
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus();
                }
            }, options);
            signal.addEventListener('abort', onAbort, { once: true });
            accept.disabled = false;
            reject.disabled = false;
            openModal(consentModal);
            accept.focus({ preventScroll: true });
        });
        return consentPending;
    }

    async function ensureTokenConsent() {
        let accepted = false;
        try {
            accepted = await window.electronAPI.invoke('get-silver-token-consent');
        } catch (error) {
            console.error('读取白银之城令牌授权状态失败:', error);
            animationMessage(false, '检查授权状态失败，请重试。');
            return false;
        }
        if (signal.aborted) return false;
        if (accepted === true) return true;
        return askTokenConsent();
    }

    const trigger = root.querySelector('#settings-btn');
    const settings = mountGachaSettings(root, signal, 'silver', { poolVisibility, transfer });
    const guide = createSilverGuide(root, signal, transfer);
    mountGachaRefresh(root, signal, 'fetchSilverRecords', reload, {
        async beforeRefresh(selected) {
            const channel = await guide.choose(selected);
            if (!channel || signal.aborted) return false;
            if (channel === 'bili') {
                const result = await guide.capture();
                if (result?.success) {
                    await reload(result);
                    if (!signal.aborted) animationMessage(!result.partial, result.message);
                } else if (result?.message && !signal.aborted) {
                    animationMessage(false, result.message);
                }
                return false;
            }
            return await ensureTokenConsent() && channel;
        }
    });
    async function transfer(importing, biliUid) {
        const uid = root.querySelector('.selected-display').dataset.value;
        if (importing && biliUid === undefined && root.dataset.gachaRegion === 'bili') return guide.importJson();
        if (!importing && !uid) return animationMessage(false, '请先选择有破幕记录的账号。');
        trigger.disabled = true;
        try {
            const result = importing
                ? await window.electronAPI.invoke('import-silver-records', biliUid ?? uid,
                    biliUid !== undefined ? 'bili' : undefined)
                : await window.electronAPI.invoke('export-silver-records', uid);
            if (!result || signal.aborted) return;
            if (importing && result.success) await reload(result);
            if (!signal.aborted) animationMessage(result.success, result.message);
        } catch {
            if (!signal.aborted) animationMessage(false, importing ? '导入破幕记录失败。' : '导出破幕记录失败。');
        } finally {
            trigger.disabled = false;
        }
    }
};
