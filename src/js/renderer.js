document.addEventListener('DOMContentLoaded', async () => {
    await uiPreferences.ready;
    const api = window.electronAPI;
    document.getElementById('minimize').addEventListener('click', api.minimizeWindow);
    document.getElementById('maximize').addEventListener('click', api.maximizeWindow);
    document.getElementById('close').addEventListener('click', api.closeWindow);

    const pages = createRouteOutlet(document.getElementById('content'));
    const tabs = [...document.querySelectorAll('.tab[data-page]')];
    const rail = document.querySelector('.sidebar');
    const toggle = document.getElementById('rail-toggle');
    toggle.onclick = () => {
        const expanded = rail.classList.toggle('expanded');
        toggle.setAttribute('aria-expanded', String(expanded));
        toggle.title = expanded ? '收起导航' : '展开导航';
        toggle.setAttribute('aria-label', toggle.title);
    };
    function openPage(page, context) {
        tabs.forEach((tab, index) => {
            const current = tab.dataset.page === page;
            tab.classList.toggle('active', current);
            tab.querySelector('button').setAttribute('aria-current', current ? 'page' : 'false');
            if (current) rail.style.setProperty('--current', index);
        });
        pages.open(page, null, context);
    }

    tabs.forEach(tab => {
        tab.addEventListener('click', () => openPage(tab.dataset.page));
    });
    window.addEventListener('open-analysis', event => openPage('gameTools', { tool: event.detail }));
    AppUpdate.start();
    api.on('tray-idle-check', (_, generation) => {
        const modal = [...document.querySelectorAll('.modal, [role=dialog]')].some(el => el.getClientRects().length);
        const busy = modal || Companion.busy() || !!document.querySelector('dialog[open], [aria-busy=true], #settings-btn:disabled, [data-closing]');
        api.send('tray-idle-result', {
            generation, busy,
            page: document.querySelector('.page-view')?.dataset.route,
            tool: document.querySelector('.tool-view')?.dataset.route,
            game: document.querySelector('#recent-games [aria-pressed=true]')?.dataset.id || 'wall'
        });
    });
    const params = new URLSearchParams(location.search);
    const page = tabs.find(tab => tab.dataset.page === params.get('page'))?.dataset.page || 'home';
    openPage(page, { tool: params.get('tool'), game: params.get('game') });
});
