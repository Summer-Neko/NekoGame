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
    }, 300);
    closeTimers.set(modal, timeout);
}
