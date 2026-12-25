const playerSearch = document.querySelector('[data-player-search]');
if (playerSearch) {
  playerSearch.form.addEventListener('submit', () => {
    playerSearch.value = playerSearch.value.trim();
  });
  playerSearch.addEventListener('input', event => {
    if (event.isComposing || playerSearch.value.trim()) return;
    if (playerSearch.defaultValue || new URLSearchParams(location.search).has('cursor'))
      location.assign(playerSearch.form.action);
  });
}

for (const button of document.querySelectorAll('[data-copy-id]')) {
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.copyId);
      button.textContent = 'Copied';
    } catch {
      button.textContent = 'Copy failed. Select the ID manually.';
    }
    setTimeout(() => { button.textContent = 'Copy'; }, 2500);
  });
}

for (const el of document.querySelectorAll('[data-ban-seconds]')) {
  const end = performance.now() + Number(el.dataset.banSeconds) * 1000;
  const update = () => {
    const seconds = Math.ceil((end - performance.now()) / 1000);
    if (seconds <= 0) return location.reload();
    el.textContent = Math.floor(seconds/3600) + 'h ' + Math.floor(seconds/60)%60 + 'm ' + seconds%60 + 's';
    setTimeout(update,1000);
  };
  update();
}
for (const form of document.querySelectorAll('form.moderation')) {
  const update = () => {
    const release = form.elements.action.value === 'release';
    form.elements.duration.closest('label').hidden = release;
    form.elements.custom.closest('label').hidden = release || form.elements.duration.value !== 'Custom';
  };
  form.addEventListener('change',update);
  update();
}
