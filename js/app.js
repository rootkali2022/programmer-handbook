import { CATEGORIES, ALL_SECTIONS, TOTAL_SECTIONS } from './data.js';

(() => {
  'use strict';

  // Feature-детект вынесен наверх и читается один раз: дальше код ветвится
  // по этим флагам. Если ОС поменяет настройку «уменьшить движение» на лету,
  // изменения подхватятся только после перезагрузки — это осознанный компромисс
  // (переподписка на matchMedia здесь не стоит усложнения).
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // hover:hover + pointer:fine — признак «настоящего» мышиного курсора.
  // На тач-устройствах pointermove тоже стреляет, но без hover-состояния
  // 3D-наклон и cursor-glow выглядят как глюк, поэтому отключаем.
  const canHover = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  // View Transitions пока не во всех браузерах — проверяем и мягко фолбэкаем.
  const hasVT = 'startViewTransition' in document;

  /* ==== UTILS ==== */
  // localStorage может падать: приватный режим Safari, переполнение квоты,
  // битый JSON (например, пользователь руками правил devtools). Все три случая
  // должны возвращать fallback, а не ронять приложение.
  function loadLS(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (e) { return fallback; }
  }
  function saveLS(key, value) {
    // Запись тоже может бросить (квота / приватный режим) — тихо игнорируем,
    // приложение продолжает работать с in-memory состоянием.
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }
  // Одна функция на все случаи: и атрибуты title, и innerHTML из поисковой
  // строки (её вставляет пользователь). Порядок в карте важен — & должен
  // заменяться первым, иначе получим двойное экранирование (&amp;lt;).
  function escapeHtml(s) {
    return s.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }
  // p в данных содержит HTML (<code>), поэтому перед поиском его нужно
  // «очистить». Делаем это через временный div, а не regex: браузер сам
  // декодирует сущности (&lt; → <) и корректно вырезает теги.
  function stripHtml(html) {
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    return tmp.textContent || '';
  }

  /* ==== STATE ==== */
  // Set для O(1)-проверок has() и автоматической дедупликации при загрузке
  // (в localStorage мог накопиться дубль, если раньше писали массивом).
  let learned = new Set(loadLS('learnedSections', []));
  let bookmarks = new Set(loadLS('bookmarks', []));
  // `|| {}` — страховка на случай, если в LS лежит строка "null":
  // JSON.parse('null') возвращает null, а `notes[id]` дальше упадёт.
  let notes = loadLS('notes', {}) || {};
  let filterMode = 'all';

  function saveState() {
    saveLS('learnedSections', [...learned]);
    saveLS('bookmarks', [...bookmarks]);
    saveLS('notes', notes);
  }

  // Единая точка правды для прогресса категории. Возвращает и «сырые» done/total,
  // и pct (для ширины прогресс-бара), и флаги для CSS-классов. Поле allLearned
  // требует total > 0 — пустая категория не должна считаться «изученной».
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
    // clearTimeout обязателен: без него повторный вызов не продлит показ,
    // и тост исчезнет раньше, чем пользователь дочитает.
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 2200);
  }

  /* ==== THEME ==== */
  const themeToggle = document.getElementById('themeToggle');
  function applyTheme(theme) {
    // Тема пишется в data-theme на <html>: CSS селекторы вида [data-theme="light"]
    // смотрят именно на documentElement, а не на body.
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('theme', theme); } catch (e) {}
  }
  function toggleTheme() {
    const cur = document.documentElement.dataset.theme;
    applyTheme(cur === 'light' ? 'dark' : 'light');
  }
  themeToggle?.addEventListener('click', toggleTheme);

  /* ==== PER-SECTION NOTE DEBOUNCE ==== */
  // Черновики храним в отдельной Map, а не пишем сразу в notes, чтобы не
  // дёргать localStorage на каждый keystroke. Ключ — sectionId: у разных
  // textarea независимые таймеры, поэтому Map'ы, а не один глобальный таймер.
  const pendingNotes = new Map();
  const noteTimers = new Map();

  function commitNote(sectionId) {
    if (!pendingNotes.has(sectionId)) return;
    const value = pendingNotes.get(sectionId);
    pendingNotes.delete(sectionId);
    clearTimeout(noteTimers.get(sectionId));
    noteTimers.delete(sectionId);
    // Пустую заметку удаляем из объекта, а не храним как '' — иначе в LS
    // будут висеть ключи для всех секций, которые пользователь когда-либо открыл.
    if (value.trim().length === 0) delete notes[sectionId];
    else notes[sectionId] = value;
    saveState();
  }

  function scheduleNoteSave(sectionId, value) {
    pendingNotes.set(sectionId, value);
    clearTimeout(noteTimers.get(sectionId));
    // 400ms — компромисс: заметка фиксируется почти мгновенно, но не на каждый
    // ввод символа. При закрытии таба/переходе всё равно делаем flush (ниже).
    noteTimers.set(sectionId, setTimeout(() => commitNote(sectionId), 400));
  }

  function flushPendingNotes() {
    for (const id of [...pendingNotes.keys()]) commitNote(id);
  }

  // beforeunload — последний шанс синхронно дописать незакоммиченные заметки.
  // await'ы тут запрещены, поэтому commitNote должен быть синхронным (он такой).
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
      // aria-valuenow/valuemax обновляем на <div class="progress-bar">:
      // скринридеры ориентируются на них, а не на визуальную ширину.
      bar.setAttribute('aria-valuemax', String(TOTAL_SECTIONS));
      bar.setAttribute('aria-valuenow', String(done));
    }

    // Слоты и ссылки навигации существуют и на главной, и (для навигации) в
    // сайдбаре всегда. Синхронизируем их состояние после любых мутаций
    // learned/bookmarks, чтобы галочки не расходились с данными.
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

    // Счётчики на пилюлях: learned/bookmarks показывают число КАТЕГОРИЙ, а не
    // секций — это визуально понятнее («изучено 3 раздела», а не 12 тем).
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
    // Ищем и по заголовкам секций, и по очищенному тексту — иначе запрос
    // «<code>» (или просто «code») находился бы только в сыром HTML.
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

    // Слоты не удаляем из DOM, а прячем классом is-hidden: CSS-анимация
    // схлопывания ширины (width: 0) смотрится лучше, чем мгновенное display:none.
    slots.forEach(slot => {
      const catId = slot.dataset.category;
      const visible = categoryMatchesSearch(catId, query) && categoryMatchesPill(catId);
      slot.classList.toggle('is-hidden', !visible);
      if (visible) visibleCount++;
    });

    // Текст «Ничего не найдено» собираем из активных фильтров, чтобы
    // пользователь понимал, что именно не сработало — запрос, пилюля или оба.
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
  // Делегирование на контейнер пилюль: пилюли статичные, но перевешивать
  // обработчик на каждую — лишнее. closest('.pill') пропускает клики мимо.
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

    // Полный перерендер detailContent, а не точечные апдейты: контент
    // маленький, зато гарантированно синхронизирован с learned/bookmarks/notes.
    // Побочный эффект — textarea заметки пересоздаётся, поэтому все места,
    // где мы вызываем renderDetail, предварительно делают flushPendingNotes().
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

  // Точечное обновление ОДНОЙ карточки после клика по тулбару — дешевле, чем
  // перерисовывать весь список (сохраняет скролл, фокус, открытые textarea).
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
    // Иконка/лейбл меняются зеркально: «Отметить всё» ↔ «Снять отметку».
    // Это также служит подсказкой, что кнопка — тумблер.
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
      // Тумблер: одна кнопка и ставит, и снимает отметку.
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
      // Кнопка-карандаш — тоже тумблер: первый клик открывает и ставит фокус
      // в textarea (чтобы можно было сразу печатать), второй — сворачивает.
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

    // Откладываем запись в LS (debounce 400ms) — см. scheduleNoteSave.
    scheduleNoteSave(id, ta.value);

    // Класс is-noted на кнопке-карандаше переключаем сразу, без ожидания
    // debounce: это визуальный отклик на ввод, он должен быть мгновенным.
    if (ta.value.trim().length > 0) noteBtn.classList.add('is-noted');
    else noteBtn.classList.remove('is-noted');

    // Индикатор «✓ Сохранено» показываем на 1.2с, каждый ввод продлевает
    // показ (clearTimeout + setTimeout). Таймер храним на самом DOM-узле,
    // чтобы не заводить глобальную Map только ради него.
    savedIndicator.classList.add('is-visible');
    clearTimeout(savedIndicator._timer);
    savedIndicator._timer = setTimeout(() => savedIndicator.classList.remove('is-visible'), 1200);
  });

  completeBtn?.addEventListener('click', () => {
    if (!currentDetail) return;
    // ВАЖНО: renderDetail ниже пересоздаст textarea, поэтому сначала
    // коммитим незакоммиченные черновики — иначе потеряем последние 400ms ввода.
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
    // Та же причина, что и в completeBtn: экспорт читает notes[id], поэтому
    // сначала дописываем незакоммиченные черновики.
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
      // stripHtml: p содержит <code>-обёртки, в markdown они лишние —
      // берём чистый текст.
      lines.push(stripHtml(s.p), ``);
      if (notes[s.id] && notes[s.id].trim()) {
        lines.push(`**Мои заметки:**`, ``, notes[s.id].trim(), ``);
      }
      lines.push(`---`, ``);
    });

    // Скачивание через Blob + a.download — классическая связка. revokeObjectURL
    // после click() освобождает память; a.remove() обязателен, чтобы не
    // оставлять мусор в DOM после каждого экспорта.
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
    // View Transitions дают красивый морфинг между home и detail, но только
    // если браузер поддерживает API и пользователь не просил уменьшить движение.
    if (hasVT && !prefersReducedMotion) {
      document.startViewTransition(() => {
        homeView.hidden = showDetail;
        detailView.hidden = !showDetail;
      });
    } else {
      homeView.hidden = showDetail;
      detailView.hidden = !showDetail;
    }
    // Скролл наверх — после переключения, чтобы пользователь не остался
    // в середине длинной ленты детальной страницы.
    window.scrollTo({ top: 0, behavior: prefersReducedMotion ? 'auto' : 'smooth' });
  }

  function handleRoute() {
    // Роут меняется через hashchange — это происходит при клике по плитке,
    // по back/forward и при ручном вводе hash в адресную строку. В любом случае
    // сначала фиксируем черновики, чтобы не потерять их при уходе с детальной.
    flushPendingNotes();
    const hash = location.hash.slice(1);
    if (hash && CATEGORIES[hash]) {
      // Проверяем currentDetail !== hash, иначе на hashchange при клике по
      // той же категории будем зря перерисовывать DOM.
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
    // Возврат через hash = '' — не history.back(), потому что hash-роутер
    // и так реагирует на hashchange, а history.back() может выкинуть за
    // пределы приложения при прямом заходе на детальную.
    location.hash = '';
  });
  window.addEventListener('hashchange', handleRoute);

  /* ==== 3D TILT ==== */
  const cards = Array.from(document.querySelectorAll('.hex-card'));
  if (canHover && !prefersReducedMotion) {
    cards.forEach(card => {
      let rect = null, rafId = null, pendingEvent = null;
      // 14deg — эмпирически подобранный максимум: больше выглядит «сломанно»
      // на маленьких плитках, меньше — эффект не читается.
      const MAX_TILT = 14;
      function updateTilt() {
        rafId = null;
        if (!pendingEvent || !rect) return;
        const { clientX, clientY } = pendingEvent;
        // Нормализуем к [-0.5, 0.5] относительно центра карточки — это
        // позволяет применять одну формулу независимо от размера плитки.
        const x = (clientX - rect.left) / rect.width - 0.5;
        const y = (clientY - rect.top) / rect.height - 0.5;
        card.style.setProperty('--rx', `${(-y * MAX_TILT).toFixed(2)}deg`);
        card.style.setProperty('--ry', `${(x * MAX_TILT).toFixed(2)}deg`);
        // --mx/--my — центр «блика» на ::before .hex-inner, в процентах.
        card.style.setProperty('--mx', `${((x + 0.5) * 100).toFixed(1)}%`);
        card.style.setProperty('--my', `${((y + 0.5) * 100).toFixed(1)}%`);
      }
      card.addEventListener('pointerenter', (e) => {
        if (e.pointerType !== 'mouse') return;
        // Кэшируем getBoundingClientRect: на pointermove этот вызов вызывал бы
        // reflow на каждый кадр, а положение карточки между enter/leave стабильно
        // (мышь не скроллит, пока курсор над ней).
        rect = card.getBoundingClientRect();
        // is-tilting переключает transition с 0.55s на 0.08s — наклон должен
        // следовать за мышью, а не «догонять» её.
        card.classList.add('is-tilting');
      });
      card.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'mouse' || !rect) return;
        pendingEvent = e;
        // Throttle до одного кадра: pointermove может стрелять чаще rAF.
        if (!rafId) rafId = requestAnimationFrame(updateTilt);
      });
      card.addEventListener('pointerleave', () => {
        card.classList.remove('is-tilting');
        // Возвращаем значения по умолчанию — CSS-transition доиграет
        // обратный наклон за 0.55s (is-tilting уже снят).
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
      // Линейная интерполяция: current догоняет target с коэффициентом 0.12
      // за кадр. Это даёт «инерционный» шлейф, а не прилипание к курсору.
      currentX += (targetX - currentX) * 0.12;
      currentY += (targetY - currentY) * 0.12;
      // Вычитаем половину размера (520/2 = 260) — центрируем круг на курсоре;
      // размер захардкожен под CSS-значение .cursor-glow.
      cursorGlow.style.transform = `translate3d(${currentX - 260}px, ${currentY - 260}px, 0)`;
      // Продолжаем rAF, только пока есть заметное расхождение — иначе
      // впустую крутим кадры, когда курсор стоит на месте.
      if (Math.abs(targetX - currentX) > 0.5 || Math.abs(targetY - currentY) > 0.5) {
        glowRaf = requestAnimationFrame(animateGlow);
      } else { glowRaf = null; }
    }
    // passive: true — обработчик только читает координаты, не прерывает
    // возможный скролл под ним.
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      targetX = e.clientX; targetY = e.clientY;
      cursorGlow.classList.add('is-active');
      if (!glowRaf) glowRaf = requestAnimationFrame(animateGlow);
    }, { passive: true });
    // pointerleave на document срабатывает, когда курсор покидает окно —
    // прячем свечение, чтобы оно не «зависало» на последней позиции.
    document.addEventListener('pointerleave', () => cursorGlow.classList.remove('is-active'));
  }

  /* ==== COMMAND PALETTE ==== */
  const paletteOverlay = document.getElementById('paletteOverlay');
  const paletteOpen = document.getElementById('paletteOpen');
  const paletteInput = document.getElementById('paletteInput');
  const paletteList = document.getElementById('paletteList');

  // Команды собираются в массив один раз при загрузке. Навигационные команды
  // генерируются из CATEGORIES, остальные — статические. Иконки выбраны
  // текстовые (Unicode) — так палитра не зависит от иконочного шрифта.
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
      // confirm() — блокирующий, но это осознанное «страшное» действие:
      // проще переспросить, чем потом объяснять потерю заметок.
      if (confirm('Сбросить весь прогресс и заметки? Действие необратимо.')) {
        learned = new Set();
        bookmarks = new Set();
        notes = {};
        // Обязательно чистим и pendingNotes, и таймеры: иначе отложенный
        // commitNote через 400ms вернёт только что сброшенные данные.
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
    // При каждом открытии сбрасываем запрос и выделение — палитра должна
    // открываться в «чистом» состоянии, а не с прошлым поиском.
    paletteInput.value = '';
    paletteActiveIndex = 0;
    renderPalette('');
    // rAF, а не синхронный focus(): элемент только что стал видим (hidden=false),
    // в некоторых браузерах focus() в том же тике не срабатывает до отрисовки.
    requestAnimationFrame(() => paletteInput.focus());
  }
  function closePalette() {
    paletteOverlay.hidden = true;
    paletteInput.blur();
  }
  function renderPalette(query) {
    const q = query.trim().toLowerCase();
    // Поиск по label и hint: пользователь может искать и «тему», и «Ctrl+E».
    paletteFiltered = COMMANDS.filter(c =>
      !q || c.label.toLowerCase().includes(q) || c.hint.toLowerCase().includes(q)
    );
    if (paletteFiltered.length === 0) {
      paletteList.innerHTML = `<li class="palette-empty">Ничего не найдено</li>`;
      return;
    }
    // Клэмпим индекс: после сужения выдачи старый активный элемент может
    // оказаться за пределами нового списка.
    paletteActiveIndex = Math.min(paletteActiveIndex, paletteFiltered.length - 1);
    paletteList.innerHTML = paletteFiltered.map((c, i) => `
      <li class="palette-item ${i === paletteActiveIndex ? 'is-active' : ''}" data-index="${i}" role="option">
        <span class="p-icon">${c.icon}</span>
        <span class="p-label">${c.label}</span>
        <span class="p-hint">${c.hint}</span>
      </li>
    `).join('');
    // Перевешиваем слушателей после каждого рендера: innerHTML заменил DOM,
    // старые узлы (и их слушатели) ушли в GC.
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
      // block: 'nearest' — скроллим только если элемент вне видимой области,
      // чтобы не дёргать список на каждый ArrowDown при длинной выдаче.
      if (i === paletteActiveIndex) li.scrollIntoView({ block: 'nearest' });
    });
  }
  function runPaletteCommand(index) {
    const cmd = paletteFiltered[index];
    if (!cmd) return;
    closePalette();
    // Небольшая задержка, чтобы overlay успел скрыться до выполнения команды.
    // Без неё, например, focus() внутри команды мог бы «побороться» с
    // исчезающим оверлеем и фокус оказался не там.
    setTimeout(() => cmd.action(), 30);
  }
  paletteOpen?.addEventListener('click', openPalette);
  paletteOverlay?.addEventListener('click', (e) => {
    // Закрываем только при клике по подложке, не по самой палитре:
    // e.target === overlay означает, что клик пришёлся мимо внутреннего блока.
    if (e.target === paletteOverlay) closePalette();
  });
  paletteInput?.addEventListener('input', () => {
    // При изменении запроса сбрасываем выделение на первый результат.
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
    // toLowerCase() — чтобы Ctrl+Shift+K тоже работал (e.key в верхнем регистре).
    const isK = e.key.toLowerCase() === 'k';
    // metaKey для macOS (Cmd), ctrlKey для Windows/Linux.
    if ((e.metaKey || e.ctrlKey) && isK) {
      e.preventDefault();
      // Тумблер: повторный Ctrl+K при открытой палитре — закрывает её.
      if (isPaletteOpen()) closePalette();
      else openPalette();
      return;
    }
    const isE = e.key.toLowerCase() === 'e';
    // Ctrl+E только в детальной и только когда она реально видна —
    // иначе экспорт «невидимого» раздела выглядит как магия.
    if ((e.metaKey || e.ctrlKey) && isE && currentDetail && detailView.hidden === false) {
      e.preventDefault();
      exportCurrentAsMarkdown();
      return;
    }
    // Определяем, печатает ли пользователь прямо сейчас, чтобы не перехватывать
    // одиночные клавиши (/, стрелки) в полях ввода и contenteditable.
    const tag = document.activeElement?.tagName;
    const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || document.activeElement?.isContentEditable;

    // Слэш фокусирует поиск, но только если мы не в поле и не в палитре.
    if (e.key === '/' && !isTyping && paletteOverlay.hidden) {
      e.preventDefault();
      searchInput.focus();
      return;
    }
    // Escape в поиске не только снимает фокус, но и сбрасывает фильтр —
    // это удобнее, чем отдельная кнопка «очистить».
    if (e.key === 'Escape' && document.activeElement === searchInput) {
      searchInput.value = '';
      filterMode = 'all';
      updateFilterPills();
      applyFilter();
      searchInput.blur();
      return;
    }
    // Дальше — только навигация стрелками по плиткам. Она имеет смысл лишь на
    // главной (detailView скрыт), при закрытой палитре и не в режиме ввода.
    if (!detailView.hidden || isPaletteOpen() || isTyping) return;
    if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;

    // Берём только видимые плитки: скрытые фильтром не должны получать фокус.
    const visibleCards = Array.from(document.querySelectorAll('.hex-slot:not(.is-hidden) .hex-card'));
    if (visibleCards.length === 0) return;

    const currentIndex = visibleCards.findIndex(c => c === document.activeElement);
    let nextIndex;
    // Поддерживаем и горизонтальные, и вертикальные стрелки: сетка flex-wrap,
    // поэтому колонок переменное число, и строгая привязка «вправо = +1 по
    // строке» тут не работает. Для простоты и предсказуемости ArrowDown
    // ведёт себя как ArrowRight, ArrowUp — как ArrowLeft.
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      // currentIndex === -1 — фокус нигде; тогда стартуем с первой карточки.
      // Иначе по кругу через модуль.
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
