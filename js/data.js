export const CATEGORIES = {
  web: {
    title: 'Веб-вёрстка',
    subtitle: 'HTML, CSS, адаптивность и производительность',
    iconClass: 'hex-web',
    // hexHTML хранит разметку плитки целиком (hex-outer > hex-inner > hex-icon).
    // Это нужно, чтобы каждая категория могла задать свой SVG-икон, а общий
    // рендер в JS просто вставлял строку через innerHTML — без ветвлений по id.
    hexHTML: `<div class="hex-outer"><div class="hex-inner"><div class="hex-icon"><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg></div></div></div>`,
    // id секций имеют префикс категории (web-, js-, py-, be-, lx-): они
    // используются как ключи в localStorage для прогресса/заметок/закладок,
    // поэтому менять их нельзя — иначе сохранённое состояние «потеряется».
    // Поле p содержит HTML (<code>), значит рендерить его нужно как HTML,
    // а не как textContent.
    sections: [
      { id: 'web-0', h: 'Семантика и доступность', p: 'Используй <code>&lt;header&gt;</code>, <code>&lt;main&gt;</code>, <code>&lt;nav&gt;</code>, <code>&lt;article&gt;</code>. Добавляй <code>aria-label</code> и не забывай про alt у изображений.' },
      { id: 'web-1', h: 'Flexbox и Grid', p: 'Grid — для двумерных раскладок, Flexbox — для одномерных (меню, кнопки). Не смешивай их без необходимости.' },
      { id: 'web-2', h: 'Адаптивность', p: 'Mobile-first: пиши стили для мобильных, расширяй через <code>@media (min-width)</code>. Учитывай container queries для компонентов.' },
      { id: 'web-3', h: 'Производительность', p: 'Critical CSS — инлайн, остальное — через <code>&lt;link rel="preload"&gt;</code>. Изображения — <code>loading="lazy"</code>, шрифты — <code>font-display: swap</code>.' }
    ]
  },
  js: {
    title: 'JavaScript',
    subtitle: 'От типов до асинхронности и Event Loop',
    iconClass: 'hex-js',
    // Здесь иконка — текстовая («JS»), поэтому hex-icon-text + inline font-size:
    // hex-icon-text в CSS задаёт clamp для крупных иконок, а для двухбуквенного
    // лейбла нужен меньший размер — переопределяем точечно.
    hexHTML: `<div class="hex-outer"><div class="hex-inner"><div class="hex-icon hex-icon-text" style="font-size:1.6rem">JS</div></div></div>`,
    sections: [
      { id: 'js-0', h: 'Типы и приведение', p: '7 примитивов + объекты. Помни про <code>===</code> вместо <code>==</code> и явное приведение через <code>Number()</code>, <code>String()</code>.' },
      { id: 'js-1', h: 'Асинхронность и Event Loop', p: 'Promise, async/await. Event Loop: macrotasks (setTimeout), microtasks (Promise.then), рендер. Микрозадачи всегда первыми.' },
      { id: 'js-2', h: 'Замыкания', p: 'Функция помнит лексическое окружение. Используй для приватности и каррирования, но помни про утечки памяти.' },
      { id: 'js-3', h: 'DOM и события', p: 'Делегирование — обработчик на родителе, ловим через <code>event.target.closest()</code>. <code>stopPropagation</code> — крайний случай.' }
    ]
  },
  python: {
    title: 'Python',
    subtitle: 'Синтаксис, ООП, асинхронность и экосистема',
    iconClass: 'hex-python',
    // SVG-логотип Python двухцветный (два <path> с fill), поэтому stroke не
    // задаём — цвет зашит в fill каждого path.
    hexHTML: `<div class="hex-outer"><div class="hex-inner"><div class="hex-icon"><svg width="44" height="44" viewBox="0 0 24 24" fill="none"><path d="M11.9 2c-4.4 0-4.1 1.9-4.1 1.9l.01 2h4.2v.7H6.1S3 6.2 3 10.6c0 4.4 2.7 4.2 2.7 4.2h1.6v-2s-.1-2.7 2.7-2.7h4.6s2.5.04 2.5-2.4V4.4S17.6 2 11.9 2z" fill="#cbd5e1"/><path d="M12.1 22c4.4 0 4.1-1.9 4.1-1.9l-.01-2h-4.2v-.7h5.9s3.1.4 3.1-4c0-4.4-2.7-4.2-2.7-4.2h-1.6v2s.1 2.7-2.7 2.7H9.3s-2.5-.04-2.5 2.4v3.3S6.4 22 12.1 22z" fill="#facc15"/></svg></div></div></div>`,
    sections: [
      { id: 'py-0', h: 'Синтаксис и PEP8', p: 'Отступы — 4 пробела. Итераторы, генераторы, comprehensions. <code>with</code> для контекстных менеджеров.' },
      { id: 'py-1', h: 'ООП', p: 'Классы, наследование, <code>__slots__</code> для экономии памяти. Магические методы: <code>__repr__</code>, <code>__eq__</code>, <code>__iter__</code>.' },
      { id: 'py-2', h: 'Асинхронность', p: '<code>asyncio</code> + <code>async def</code>. Помни: CPU-bound — в <code>ThreadPoolExecutor</code>, I/O-bound — в <code>asyncio</code>.' },
      { id: 'py-3', h: 'Экосистема', p: '<code>venv</code> для изоляции, <code>poetry</code> / <code>uv</code> для зависимостей. <code>ruff</code> + <code>mypy</code> — база качества.' }
    ]
  },
  backend: {
    title: 'Backend',
    subtitle: 'API, базы данных, аутентификация и деплой',
    iconClass: 'hex-backend',
    // stroke="currentColor" — цвет наследуется от .hex-backend .hex-inner
    // (там задан color: #cbd5e1), так что иконка автоматически подстраивается
    // под тему плитки без дублирования цвета в SVG.
    hexHTML: `<div class="hex-outer"><div class="hex-inner"><div class="hex-icon"><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="4.8" rx="1.4"/><rect x="3" y="9.6" width="18" height="4.8" rx="1.4"/><rect x="3" y="15.2" width="18" height="4.8" rx="1.4"/></svg></div></div></div>`,
    sections: [
      { id: 'be-0', h: 'REST API', p: 'Ресурсы — существительные, методы — HTTP verbs. Статусы: 200/201/204, 400/401/403/404, 500. Версионирование через <code>/v1/</code>.' },
      { id: 'be-1', h: 'Базы данных', p: 'Индексы под <code>WHERE</code> и <code>JOIN</code>. Транзакции — <code>BEGIN/COMMIT/ROLLBACK</code>. Избегай N+1 запросов.' },
      { id: 'be-2', h: 'Аутентификация', p: 'JWT — short-lived access + refresh. Sessions — HttpOnly + SameSite cookie. OAuth2 для соц-логина.' },
      { id: 'be-3', h: 'Деплой', p: 'Docker → CI/CD (GitHub Actions) → staging → prod. Blue-green или canary для безопасных релизов.' }
    ]
  },
  linux: {
    title: 'Терминал Linux',
    subtitle: 'Файлы, текстовые утилиты, процессы и сети',
    iconClass: 'hex-linux',
    // Внутри SVG смешаны currentColor (рамка терминала) и захардкоженный
    // #4ade80 (зелёный «_$»). Сделано намеренно: рамка должна наследовать
    // цвет плитки, а акцент внутри — оставаться зелёным в любой теме.
    hexHTML: `<div class="hex-outer"><div class="hex-inner"><div class="hex-icon"><svg width="42" height="42" viewBox="0 0 24 24" fill="none"><rect x="2.5" y="4" width="19" height="14" rx="2" stroke="currentColor" stroke-width="1.8"/><path d="M9.5 9.2c1.2-.6 2.3-.6 2.5.2.2.9-2.3 1.1-2.1 2.4.2 1 1.5 1.2 2.8.6M11 8v5.6" stroke="#4ade80" stroke-width="1.9" stroke-linecap="round"/></svg></div></div></div>`,
    sections: [
      { id: 'lx-0', h: 'Файловая система', p: 'Иерархия от <code>/</code>: <code>/etc</code> — конфиги, <code>/var</code> — данные, <code>/home</code> — юзеры. Права — <code>chmod/chown</code>.' },
      { id: 'lx-1', h: 'Базовые команды', p: '<code>ls -la</code>, <code>cd</code>, <code>cp -r</code>, <code>mv</code>, <code>rm -rf</code> (осторожно!). <code>man</code> — твой лучший друг.' },
      { id: 'lx-2', h: 'Текстовые утилиты', p: '<code>grep -rn</code>, <code>sed</code>, <code>awk</code>, <code>jq</code> для JSON. Паттерн: <code>find | xargs grep</code>.' },
      { id: 'lx-3', h: 'Сети и процессы', p: '<code>ps aux</code>, <code>top</code>, <code>htop</code>. Порты — <code>ss -tulpn</code>. Соединения — <code>ssh user@host -p 2222</code>.' }
    ]
  }
};

// Плоский список всех секций — нужен для поиска (палитра команд, глобальный
// фильтр) и для подсчёта прогресса: там не должно быть вложенности по категориям.
// categoryId прокидывается в каждую секцию, чтобы из результата поиска можно
// было построить ссылку на детальную страницу категории.
export const ALL_SECTIONS = Object.entries(CATEGORIES).flatMap(([cat, c]) =>
  c.sections.map(s => ({ ...s, categoryId: cat }))
);
// Не константа 20, а производная: при добавлении/удалении секций счётчик
// в прогрессе и палитре обновится сам. Единственный источник правды — CATEGORIES.
export const TOTAL_SECTIONS = ALL_SECTIONS.length;
