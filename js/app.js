import { CATEGORIES, ALL_SECTIONS, TOTAL_SECTIONS } from './data.js';

(() => {
  'use strict';

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canHover = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const hasVT = 'startViewTransition' in document;

  /* ==== UTILS ==== */
  function loadLS(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (e) { return fallback; }
  }
  function saveLS(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }
  function escapeHtml(s) {
    return s.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }
  function stripHtml(html) {
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    return tmp.textContent || '';
  }

  /* ==== STATE ==== */
  let learned = new Set(loadLS('learnedSections', []));
  let bookmarks = new Set(loadLS('bookmarks', []));
  let notes = loadLS('notes', {}) || {};
  let filterMode = 'all';

  function saveState() {
    saveLS('learnedSections', [...learned]);
    saveLS('bookmarks', [...bookmarks]);
    saveLS('notes', notes);
  }

  function categoryStats(catId) {
    const secs = CATEGORIES[catId].sections;
    const done = secs.filter(s => learned.has(s.id)).length;
    const total = secs.length;
    const hasBookmark = secs.some(s => bookmarks.has(s.id));
    return { done, total, pct: total ? done / total : 0, hasBookmark, allLearned: done === total && total > 0 };
  }

  /* ==== TOAST ==== */
  const toast = document.getElementById('toast');
  const toastText = document.getElementById('toastText');
  let toastTimer = null;
  function showToast(message) {
    toastText.textContent = message;
    toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 2200);
  }

  /* ==== THEME ==== */
  const themeToggle = document.getElementById('themeToggle');
  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('theme', theme); } catch (e) {}
  }
  function toggleTheme() {
    const cur = document.documentElement.dataset.theme;
    applyTheme(cur === 'light' ? 'dark' : 'light');
  }
  themeToggle?.addEventListener('click', toggleTheme);

  /* ==== PER-SECTION NOTE DEBOUNCE ==== */
  const pendingNotes = new Map();
  const noteTimers = new Map();

  function commitNote(sectionId) {
    if (!pendingNotes.has(sectionId)) return;
    const value = pendingNotes.get(sectionId);
    pendingNotes.delete(sectionId);
    clearTimeout(noteTimers.get(sectionId));
    noteTimers.delete(sectionId);
    if (value.trim().length === 0) delete notes[sectionId];
    else notes[sectionId] = value;
    saveState();
  }

  function scheduleNoteSave(sectionId, value) {
    pendingNotes.set(sectionId, value);
    clearTimeout(noteTimers.get(sectionId));
    noteTimers.set(sectionId, setTimeout(() => commitNote(sectionId), 400));
  }

  function flushPendingNotes() {
    for (const id of [...pendingNotes.keys()]) commitNote(id);
  }

  window.addEventListener('beforeunload', flushPendingNotes);

  /* ==== PROGRESS WIDGET ==== */
  const progressCount = document.getElementById('progressCount');
  const progressFill = document.getElementById('progressFill');
  const progressWidget = document.getElementById('progressWidget');

  function updateProgressUI() {
    const done = ALL_SECTIONS.filter(s => learned.has(s.id)).length;
    const pct = TOTAL_SECTIONS ? Math.round((done / TOTAL_SECTIONS) * 100) : 0;

    if (progressCount) progressCount.textContent = `${done} / ${TOTAL_SECTIONS}`;
    if (progressFill) progressFill.style.width = `${pct}%`;
    const bar = progressWidget?.querySelector('.progress-bar');
    if (bar) {
      bar.setAttribute('aria-valuemax', String(TOTAL_SECTIONS));
      bar.setAttribute('aria-valuenow', String(done));
    }

    document.querySelectorAll('.hex-slot').forEach(slot => {
      const catId = slot.dataset.category;
      const stats = categoryStats(catId);
      slot.classList.toggle('is-completed', stats.allLearned);
      const fill = slot.querySelector('[data-progress]');
      const text = slot.querySelector('[data-progress-text]');
      if (fill) fill.style.width = `${stats.pct * 100}%`;
      if (text) text.textContent = `${stats.done}/${stats.total}`;
    });

    document.querySelectorAll('.nav-link').forEach(link => {
      const stats = categoryStats(link.dataset.filter);
      link.classList.toggle('is-completed', stats.allLearned);
    });

    const learnedCats = Object.keys(CATEGORIES).filter(c => categoryStats(c).allLearned).length;
    const bookmarkCats = Object.keys(CATEGORIES).filter(c => categoryStats(c).hasBookmark).length;
    const cAll = document.querySelector('[data-count="all"]');
    const cLearned = document.querySelector('[data-count="learned"]');
    const cBookmarks = document.querySelector('[data-count="bookmarks"]');
    if (cAll) cAll.textContent = Object.keys(CATEGORIES).length;
    if (cLearned) cLearned.textContent = learnedCats;
    if (cBookmarks) cBookmarks.textContent = bookmarkCats;
  }

  /* ==== FILTER ==== */
  const searchInput = document.getElementById('searchInput');
  const slots = Array.from(document.querySelectorAll('.hex-slot'));
  const emptyState = document.getElementById('emptyState');
  const emptyText = document.getElementById('emptyText');
  const resetBtn = document.getElementById('resetSearch');
  const filterPills = document.getElementById('filterPills');

  function categoryMatchesSearch(catId, query) {
    if (!query) return true;
    const cat = CATEGORIES[catId];
    if (cat.title.toLowerCase().includes(query)) return true;
    if (cat.subtitle.toLowerCase().includes(query)) return true;
    return cat.sections.some(s =>
      s.h.toLowerCase().includes(query) ||
      stripHtml(s.p).toLowerCase().includes(query)
    );
  }

  function categoryMatchesPill(catId) {
    if (filterMode === 'all') return true;
    const stats = categoryStats(catId);
    if (filterMode === 'learned') return stats.allLearned;
    if (filterMode === 'bookmarks') return stats.hasBookmark;
    return true;
  }

  function applyFilter() {
    const query = searchInput.value.trim().toLowerCase();
    let visibleCount = 0;

    slots.forEach(slot => {
      const catId = slot.dataset.category;
      const visible = categoryMatchesSearch(catId, query) && categoryMatchesPill(catId);
      slot.classList.toggle('is-hidden', !visible);
      if (visible) visibleCount++;
    });

    const isEmpty = visibleCount === 0;
    emptyState.hidden = !isEmpty;
    if (isEmpty) {
      const q = searchInput.value.trim();
      const parts = [];
      if (q) parts.push(`по запросу <strong>«${escapeHtml(q)}»</strong>`);
      if (filterMode === 'learned') parts.push('среди <strong>изученных</strong>');
      if (filterMode === 'bookmarks') parts.push('среди <strong>закладок</strong>');
      emptyText.innerHTML = parts.length
        ? `Ничего не найдено ${parts.join(' ')}`
        : 'Ничего не найдено';
    }
  }

  searchInput.addEventListener('input', applyFilter);
  resetBtn.addEventListener('click', () => {
    searchInput.value = '';
    filterMode = 'all';
    updateFilterPills();
    applyFilter();
    searchInput.focus();
  });
  filterPills?.addEventListener('click', (e) => {
    const pill = e.target.closest('.pill');
    if (!pill) return;
    filterMode = pill.dataset.filter;
    updateFilterPills();
    applyFilter();
  });
  function updateFilterPills() {
    filterPills?.querySelectorAll('.pill').forEach(p => {
      p.classList.toggle('is-active', p.dataset.filter === filterMode);
    });
  }

  /* ==== ROUTER ==== */
  const homeView = document.getElementById('homeView');
  const detailView = document.getElementById('detailView');
  const backBtn = document.getElementById('backBtn');
  const detailHex = document.getElementById('detailHex');
  const detailTitle = document.getElementById('detailTitle');
  const detailSubtitle = document.getElementById('detailSubtitle');
  const detailContent = document.getElementById('detailContent');
  const completeBtn = document.getElementById('completeBtn');
  const exportBtn = document.getElementById('exportBtn');
  const navLinks = Array.from(document.querySelectorAll('.nav-link'));
  let currentDetail = null;

  function renderDetail(categoryId) {
    const cat = CATEGORIES[categoryId];
    if (!cat) return;

    detailHex.className = `detail-hex ${cat.iconClass}`;
    detailHex.innerHTML = cat.hexHTML;
    detailTitle.textContent = cat.title;
    detailSubtitle.textContent = cat.subtitle;

    detailContent.innerHTML = cat.sections.map(s => {
      const isLearned = learned.has(s.id);
      const isBookmarked = bookmarks.has(s.id);
      const note = notes[s.id] || '';
      const hasNote = note.trim().length > 0;

      return `
        <section class="detail-section ${isLearned ? 'is-learned' : ''}" data-section-id="${s.id}">
          <div class="section-toolbar">
            <button type="button" class="tool-btn ${isLearned ? 'is-learned' : ''}" data-action="learn" title="${isLearned ? 'Отметить не изученным' : 'Отметить изученным'}">
              ${isLearned ? '✓' : '○'}
            </button>
            <button type="button" class="tool-btn ${isBookmarked ? 'is-bookmarked' : ''}" data-action="bookmark" title="${isBookmarked ? 'Убрать из закладок' : 'В закладки'}">
              ${isBookmarked ? '★' : '☆'}
            </button>
            <button type="button" class="tool-btn ${hasNote ? 'is-noted' : ''}" data-action="note" title="${hasNote ? 'Скрыть заметку' : 'Добавить заметку'}">
              ✎
            </button>
          </div>
          <h3>${s.h}</h3>
          <p>${s.p}</p>
          <div class="section-note" ${hasNote ? '' : 'hidden'}>
            <textarea class="note-textarea" placeholder="Твои заметки по теме...">${escapeHtml(note)}</textarea>
            <div class="note-meta">
              <span>Личная заметка (сохраняется автоматически)</span>
              <span class="note-saved">✓ Сохранено</span>
            </div>
          </div>
        </section>
      `;
    }).join('');

    currentDetail = categoryId;
    updateCompleteBtn();
  }

  function updateSectionEl(sectionEl) {
    const id = sectionEl.dataset.sectionId;
    const isLearned = learned.has(id);
    const isBookmarked = bookmarks.has(id);
    const note = (notes[id] || '').trim();
    const hasNote = note.length > 0;

    sectionEl.classList.toggle('is-learned', isLearned);
    const learnBtn = sectionEl.querySelector('[data-action="learn"]');
    const bookmarkBtn = sectionEl.querySelector('[data-action="bookmark"]');
    const noteBtn = sectionEl.querySelector('[data-action="note"]');

    if (learnBtn) {
      learnBtn.classList.toggle('is-learned', isLearned);
      learnBtn.textContent = isLearned ? '✓' : '○';
      learnBtn.title = isLearned ? 'Отметить не изученным' : 'Отметить изученным';
    }
    if (bookmarkBtn) {
      bookmarkBtn.classList.toggle('is-bookmarked', isBookmarked);
      bookmarkBtn.textContent = isBookmarked ? '★' : '☆';
      bookmarkBtn.title = isBookmarked ? 'Убрать из закладок' : 'В закладки';
    }
    if (noteBtn) noteBtn.classList.toggle('is-noted', hasNote);
  }

  function updateCompleteBtn() {
    if (!currentDetail || !completeBtn) return;
    const stats = categoryStats(currentDetail);
    completeBtn.classList.toggle('is-done', stats.allLearned);
    completeBtn.querySelector('.complete-icon').textContent = stats.allLearned ? '●' : '○';
    completeBtn.querySelector('.complete-label').textContent = stats.allLearned
      ? 'Снять отметку со всего'
      : 'Отметить всё изученным';
  }

  detailContent?.addEventListener('click', (e) => {
    const btn = e.target.closest('.tool-btn');
    if (!btn) return;
    const sectionEl = btn.closest('.detail-section');
    const id = sectionEl.dataset.sectionId;
    const action = btn.dataset.action;

    if (action === 'learn') {
      if (learned.has(id)) learned.delete(id);
      else learned.add(id);
      saveState();
      updateSectionEl(sectionEl);
      updateProgressUI();
      updateCompleteBtn();
    } else if (action === 'bookmark') {
      if (bookmarks.has(id)) bookmarks.delete(id);
      else bookmarks.add(id);
      saveState();
      updateSectionEl(sectionEl);
      updateProgressUI();
    } else if (action === 'note') {
      const noteWrap = sectionEl.querySelector('.section-note');
      const ta = sectionEl.querySelector('.note-textarea');
      if (noteWrap.hidden) {
        noteWrap.hidden = false;
        ta.focus();
      } else {
        noteWrap.hidden = true;
      }
      if ((notes[id] || '').trim()) btn.classList.add('is-noted');
      else btn.classList.remove('is-noted');
    }
  });

  detailContent?.addEventListener('input', (e) => {
    const ta = e.target.closest('.note-textarea');
    if (!ta) return;
    const sectionEl = ta.closest('.detail-section');
    const id = sectionEl.dataset.sectionId;
    const noteBtn = sectionEl.querySelector('[data-action="note"]');
    const savedIndicator = sectionEl.querySelector('.note-saved');

    scheduleNoteSave(id, ta.value);

    if (ta.value.trim().length > 0) noteBtn.classList.add('is-noted');
    else noteBtn.classList.remove('is-noted');

    savedIndicator.classList.add('is-visible');
    clearTimeout(savedIndicator._timer);
    savedIndicator._timer = setTimeout(() => savedIndicator.classList.remove('is-visible'), 1200);
  });

  completeBtn?.addEventListener('click', () => {
    if (!currentDetail) return;
    flushPendingNotes();
    const cat = CATEGORIES[currentDetail];
    const allLearned = cat.sections.every(s => learned.has(s.id));
    if (allLearned) {
      cat.sections.forEach(s => learned.delete(s.id));
      showToast('Раздел снят с изучения');
    } else {
      cat.sections.forEach(s => learned.add(s.id));
      showToast('Раздел отмечен как изученный');
    }
    saveState();
    renderDetail(currentDetail);
    updateProgressUI();
  });

  exportBtn?.addEventListener('click', exportCurrentAsMarkdown);

  function exportCurrentAsMarkdown() {
    if (!currentDetail) return;
    flushPendingNotes();
    const cat = CATEGORIES[currentDetail];
    const lines = [
      `# ${cat.title}`, ``,
      `> ${cat.subtitle}`, ``,
      `*Раздел справочника · ${new Date().toLocaleDateString('ru-RU')}*`, ``,
      `---`, ``
    ];
    cat.sections.forEach(s => {
      const isLearned = learned.has(s.id);
      const bookmark = bookmarks.has(s.id);
      const prefix = isLearned ? '✅ ' : '';
      const star = bookmark ? ' ⭐' : '';
      lines.push(`## ${prefix}${s.h}${star}`, ``);
      lines.push(stripHtml(s.p), ``);
      if (notes[s.id] && notes[s.id].trim()) {
        lines.push(`**Мои заметки:**`, ``, notes[s.id].trim(), ``);
      }
      lines.push(`---`, ``);
    });

    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentDetail}-spravochnik.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Файл .md скачан');
  }

  function switchView(showDetail) {
    if (hasVT && !prefersReducedMotion) {
      document.startViewTransition(() => {
        homeView.hidden = showDetail;
        detailView.hidden = !showDetail;
      });
    } else {
      homeView.hidden = showDetail;
      detailView.hidden = !showDetail;
    }
    window.scrollTo({ top: 0, behavior: prefersReducedMotion ? 'auto' : 'smooth' });
  }

  function handleRoute() {
    flushPendingNotes();
    const hash = location.hash.slice(1);
    if (hash && CATEGORIES[hash]) {
      if (currentDetail !== hash) renderDetail(hash);
      switchView(true);
    } else {
      currentDetail = null;
      switchView(false);
      applyFilter();
    }
    navLinks.forEach(l => l.classList.toggle('active', l.dataset.filter === hash));
  }

  backBtn?.addEventListener('click', () => {
    location.hash = '';
  });
  window.addEventListener('hashchange', handleRoute);

  /* ==== 3D TILT ==== */
  const cards = Array.from(document.querySelectorAll('.hex-card'));
  if (canHover && !prefersReducedMotion) {
    cards.forEach(card => {
      let rect = null, rafId = null, pendingEvent = null;
      const MAX_TILT = 14;
      function updateTilt() {
        rafId = null;
        if (!pendingEvent || !rect) return;
        const { clientX, clientY } = pendingEvent;
        const x = (clientX - rect.left) / rect.width - 0.5;
        const y = (clientY - rect.top) / rect.height - 0.5;
        card.style.setProperty('--rx', `${(-y * MAX_TILT).toFixed(2)}deg`);
        card.style.setProperty('--ry', `${(x * MAX_TILT).toFixed(2)}deg`);
        card.style.setProperty('--mx', `${((x + 0.5) * 100).toFixed(1)}%`);
        card.style.setProperty('--my', `${((y + 0.5) * 100).toFixed(1)}%`);
      }
      card.addEventListener('pointerenter', (e) => {
        if (e.pointerType !== 'mouse') return;
        rect = card.getBoundingClientRect();
        card.classList.add('is-tilting');
      });
      card.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'mouse' || !rect) return;
        pendingEvent = e;
        if (!rafId) rafId = requestAnimationFrame(updateTilt);
      });
      card.addEventListener('pointerleave', () => {
        card.classList.remove('is-tilting');
        card.style.setProperty('--rx', '0deg');
        card.style.setProperty('--ry', '0deg');
        card.style.setProperty('--mx', '50%');
        card.style.setProperty('--my', '50%');
        rect = null; pendingEvent = null;
        if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
      });
    });
  }

  /* ==== CURSOR GLOW ==== */
  const cursorGlow = document.getElementById('cursorGlow');
  if (cursorGlow && canHover && !prefersReducedMotion) {
    let targetX = window.innerWidth / 2, targetY = window.innerHeight / 2;
    let currentX = targetX, currentY = targetY;
    let glowRaf = null;
    function animateGlow() {
      currentX += (targetX - currentX) * 0.12;
      currentY += (targetY - currentY) * 0.12;
      cursorGlow.style.transform = `translate3d(${currentX - 260}px, ${currentY - 260}px, 0)`;
      if (Math.abs(targetX - currentX) > 0.5 || Math.abs(targetY - currentY) > 0.5) {
        glowRaf = requestAnimationFrame(animateGlow);
      } else { glowRaf = null; }
    }
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      targetX = e.clientX; targetY = e.clientY;
      cursorGlow.classList.add('is-active');
      if (!glowRaf) glowRaf = requestAnimationFrame(animateGlow);
    }, { passive: true });
    document.addEventListener('pointerleave', () => cursorGlow.classList.remove('is-active'));
  }

  /* ==== COMMAND PALETTE ==== */
  const paletteOverlay = document.getElementById('paletteOverlay');
  const paletteOpen = document.getElementById('paletteOpen');
  const paletteInput = document.getElementById('paletteInput');
  const paletteList = document.getElementById('paletteList');

  const COMMANDS = [
    ...Object.entries(CATEGORIES).map(([id, cat]) => ({
      id: `nav-${id}`,
      label: cat.title,
      hint: 'Открыть раздел',
      icon: id === 'web' ? '</>' : id === 'js' ? 'JS' : id === 'python' ? 'Py' : id === 'backend' ? 'DB' : '>_',
      action: () => { location.hash = `#${id}`; }
    })),
    { id: 'theme', label: 'Переключить тему', hint: 'Light / Dark', icon: '◐', action: toggleTheme },
    { id: 'export', label: 'Экспорт текущего раздела в .md', hint: 'Ctrl+E', icon: '↓', action: () => {
      if (currentDetail) exportCurrentAsMarkdown();
      else showToast('Открой любой раздел, чтобы экспортировать');
    } },
    { id: 'reset-progress', label: 'Сбросить весь прогресс', hint: 'Очистить отметки', icon: '↺', action: () => {
      if (confirm('Сбросить весь прогресс и заметки? Действие необратимо.')) {
        learned = new Set();
        bookmarks = new Set();
        notes = {};
        pendingNotes.clear();
        noteTimers.forEach(clearTimeout);
        noteTimers.clear();
        saveState();
        if (currentDetail) renderDetail(currentDetail);
        updateProgressUI();
        showToast('Прогресс сброшен');
      }
    } },
    { id: 'go-home', label: 'На главную', hint: 'К справочнику', icon: '⌂', action: () => {
      location.hash = '';
    } },
  ];

  let paletteActiveIndex = 0;
  let paletteFiltered = [];
  function isPaletteOpen() { return !paletteOverlay.hidden; }
  function openPalette() {
    paletteOverlay.hidden = false;
    paletteInput.value = '';
    paletteActiveIndex = 0;
    renderPalette('');
    requestAnimationFrame(() => paletteInput.focus());
  }
  function closePalette() {
    paletteOverlay.hidden = true;
    paletteInput.blur();
  }
  function renderPalette(query) {
    const q = query.trim().toLowerCase();
    paletteFiltered = COMMANDS.filter(c =>
      !q || c.label.toLowerCase().includes(q) || c.hint.toLowerCase().includes(q)
    );
    if (paletteFiltered.length === 0) {
      paletteList.innerHTML = `<li class="palette-empty">Ничего не найдено</li>`;
      return;
    }
    paletteActiveIndex = Math.min(paletteActiveIndex, paletteFiltered.length - 1);
    paletteList.innerHTML = paletteFiltered.map((c, i) => `
      <li class="palette-item ${i === paletteActiveIndex ? 'is-active' : ''}" data-index="${i}" role="option">
        <span class="p-icon">${c.icon}</span>
        <span class="p-label">${c.label}</span>
        <span class="p-hint">${c.hint}</span>
      </li>
    `).join('');
    paletteList.querySelectorAll('.palette-item').forEach(li => {
      li.addEventListener('click', () => runPaletteCommand(Number(li.dataset.index)));
      li.addEventListener('mouseenter', () => {
        paletteActiveIndex = Number(li.dataset.index);
        updatePaletteActive();
      });
    });
  }
  function updatePaletteActive() {
    paletteList.querySelectorAll('.palette-item').forEach((li, i) => {
      li.classList.toggle('is-active', i === paletteActiveIndex);
      if (i === paletteActiveIndex) li.scrollIntoView({ block: 'nearest' });
    });
  }
  function runPaletteCommand(index) {
    const cmd = paletteFiltered[index];
    if (!cmd) return;
    closePalette();
    setTimeout(() => cmd.action(), 30);
  }
  paletteOpen?.addEventListener('click', openPalette);
  paletteOverlay?.addEventListener('click', (e) => {
    if (e.target === paletteOverlay) closePalette();
  });
  paletteInput?.addEventListener('input', () => {
    paletteActiveIndex = 0;
    renderPalette(paletteInput.value);
  });
  paletteInput?.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      paletteActiveIndex = Math.min(paletteActiveIndex + 1, paletteFiltered.length - 1);
      updatePaletteActive();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      paletteActiveIndex = Math.max(paletteActiveIndex - 1, 0);
      updatePaletteActive();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runPaletteCommand(paletteActiveIndex);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closePalette();
    }
  });

  /* ==== ГЛОБАЛЬНЫЕ ХОТКЕИ ==== */
  document.addEventListener('keydown', (e) => {
    const isK = e.key.toLowerCase() === 'k';
    if ((e.metaKey || e.ctrlKey) && isK) {
      e.preventDefault();
      if (isPaletteOpen()) closePalette();
      else openPalette();
      return;
    }
    const isE = e.key.toLowerCase() === 'e';
    if ((e.metaKey || e.ctrlKey) && isE && currentDetail && detailView.hidden === false) {
      e.preventDefault();
      exportCurrentAsMarkdown();
      return;
    }
    const tag = document.activeElement?.tagName;
    const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || document.activeElement?.isContentEditable;

    if (e.key === '/' && !isTyping && paletteOverlay.hidden) {
      e.preventDefault();
      searchInput.focus();
      return;
    }
    if (e.key === 'Escape' && document.activeElement === searchInput) {
      searchInput.value = '';
      filterMode = 'all';
      updateFilterPills();
      applyFilter();
      searchInput.blur();
      return;
    }
    if (!detailView.hidden || isPaletteOpen() || isTyping) return;
    if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;

    const visibleCards = Array.from(document.querySelectorAll('.hex-slot:not(.is-hidden) .hex-card'));
    if (visibleCards.length === 0) return;

    const currentIndex = visibleCards.findIndex(c => c === document.activeElement);
    let nextIndex;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIndex = currentIndex === -1 ? 0 : (currentIndex + 1) % visibleCards.length;
    } else {
      nextIndex = currentIndex === -1 ? visibleCards.length - 1 : (currentIndex - 1 + visibleCards.length) % visibleCards.length;
    }
    e.preventDefault();
    visibleCards[nextIndex].focus();
  });

  /* ==== INIT ==== */
  handleRoute();
  updateProgressUI();
  applyFilter();
  updateFilterPills();
})();
