document.addEventListener('DOMContentLoaded', () => {
    const api = window.electronAPI;
    document.getElementById('minimize').addEventListener('click', api.minimizeWindow);
    document.getElementById('maximize').addEventListener('click', api.maximizeWindow);
    document.getElementById('close').addEventListener('click', api.closeWindow);

    const pages = createRouteOutlet(document.getElementById('content'));
    const tabs = [...document.querySelectorAll('.tab[data-page]')];
    function openPage(page) {
        tabs.forEach(tab => tab.classList.toggle('active', tab.dataset.page === page));
        pages.open(page);
    }

    tabs.forEach(tab => {
        tab.addEventListener('click', () => openPage(tab.dataset.page));
    });
    document.getElementById('app-update-indicator').addEventListener('click', () => openPage('settings'));
    AppUpdate.start();
    openPage('home');
});
