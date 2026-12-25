(() => {
  const form = document.querySelector('.lte-filters');
  if (!form) return;

  // Multi-selects apply when their menu closes, or at once when a chip is removed.
  for (const select of form.querySelectorAll('select[multiple]')) {
    if (!window.TomSelect) continue;
    let open = false, before = '';
    const value = () => [...select.selectedOptions].map(option => option.value).join();
    new TomSelect(select, {
      plugins: ['remove_button'], searchField: ['text', 'value'],
      hidePlaceholder: true, closeAfterSelect: false, maxOptions: 250,
      onDropdownOpen() { open = true; before = value(); },
      onDropdownClose() { open = false; if (value() !== before) form.requestSubmit(); },
      onChange() { if (!open) form.requestSubmit(); },
    });
  }
  const hours = form.querySelector('.lte-hours input');
  hours?.addEventListener('change', () => { if (hours.reportValidity()) form.requestSubmit(); });
  for (const mode of form.querySelectorAll('input[name=mode]')) {
    mode.addEventListener('change', () => {
      if (hours) hours.disabled = mode.value === 'full';
      form.requestSubmit();
    });
  }

  // Show a whole number of events. Every row and the date axis share one scroll
  // position; the row labels stay pinned on the left.
  const board = document.querySelector('.lte-board');
  const scroller = board?.querySelector('.lte-scroll');
  const earlier = board?.querySelector('[data-earlier]');
  const later = board?.querySelector('[data-later]');
  const range = board?.querySelector('[data-range]');
  const ticks = [...(board?.querySelectorAll('.lte-tick') ?? [])];
  const total = ticks.length;
  let first = 0, visible = 0, column = 0;
  const gutter = () => parseFloat(getComputedStyle(scroller).getPropertyValue('--gutter')) || 0;
  function align() {
    earlier.hidden = later.hidden = total <= visible;
    earlier.disabled = first === 0;
    later.disabled = first + visible === total;
    range.textContent = total > visible ? (first + 1) + '–' + (first + visible) + ' of ' + total : '';
    scroller.scrollLeft = first * column;
  }
  if (total) {
    function resize() {
      const latest = first + visible >= total || !visible;
      const width = scroller.clientWidth - gutter();
      visible = Math.min(total, Math.max(1, Math.floor(width / 64)));
      column = width / visible;
      first = latest ? total - visible : Math.min(first, total - visible);
      board.style.setProperty('--column-width', column + 'px');
      board.style.setProperty('--view', scroller.clientWidth + 'px');
      align();
    }
    resize();
    new ResizeObserver(resize).observe(scroller);
    earlier.addEventListener('click', () => { first = Math.max(0, first - visible); align(); });
    later.addEventListener('click', () => { first = Math.min(total - visible, first + visible); align(); });
    scroller.addEventListener('scroll', () => {
      if (!column) return;
      const index = Math.max(0, Math.min(total - visible, Math.round(scroller.scrollLeft / column)));
      if (index !== first) {
        first = index;
        align();
      }
    }, { passive: true });
  }

  // One selected event drives the column highlight in every row and the drilldown.
  // A date shows the event overview; a bar turns the drilldown to that metric and its parts.
  const drill = board?.querySelector('.lte-drill');
  const ids = ticks.map(tick => tick.dataset.event);
  let selected = null, focus = null;
  const barOf = row => row?.querySelector('[data-plot]:not([hidden]) [data-event="' + CSS.escape(selected) + '"]');
  function showFocus() {
    const slot = drill.querySelector('[data-focus]');
    if (!slot) return;
    const bar = barOf(focus);
    const mode = bar ? focus.dataset.lteRow : 'overview';
    slot.replaceChildren();
    if (bar) slot.append(bar.nextElementSibling.content.cloneNode(true));
    for (const section of drill.querySelectorAll('[data-show]')) section.hidden = !section.dataset.show.split(' ').includes(mode);
    for (const other of board.querySelectorAll('.lte-focused')) {
      other.classList.remove('lte-focused');
      other.setAttribute('aria-expanded', 'false');
    }
    bar?.classList.add('lte-focused');
    bar?.setAttribute('aria-expanded', 'true');
    board.classList.toggle('lte-has-focus', Boolean(bar));
    drill.dataset.mode = mode;
  }
  function select(id, row = null) {
    selected = id;
    focus = row;
    for (const element of board.querySelectorAll('[data-col]')) {
      const on = element.dataset.col === id;
      element.classList.toggle('lte-selected', on);
      element.querySelector('[data-event]')?.setAttribute('aria-pressed', String(on));
    }
    const template = board.querySelector('template[data-drill="' + CSS.escape(id) + '"]');
    drill.replaceChildren(template.content.cloneNode(true));
    drill.scrollTop = 0;
    const index = ids.indexOf(id);
    drill.querySelector('[data-step="-1"]').disabled = index === 0;
    drill.querySelector('[data-step="1"]').disabled = index === total - 1;
    if (index < first || index >= first + visible) {
      first = Math.max(0, Math.min(total - visible, index < first ? index : index - visible + 1));
      align();
    }
    showFocus();
  }
  board?.addEventListener('click', event => {
    const target = event.target.closest('[data-event]');
    const step = event.target.closest('[data-step]');
    if (target) {
      const row = target.closest('[data-lte-row]');
      // Selecting the bar already shown returns to the event overview.
      const again = row && row === focus && target.dataset.event === selected;
      select(target.dataset.event, again ? null : row);
      if (getComputedStyle(board).gridTemplateColumns.split(' ').length === 1) drill.scrollIntoView({ block: 'nearest' });
    } else if (step) {
      const next = ids[ids.indexOf(selected) + Number(step.dataset.step)];
      if (next) select(next, focus);
      drill.querySelector('[data-step="' + step.dataset.step + '"]:not(:disabled)')?.focus();
    } else if (event.target.closest('[data-overview]')) {
      const bar = barOf(focus);
      focus = null;
      showFocus();
      bar?.focus();
    }
  });
  if (total) select(ids[total - 1]);

  for (const metric of board?.querySelectorAll('[data-metric]') ?? []) {
    const row = metric.closest('[data-lte-row]');
    metric.addEventListener('change', () => {
      for (const plot of row.querySelectorAll('[data-plot]')) plot.hidden = plot.dataset.plot !== metric.value;
      for (const cell of row.querySelectorAll('[data-col]')) {
        cell.querySelector('[data-event]')?.setAttribute('aria-pressed', String(cell.dataset.col === selected));
      }
      if (focus === row) showFocus();
      const url = new URL(location.href);
      url.searchParams.set(metric.name, metric.value);
      history.replaceState(null, '', url);
    });
  }

  const chart = document.querySelector('.lte-stages svg[data-max]');
  if (!chart) return;
  const lines = [...chart.querySelectorAll('polyline')];
  const controls = [...document.querySelectorAll('[data-line-toggle]')];
  const guide = chart.querySelector('.lte-guide');
  const max = Number(chart.dataset.max);
  const counts = controls.map(button => button.dataset.reach.split(',').map(Number));
  const start = lines[0].points[0].x;
  const end = Math.max(...lines.map(line => line.points[line.points.length - 1].x));
  let stage = 0;

  function inspect(next) {
    stage = Math.min(max, Math.max(0, next));
    const x = start + (end - start) * stage / max;
    guide.setAttribute('x1', x);
    guide.setAttribute('x2', x);
    document.querySelector('[data-stage-label]').textContent = stage ? 'Stage ' + stage : 'Entry';
    controls.forEach((button, index) => {
      const reach = counts[index], value = reach[stage];
      button.querySelector('small').textContent = value === undefined ? 'Ends at stage ' + (reach.length - 1)
        : value.toLocaleString('en-US') + ' / ' + reach[0].toLocaleString('en-US');
      button.querySelector('b').textContent = value === undefined ? '—' : (value * 100 / reach[0]).toFixed(1) + '%';
    });
  }
  chart.addEventListener('pointermove', event => {
    const matrix = chart.getScreenCTM();
    if (!matrix) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const next = Math.round((point.x - start) * max / (end - start));
    if (stage !== next) inspect(next);
  });
  chart.addEventListener('keydown', event => {
    const targets = { ArrowLeft: stage - 1, ArrowRight: stage + 1, Home: 0, End: max };
    if (Object.hasOwn(targets, event.key)) {
      event.preventDefault();
      inspect(targets[event.key]);
    }
  });
  controls.forEach((button, i) => {
    const line = lines[i];
    button.addEventListener('click', () => {
      const visible = button.getAttribute('aria-pressed') === 'true';
      button.setAttribute('aria-pressed', String(!visible));
      line.classList.toggle('lte-hidden', visible);
    });
    button.addEventListener('pointerenter', () => line.classList.add('lte-highlight'));
    button.addEventListener('pointerleave', () => line.classList.remove('lte-highlight'));
  });
})();
