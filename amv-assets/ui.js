'use strict';
// Production presentation only. Native data, polling and export ownership stay unchanged.
(() => {
  function installKeyboardSearch() {
    const field = document.getElementById('search'), hits = document.getElementById('hits');
    const nativeInput = field.oninput;
    let active = -1, composing = false;
    const options = () => [...hits.querySelectorAll('button[data-entity]')];
    field.setAttribute('role', 'combobox');
    field.setAttribute('aria-autocomplete', 'list');
    field.setAttribute('aria-haspopup', 'listbox');
    field.setAttribute('aria-controls', 'hits');
    field.setAttribute('aria-expanded', 'false');
    hits.setAttribute('role', 'listbox');
    function choose(index, reveal = false) {
      const list = options();
      active = list.length ? (index + list.length) % list.length : -1;
      list.forEach((button, i) => {
        button.classList.toggle('search-active', i === active);
        button.setAttribute('aria-selected', String(i === active));
      });
      const button = list[active];
      if (!button) { field.removeAttribute('aria-activedescendant'); return; }
      field.setAttribute('aria-activedescendant', button.id);
      // Scroll only the candidate list, never its page or research ancestors.
      if (reveal) {
        const bounds = button.getBoundingClientRect(), viewport = hits.getBoundingClientRect();
        if (bounds.top < viewport.top) hits.scrollTop -= viewport.top - bounds.top;
        else if (bounds.bottom > viewport.bottom) hits.scrollTop += bounds.bottom - viewport.bottom;
      }
    }
    function render(event) {
      nativeInput?.call(field, event);
      options().forEach((button, i) => {
        button.id = 'one-amv-search-option-' + i;
        button.tabIndex = -1;
        button.setAttribute('role', 'option');
      });
      field.setAttribute('aria-expanded', String(!hits.hidden));
      const bounds = field.getBoundingClientRect();
      const desired = Math.min(380, Math.max(96, options().length * 36 + 36));
      const above = bounds.top - 16, below = innerHeight - bounds.bottom - 16;
      const up = below < desired && above > below;
      hits.classList.toggle('opens-up', up);
      hits.style.maxHeight = Math.max(96, Math.min(380, innerHeight / 2, up ? above : below)) + 'px';
      hits.scrollTop = 0;
      choose(0);
    }
    function close() {
      hits.hidden = true;
      field.setAttribute('aria-expanded', 'false');
      field.removeAttribute('aria-activedescendant');
    }
    field.oninput = render;
    field.addEventListener('compositionstart', () => { composing = true; });
    field.addEventListener('compositionend', () => { composing = false; });
    field.onkeydown = event => {
      if (composing || event.isComposing || event.keyCode === 229) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault(); event.stopPropagation();
        if (hits.hidden && field.value.trim()) render();
        const list = options();
        if (list.length) choose(active < 0 ? (event.key === 'ArrowDown' ? 0 : list.length - 1) : active + (event.key === 'ArrowDown' ? 1 : -1), true);
      } else if (event.key === 'Enter') {
        event.preventDefault(); event.stopPropagation();
        if (!hits.hidden) options()[active < 0 ? 0 : active]?.click();
        close();
      } else if (event.key === 'Escape' || event.key === 'Tab') {
        close();
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); }
      }
    };
    hits.addEventListener('pointermove', event => {
      const button = event.target.closest('button[data-entity]');
      if (button) choose(options().indexOf(button));
    });
    document.addEventListener('click', () => { if (hits.hidden) { field.setAttribute('aria-expanded', 'false'); field.removeAttribute('aria-activedescendant'); } });
    function editing(target) {
      if (!(target instanceof Element)) return false;
      if (target.isContentEditable || target.closest('textarea,select,[role="textbox"]')) return true;
      const input = target.closest('input');
      return input && !['checkbox','radio','button','submit','reset','range','color'].includes(input.type);
    }
    function blocked(event) {
      return event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || editing(event.target) || document.querySelector('dialog[open],[role="dialog"]:not([hidden])');
    }
    function focusSearch() {
      field.focus({preventScroll:true});
      field.setSelectionRange(0, field.value.length);
      const bounds = field.getBoundingClientRect();
      if (bounds.top < 0 || bounds.bottom > innerHeight) field.scrollIntoView({block:'nearest',behavior:'auto'});
    }
    document.addEventListener('keydown', event => {
      if (blocked(event)) return;
      if (event.key === 'Process' || event.keyCode === 229) { focusSearch(); return; }
      if (!event.isComposing && /^[\p{L}\p{N}]$/u.test(event.key)) focusSearch();
      // Do not synthesize the first character or cancel the native IME default.
    }, true);
    document.addEventListener('compositionstart', event => {
      if (!editing(event.target) && !document.querySelector('dialog[open],[role="dialog"]:not([hidden])')) { composing = true; focusSearch(); }
    }, true);
    document.addEventListener('compositionend', () => { composing = false; }, true);
  }
  function installSelectionPresentation() {
    for (const [kind, panelId, exportId] of [['b','board-panel','export-rank'], ['s','stock-panel','export-members']]) {
      const panel = document.getElementById(panelId);
      const exportButton = document.getElementById(exportId);
      const entry = panel.querySelector('[data-export-enter]');
      const cancel = panel.querySelector('[data-export-cancel]');
      const clear = panel.querySelector('[data-export-clear]');
      let selecting = false;
      const sync = () => {
        const count = EXPORT_SELECTED[kind].size;
        const available = Boolean(DATA?.period);
        if (!available) selecting = false;
        panel.classList.toggle('is-exporting', selecting);
        entry.hidden = selecting;
        entry.disabled = !available || document.getElementById('research').getAttribute('aria-busy') === 'true' || exportQuickBusy[kind];
        entry.textContent = kind === 'b' ? '导出板块' : S.board ? '导出成分' : '导出个股';
        entry.setAttribute('aria-expanded', String(selecting));
        entry.title = '进入导出选择；勾选后继续原导出流程';
        cancel.hidden = !selecting;
        clear.hidden = !selecting;
        clear.disabled = !count;
        exportButton.hidden = !selecting;
        if (selecting) {
          const label = `导出选中（${count}）`;
          // Avoid an observer loop: native updates may restore their original label.
          if (exportButton.textContent !== label) exportButton.textContent = label;
        }
      };
      entry.addEventListener('click', () => {
        selecting = true; sync();
        panel.querySelector('[data-export-check-all]')?.focus({preventScroll:true});
      });
      cancel.addEventListener('click', () => {
        selecting = false;
        clear.disabled = false;
        clear.click(); // Preserve native set clearing and pending-export cancellation, even at zero.
        sync(); entry.focus({preventScroll:true});
      });
      new MutationObserver(sync).observe(document.getElementById('research'), {attributes:true, attributeFilter:['aria-busy']});
      new MutationObserver(sync).observe(exportButton, {
        childList:true, attributes:true, attributeFilter:['class','disabled']
      });
      sync();
    }
    // Exactly one of the two leading cells is visible in either mode (six columns).
    // Normalize only spacer colspans; native row data, ordering and heights stay intact.
    const normalizeSpacers = () => {
      for (const cell of document.querySelectorAll('#research .rank-spacer td')) {
        if (cell.colSpan !== 6) cell.colSpan = 6;
      }
    };
    new MutationObserver(normalizeSpacers).observe(document.getElementById('research'), {childList:true,subtree:true});
    normalizeSpacers();
  }
  function installDetailScrollGutter() {
    const scroller = document.getElementById('detail-content');
    const measure = () => {
      // Keep the scroll track in the outside page gutter, not inside the content edge.
      const width = Math.max(0, scroller.offsetWidth - scroller.clientWidth);
      const value = width + 'px';
      if (scroller.style.getPropertyValue('--detail-scrollbar') !== value) scroller.style.setProperty('--detail-scrollbar', value);
    };
    new ResizeObserver(measure).observe(scroller.parentElement);
    measure();
  }
  function installMotionFeedback() {
    // Logical closing stays immediate; exit paint must not retain interactive controls.
    for (const id of ['cutoff-calendar', 'intraday-date-options', 'hits']) {
      const popup = document.getElementById(id);
      const sync = () => { popup.inert = popup.hidden; };
      new MutationObserver(sync).observe(popup, {attributes:true, attributeFilter:['hidden']});
      sync();
    }
    const details = document.getElementById('live-details');
    const detailBody = details.querySelector('.live-detail-body');
    const syncDetails = () => { detailBody.inert = !details.open; };
    new MutationObserver(syncDetails).observe(details, {attributes:true, attributeFilter:['open']});
    syncDetails();
    // Only pending, on-screen loaders may loop; no JavaScript animation frame loop.
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) entry.target.dataset.motionVisible = String(entry.isIntersecting);
    });
    document.querySelectorAll('.canvas-wrap').forEach(node => observer.observe(node));
    const visibility = () => document.documentElement.toggleAttribute('data-motion-paused', document.hidden);
    document.addEventListener('visibilitychange', visibility);
    visibility();
  }
  function installThemeRepaint() {
    addEventListener('onechart-theme-change', () => {
      if (!window.APP_READY) return;
      // Pure repaint: retain data, object/selection/view state and inner scroll positions.
      const detail = document.getElementById('detail-content');
      const top = detail.scrollTop, left = detail.scrollLeft;
      drawAll();
      renderManualContribution();
      const visibleKeys = new Set([...document.querySelectorAll('#research [data-insight-key]')].map(row => row.dataset.insightKey));
      for (const key of visibleKeys) if (rowInsights.has(key)) paintInsight(key);
      renderDetailPanel();
      detail.scrollTop = top; detail.scrollLeft = left;
    });
  }
  function attach() {
    // All native handlers/globals exist after deferred scripts, even on a cold API load.
    installKeyboardSearch();
    installSelectionPresentation();
    installDetailScrollGutter();
    installThemeRepaint();
    document.body.dataset.realUiReady = 'true';
  }
  function placeChartClassification() {
    const tabs = document.getElementById('tax-tabs');
    const wide = document.getElementById('chart-classification-slot');
    const narrow = document.getElementById('chart-classification-mobile');
    const stacked = matchMedia('(max-width:950px)');
    const place = () => {
      const target = stacked.matches ? narrow : wide;
      if (tabs.parentElement !== target) target.append(tabs);
    };
    place();
    stacked.addEventListener('change', place);
  }
  addEventListener('DOMContentLoaded', () => { placeChartClassification(); installMotionFeedback(); attach(); }, {once:true});
})();
