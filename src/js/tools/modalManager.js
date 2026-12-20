const closeTimers = new WeakMap();

function openModal(modal) {
    clearTimeout(closeTimers.get(modal));
    closeTimers.delete(modal);
    modal.style.display = 'flex';
    modal.classList.remove('fade-out');
    modal.classList.add('fade-in');
}

function closeModal(modal) {
    clearTimeout(closeTimers.get(modal));
    modal.classList.remove('fade-in');
    modal.classList.add('fade-out');
    const timeout = setTimeout(() => {
        modal.style.display = 'none';
        modal.classList.remove('fade-out');
        closeTimers.delete(modal);
    }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 155);
    closeTimers.set(modal, timeout);
}

function dismissDialog(dialog, value = '') {
    if (!dialog.open || dialog.hasAttribute('data-closing')) return;
    dialog.dataset.closing = '';
    const finish = () => {
        if (dialog.open) dialog.close(value);
        delete dialog.dataset.closing;
    };
    const motion = dialog.getAnimations().find(a => a.animationName === 'panel-depart');
    if (motion) motion.finished.then(finish, finish);
    else finish();
}

// Keep the native focus trap and backdrop until the exit motion ends.
document.addEventListener('cancel', event => {
    if (!(event.target instanceof HTMLDialogElement) || event.defaultPrevented || event.target.dataset.locked) return;
    event.preventDefault();
    dismissDialog(event.target);
}, true);
document.addEventListener('submit', event => {
    if (event.target.method !== 'dialog' || event.defaultPrevented) return;
    event.preventDefault();
    dismissDialog(event.target.closest('dialog'), event.submitter?.value);
});

function confirmAction(message, title = '删除抽卡记录', action = '确认删除') {
    const dialog = document.createElement('dialog');
    dialog.className = 'neko-dialog confirm-action';
    dialog.innerHTML = '<form method="dialog"><h2></h2><p></p><footer><button autofocus value="cancel">取消</button><button value="confirm"></button></footer></form>';
    dialog.querySelector('h2').textContent = title;
    dialog.setAttribute('aria-label', title);
    dialog.querySelector('p').textContent = message;
    dialog.querySelector('[value=confirm]').textContent = action;
    document.body.append(dialog);
    return new Promise(resolve => {
        dialog.onclose = () => {
            dialog.remove();
            resolve(dialog.returnValue === 'confirm');
        };
        dialog.showModal();
    });
}

function closePanelWindow(close) {
    if (document.body.hasAttribute('data-closing')) return;
    document.body.dataset.closing = '';
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return close();
    document.body.animate([{opacity:1}, {opacity:0, scale:.97}], {duration:145, fill:'forwards'}).finished.then(close, close);
}
