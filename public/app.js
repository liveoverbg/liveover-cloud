const DB_NAME = 'liveover-local';
const DB_VERSION = 1;
const STORE_NAME = 'videos';
const PROFILE_KEY = 'liveover-profile';
const PREFERENCES_KEY = 'liveover-preferences';
const app = document.querySelector('#app');
let database;
let cameraStream;
let recorder;
let cameraFacing = 'user';
let recordingCountdown;
let recordingChunks = [];
let objectUrls = [];
const playbackTrackers = new Map();

const icons = {
  home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  inbox: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14H4zM4 14h4l2 3h4l2-3h4"/></svg>',
  profile: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.5-7 8-7s8 3 8 7"/></svg>',
  heart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 8.8c0 5-8.8 10.2-8.8 10.2S3.2 13.8 3.2 8.8A4.7 4.7 0 0 1 12 6.2a4.7 4.7 0 0 1 8.8 2.6Z"/></svg>',
  comment: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a8 8 0 0 1-8 8 9 9 0 0 1-4-.9L3 20l1.4-4.4a8 8 0 1 1 15.6-4.1Z"/></svg>',
  bookmark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h12v17l-6-4-6 4z"/></svg>',
  share: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3m-5 5 5-5 5 5M5 13v7h14v-7"/></svg>',
  settings: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-6v3m0 14v3m10-10h-3M5 12H2m17.1-7.1L17 7m-10 10-2.1 2.1M19.1 19.1 17 17M7 7 4.9 4.9"/></svg>',
};

function openDatabase() {
  if (database) return Promise.resolve(database);
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => {
      database = request.result;
      resolve(database);
    };
    request.onerror = () => reject(request.error);
  });
}

async function storeVideo(video) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).put(video);
    transaction.oncomplete = () => resolve(video);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

async function getVideos() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_NAME).objectStore(STORE_NAME).getAll();
    request.onsuccess = () => resolve(request.result.sort((a, b) => b.createdAt - a.createdAt));
    request.onerror = () => reject(request.error);
  });
}

async function removeVideo(id) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).delete(id);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
  });
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function profile() {
  try {
    const saved = localStorage.getItem(PROFILE_KEY);
    if (!saved) return { name: 'Твоят профил', bio: '' };
    const parsed = JSON.parse(saved);
    if (!parsed || typeof parsed.name !== 'string' || typeof parsed.bio !== 'string') {
      throw new TypeError('The saved profile is invalid.');
    }
    return parsed;
  } catch (error) {
    console.error('liveOVER: local profile could not be read.', error);
    return { name: 'Твоят профил', bio: '' };
  }
}

function playbackPreferences() {
  const defaults = { autoplay: true, muted: true };
  try {
    const saved = localStorage.getItem(PREFERENCES_KEY);
    if (!saved) return defaults;
    const parsed = JSON.parse(saved);
    if (typeof parsed.autoplay !== 'boolean' || typeof parsed.muted !== 'boolean') {
      throw new TypeError('Playback preferences are invalid.');
    }
    return { autoplay: parsed.autoplay, muted: parsed.muted };
  } catch (error) {
    console.error('liveOVER: playback preferences could not be read.', error);
    return defaults;
  }
}

async function flushPlaybackTrackers() {
  const pending = [...playbackTrackers.values()];
  playbackTrackers.clear();
  await Promise.all(pending.map(async ({ video, flush }) => {
    video.pause();
    await flush();
  }));
}

function trackPlayback(card) {
  const video = card.querySelector('video');
  const id = card.dataset.videoCard;
  const tracker = { lastTime: video.currentTime, seconds: 0, queue: Promise.resolve() };
  const flush = () => {
    if (tracker.seconds <= 0) return tracker.queue;
    const seconds = tracker.seconds;
    tracker.seconds = 0;
    tracker.queue = tracker.queue.then(async () => {
      const stored = (await getVideos()).find((item) => item.id === id);
      if (!stored) return;
      stored.watchSeconds = (stored.watchSeconds || 0) + seconds;
      stored.lastWatchedAt = Date.now();
      await storeVideo(stored);
    }).catch((error) => {
      tracker.seconds += seconds;
      setNotice('Историята на гледане не можа да се запази.', true);
      console.error('liveOVER: playback history could not be saved.', error);
    });
    return tracker.queue;
  };
  video.addEventListener('play', () => { tracker.lastTime = video.currentTime; });
  video.addEventListener('timeupdate', () => {
    if (!video.paused) {
      const elapsed = video.currentTime - tracker.lastTime;
      if (elapsed > 0 && elapsed <= 2) tracker.seconds += elapsed;
    }
    tracker.lastTime = video.currentTime;
    if (tracker.seconds >= 5) void flush();
  });
  video.addEventListener('pause', () => { void flush(); });
  video.addEventListener('ended', () => { void flush(); });
  playbackTrackers.set(id, { video, flush });
}

function setNotice(message, isError = false) {
  const notice = document.querySelector('[data-notice], [data-global-notice]');
  if (!notice) return;
  notice.textContent = message;
  notice.dataset.error = String(isError);
}

function navigation(route) {
  const currentRoute = route.split('?')[0];
  const tabs = [
    ['#feed/for-you', icons.home, 'Лента'],
    ['#search', icons.search, 'Търси'],
    ['#camera', icons.plus, 'Създай'],
    ['#messages', icons.inbox, 'Входящи'],
    ['#profile', icons.profile, 'Профил'],
  ];
  return `<nav class="bottom-nav" aria-label="Основна навигация">${tabs.map(([href, icon, label]) =>
    `<a class="nav-item${currentRoute === href || (href === '#feed/for-you' && currentRoute.startsWith('#feed/')) ? ' is-active' : ''}" href="${href}" ${currentRoute === href ? 'aria-current="page"' : ''}><span class="nav-icon">${icon}</span><span>${label}</span></a>`,
  ).join('')}</nav>`;
}

function shell(route, content, title = '') {
  app.innerHTML = `<main class="app-shell${route.startsWith('#feed/') ? ' feed-shell' : ''}">${title ? `<header class="page-header"><a href="#feed/for-you" class="wordmark" aria-label="liveOVER — лента">live<span>OVER</span></a><h1>${title}</h1><a class="icon-button" href="#settings" aria-label="Настройки">${icons.settings}</a></header>` : ''}<div class="page-content">${content}</div><p class="global-notice" data-global-notice role="status" aria-live="polite"></p>${navigation(route)}</main>`;
}

function emptyState(title, detail, action = '') {
  return `<section class="empty-state"><span class="empty-mark" aria-hidden="true">live<span>OVER</span></span><h2>${title}</h2><p>${detail}</p>${action}</section>`;
}

function releaseObjectUrls() {
  objectUrls.forEach((url) => URL.revokeObjectURL(url));
  objectUrls = [];
}

function formatCount(value) {
  return new Intl.NumberFormat('bg-BG', { notation: value >= 1000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(value || 0);
}

function mediaUrl(blob) {
  const url = URL.createObjectURL(blob);
  objectUrls.push(url);
  return url;
}

async function renderFeed(route) {
  await flushPlaybackTrackers();
  releaseObjectUrls();
  const tabs = [
    ['#feed/live', 'LIVE'],
    ['#feed/following', 'Following'],
    ['#feed/friends', 'Приятели'],
    ['#feed/for-you', 'За теб'],
  ];
  const top = `<header class="feed-header"><a class="feed-brand" href="#profile">live<span>OVER</span></a><nav class="feed-tabs" aria-label="Видео канали">${tabs.map(([href, label]) => `<a href="${href}" ${route === href ? 'aria-current="page"' : ''}>${label}</a>`).join('')}</nav><a class="feed-search" href="#search" aria-label="Търсене">${icons.search}</a></header>`;
  shell(route, `${top}<section class="feed-viewport" aria-label="Видео лента"><p class="loading-state" role="status">Зареждане…</p></section>`);
  try {
    const videos = await getVideos();
    const viewport = document.querySelector('.feed-viewport');
    if (!viewport) return;
    const published = videos.filter((video) => !video.draft);
    if (route !== '#feed/for-you') {
      const messages = {
        '#feed/live': ['LIVE скоро', 'Прякото видео, LIVE чатът и поканите за гости изискват свързан сървър и WebRTC услуга.'],
        '#feed/following': ['Твоята Following лента е празна', 'Последването и синхронизирането на създатели изискват профили и API.'],
        '#feed/friends': ['Открий приятели', 'Приятелите и споделените видеа ще се покажат след свързване на профили.'],
      };
      const [heading, description] = messages[route] || messages['#feed/following'];
      viewport.innerHTML = emptyState(heading, description, '<a class="primary-button" href="#camera">Създай видео</a>');
      return;
    }
    if (!published.length) {
      viewport.innerHTML = emptyState('Твоята лента започва тук', 'Качи видео или запиши клип. Публикациите се пазят локално на това устройство.', '<a class="primary-button" href="#camera">Създай първото видео</a>');
      return;
    }
    const preferences = playbackPreferences();
    viewport.innerHTML = published.map((video) => `<article class="video-card" data-video-card="${escapeHtml(video.id)}"><video class="feed-video" src="${mediaUrl(video.blob)}" playsinline ${preferences.muted ? 'muted' : ''} loop preload="metadata" aria-label="${escapeHtml(video.caption || 'Видео от liveOVER')}"></video><div class="video-gradient"></div><button class="play-toggle" type="button" data-action="toggle-play" aria-label="Пауза">Ⅱ</button><div class="video-info"><p class="creator-name">${escapeHtml(profile().name)}</p><p class="video-caption">${escapeHtml(video.caption || '')}</p>${video.tags?.length ? `<p class="video-tags">${video.tags.map((tag) => `<a href="#search?q=${encodeURIComponent(tag)}">#${escapeHtml(tag)}</a>`).join(' ')}</p>` : ''}<button class="sound-toggle" type="button" data-action="sound" aria-label="${preferences.muted ? 'Включи звука' : 'Изключи звука'}">${preferences.muted ? 'Включи звука' : 'Изключи звука'}</button></div><aside class="video-actions" aria-label="Действия с видеото"><button class="action-button${video.liked ? ' is-selected' : ''}" type="button" data-action="like" aria-pressed="${Boolean(video.liked)}" aria-label="Харесай"><span>${icons.heart}</span><small>${formatCount(video.likes || 0)}</small></button><button class="action-button" type="button" data-action="comments" aria-label="Коментари"><span>${icons.comment}</span><small>${formatCount(video.comments?.length || 0)}</small></button><button class="action-button${video.saved ? ' is-selected' : ''}" type="button" data-action="save" aria-pressed="${Boolean(video.saved)}" aria-label="Запази"><span>${icons.bookmark}</span><small>Запази</small></button><button class="action-button${video.reposted ? ' is-selected' : ''}" type="button" data-action="repost" aria-pressed="${Boolean(video.reposted)}" aria-label="Сподели повторно"><span>${icons.share}</span><small>Сподели</small></button><button class="action-button" type="button" data-action="share" aria-label="Сподели видеото"><span>${icons.share}</span><small>Изпрати</small></button></aside></article>`).join('');
    observeVideos();
  } catch (error) {
    const viewport = document.querySelector('.feed-viewport');
    if (viewport) viewport.innerHTML = emptyState('Неуспешно зареждане', 'Локалното хранилище не е достъпно. Провери настройките за съхранение на браузъра.');
    console.error('liveOVER: video storage could not be opened.', error);
  }
}

function observeVideos() {
  const cards = [...document.querySelectorAll('.video-card')];
  const observer = new IntersectionObserver((entries) => {
    entries.forEach(({ target, isIntersecting }) => {
      const video = target.querySelector('video');
      if (isIntersecting && playbackPreferences().autoplay) video.play().catch(() => {});
      else video.pause();
    });
  }, { threshold: 0.65 });
  cards.forEach((card) => {
    observer.observe(card);
    trackPlayback(card);
    card.querySelector('video').addEventListener('click', () => {
      const button = card.querySelector('[data-action="toggle-play"]');
      if (card.querySelector('video').paused) card.querySelector('video').play().catch(() => {});
      else card.querySelector('video').pause();
      button.textContent = card.querySelector('video').paused ? '▶' : 'Ⅱ';
      button.setAttribute('aria-label', card.querySelector('video').paused ? 'Възпроизвеждане' : 'Пауза');
    });
  });
}

function parseTags(text) {
  return [...new Set([...text.matchAll(/#([\p{L}\p{N}_]+)/gu)].map((match) => match[1]))];
}

async function renderCreate() {
  releaseObjectUrls();
  shell('#camera', `<section class="create-page">
    <div class="create-mode-switch" role="tablist" aria-label="Режим на създаване">
      <button class="mode-button is-active" type="button" role="tab" aria-selected="true" data-mode="camera">КАМЕРА</button>
      <button class="mode-button" type="button" role="tab" aria-selected="false" data-mode="live">LIVE</button>
      <button class="mode-button" type="button" role="tab" aria-selected="false" data-mode="shop">SHOP</button>
    </div>
    <div class="camera-panel">
      <video class="camera-preview" autoplay muted playsinline hidden aria-label="Преглед от камерата"></video>
      <div class="camera-placeholder"><span aria-hidden="true">${icons.plus}</span><p>Създай видео</p><small>Използвай камерата или избери клип от устройството.</small></div>
    </div>
    <p class="notice" data-notice role="status">Камерата е изключена.</p>
    <div class="camera-controls">
      <button class="primary-button" type="button" data-action="start-camera">Включи камера</button>
      <button class="secondary-button" type="button" data-action="flip-camera" disabled>Смени камера</button>
      <label class="record-timer">Таймер преди запис<input id="recording-timer" type="number" min="0" step="1" value="0" inputmode="numeric"></label>
      <button class="record-button" type="button" data-action="record" disabled>Запис</button>
      <button class="secondary-button" type="button" data-action="pause-record" disabled>Пауза</button>
      <button class="secondary-button" type="button" data-action="stop-camera" disabled>Изключи</button>
    </div>
    <form class="upload-form">
      <label class="field-label" for="video-file">Качи видео</label>
      <input id="video-file" name="video" type="file" accept="video/*" required>
      <label class="field-label" for="caption">Описание</label>
      <textarea id="caption" name="caption" maxlength="500" rows="3" placeholder="Опиши видеото…"></textarea>
      <button class="primary-button" type="submit">Публикувай на това устройство</button>
    </form>
    <section class="drafts-section"><h2>Чернови</h2><div class="draft-list"><p class="loading-state">Зареждане…</p></div></section>
  </section>`);
  await renderDrafts();
}

async function renderDrafts() {
  releaseObjectUrls();
  try {
    const drafts = (await getVideos()).filter((video) => video.draft);
    const target = document.querySelector('.draft-list');
    if (!target) return;
    target.innerHTML = drafts.length ? drafts.map((draft) => `<article class="draft-row"><video src="${mediaUrl(draft.blob)}" playsinline controls preload="metadata" aria-label="Чернова"></video><div><strong>${escapeHtml(draft.caption || 'Видео чернова')}</strong><div class="draft-actions"><button class="text-button" data-action="publish-draft" data-id="${escapeHtml(draft.id)}" type="button">Публикувай</button><button class="text-button destructive" data-action="delete-draft" data-id="${escapeHtml(draft.id)}" type="button">Изтрий</button></div></div></article>`).join('') : '<p class="muted-copy">Нямаш запазени чернови.</p>';
  } catch (error) {
    setNotice('Черновите не могат да се заредят.', true);
    console.error('liveOVER: drafts could not be loaded.', error);
  }
}

function unavailablePage(route) {
  const pages = {
    '#messages': ['Входящи', 'Личните съобщения, известията и груповите чатове изискват защитен профил и сървър.'],
    '#shop': ['SHOP', 'Каталогът, количката, поръчките и Shop LIVE изискват свързана търговска услуга.'],
    '#settings': ['Настройки', 'Настройките на профила се пазят само на това устройство. Защитен вход, поверителност и изтриване на акаунт изискват сървър.'],
  };
  const [title, description] = pages[route];
  const preferences = route === '#settings' ? playbackPreferences() : null;
  shell(route, `<section class="settings-page">${emptyState(title, description)}${route === '#settings' ? `<form class="profile-form"><label class="field-label" for="profile-name">Име</label><input id="profile-name" name="name" maxlength="40" value="${escapeHtml(profile().name)}" required><label class="field-label" for="profile-bio">Описание на профила</label><textarea id="profile-bio" name="bio" maxlength="160" rows="3">${escapeHtml(profile().bio)}</textarea><fieldset class="preferences-fieldset"><legend>Възпроизвеждане</legend><label class="preference-row"><input name="autoplay" type="checkbox" ${preferences.autoplay ? 'checked' : ''}>Автоматично възпроизвеждане в лентата</label><label class="preference-row"><input name="muted" type="checkbox" ${preferences.muted ? 'checked' : ''}>Започвай видеата без звук</label></fieldset><button class="primary-button" type="submit">Запази на устройството</button><p class="notice" data-notice role="status" aria-live="polite"></p></form><p class="privacy-note">Това не създава акаунт и не синхронизира информация с други устройства.</p>` : ''}</section>`, title);
}

async function renderSearch(query = '') {
  releaseObjectUrls();
  shell('#search', `<section class="search-page"><form class="search-form"><label class="sr-only" for="search-input">Търси видеа и хаштагове</label><input id="search-input" name="q" type="search" value="${escapeHtml(query)}" placeholder="Търси видеа и #хаштагове"><button class="primary-button" type="submit">Търси</button></form><div class="search-results" aria-live="polite"><p class="loading-state">Зареждане…</p></div></section>`, 'Търсене');
  try {
    const videos = (await getVideos()).filter((video) => !video.draft);
    const queryValue = query.toLocaleLowerCase('bg').replace(/^#/, '');
    const results = videos.filter((video) => !queryValue || `${video.caption} ${(video.tags || []).join(' ')}`.toLocaleLowerCase('bg').includes(queryValue));
    const container = document.querySelector('.search-results');
    if (!container) return;
    container.innerHTML = results.length
      ? `<div class="search-grid">${results.map((video) => `<a class="search-tile" href="#feed/for-you" data-video-id="${escapeHtml(video.id)}"><video src="${mediaUrl(video.blob)}" muted playsinline preload="metadata" aria-label="${escapeHtml(video.caption || 'Видео')}"></video><span>${escapeHtml(video.caption || 'Видео')}</span></a>`).join('')}</div>`
      : emptyState(query ? 'Няма резултати' : 'Откривай видеа', query ? 'Няма съвпадащи видеа сред публикациите на това устройство.' : 'Търси в описанията и хаштаговете на локално запазените видеа.');
  } catch (error) {
    setNotice('Търсенето не е достъпно.', true);
    console.error('liveOVER: search could not load local videos.', error);
  }
}

async function renderProfile() {
  releaseObjectUrls();
  try {
    const videos = await getVideos();
    const own = profile();
    const published = videos.filter((video) => !video.draft);
    const saved = published.filter((video) => video.saved);
    shell('#profile', `<section class="profile-page"><div class="profile-avatar" aria-hidden="true">${escapeHtml((own.name || 'L').slice(0, 1).toLocaleUpperCase('bg'))}</div><h1>${escapeHtml(own.name)}</h1><p class="profile-bio">${escapeHtml(own.bio || 'Добави описание в настройките на профила.')}</p><p class="profile-stats"><span><strong>${published.length}</strong> видеа</span><span><strong>${saved.length}</strong> запазени</span></p><div class="profile-links"><a class="secondary-button" href="#settings">Редактирай профил</a><a class="secondary-button" href="#camera">Чернови и създаване</a><a class="secondary-button" href="#history">История на гледане</a></div><h2>Твоите видеа</h2>${published.length ? `<div class="search-grid">${published.map((video) => `<div class="search-tile"><video src="${mediaUrl(video.blob)}" muted playsinline controls preload="metadata" aria-label="${escapeHtml(video.caption || 'Видео')}"></video><span>${escapeHtml(video.caption || 'Видео')}</span><button class="text-button destructive" data-action="delete-post" data-id="${escapeHtml(video.id)}" type="button">Изтрий видеото</button></div>`).join('')}</div>` : '<p class="muted-copy">Все още няма публикувани видеа.</p>'}<h2>Запазени видеа</h2>${saved.length ? `<div class="search-grid">${saved.map((video) => `<div class="search-tile"><video src="${mediaUrl(video.blob)}" muted playsinline controls preload="metadata" aria-label="${escapeHtml(video.caption || 'Запазено видео')}"></video><span>${escapeHtml(video.caption || 'Запазено видео')}</span></div>`).join('')}</div>` : '<p class="muted-copy">Нямаш запазени видеа.</p>'}<p class="privacy-note">Локален профил само за това устройство. Това не е удостоверен или синхронизиран акаунт.</p></section>`, 'Профил');
  } catch (error) {
    shell('#profile', emptyState('Профилът не се зареди', 'Провери локалното хранилище на браузъра.'), 'Профил');
    console.error('liveOVER: profile could not load local videos.', error);
  }
}

async function renderHistory() {
  releaseObjectUrls();
  try {
    const videos = (await getVideos())
      .filter((video) => !video.draft && video.lastWatchedAt)
      .sort((a, b) => b.lastWatchedAt - a.lastWatchedAt);
    shell('#history', `<section class="history-page">${videos.length ? `<div class="search-grid">${videos.map((video) => `<article class="search-tile"><video src="${mediaUrl(video.blob)}" muted playsinline controls preload="metadata" aria-label="${escapeHtml(video.caption || 'Видео от историята')}"></video><span>${escapeHtml(video.caption || 'Видео')}</span><span class="history-meta">Гледано ${Math.floor(video.watchSeconds || 0)} сек.</span></article>`).join('')}</div>` : emptyState('Историята е празна', 'Гледаните видеа ще се запазват само на това устройство.')}</section>`, 'История');
  } catch (error) {
    shell('#history', emptyState('Историята не се зареди', 'Локалното хранилище не е достъпно.'), 'История');
    console.error('liveOVER: viewing history could not be loaded.', error);
  }
}

async function renderRoute() {
  await flushPlaybackTrackers();
  stopCamera();
  releaseObjectUrls();
  const route = location.hash || '#feed/for-you';
  if (route.startsWith('#feed/')) return renderFeed(route);
  if (route.startsWith('#search')) return renderSearch(new URLSearchParams(route.split('?')[1] || '').get('q') || '');
  if (route === '#camera') return renderCreate();
  if (route === '#profile') return renderProfile();
  if (route === '#history') return renderHistory();
  if (['#settings', '#messages', '#shop'].includes(route)) return unavailablePage(route);
  location.hash = '#feed/for-you';
}

function stopCamera() {
  if (recordingCountdown) {
    clearInterval(recordingCountdown);
    recordingCountdown = undefined;
  }
  if (recorder?.state === 'recording') recorder.stop();
  if (recorder?.state === 'paused') recorder.stop();
  recorder = undefined;
  if (cameraStream) cameraStream.getTracks().forEach((track) => track.stop());
  cameraStream = undefined;
}

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    setNotice('Камерата не се поддържа. Използвай качване на видео.', true);
    return;
  }
  if (cameraStream) return;
  const startButton = document.querySelector('[data-action="start-camera"]');
  if (startButton) startButton.disabled = true;
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: cameraFacing } }, audio: true });
    const preview = document.querySelector('.camera-preview');
    if (!preview) return stopCamera();
    preview.srcObject = cameraStream;
    preview.hidden = false;
    document.querySelector('.camera-placeholder')?.classList.add('is-hidden');
    await preview.play();
    document.querySelector('[data-action="record"]').disabled = !window.MediaRecorder;
    document.querySelector('[data-action="flip-camera"]').disabled = false;
    document.querySelector('[data-action="stop-camera"]').disabled = false;
    setNotice('Камерата е включена. Натисни „Запис“, за да започнеш.');
  } catch (error) {
    const reasons = { NotAllowedError: 'Разреши достъпа до камерата и микрофона в браузъра.', NotFoundError: 'Не е открита камера или микрофон.' };
    setNotice(reasons[error.name] || `Камерата не е достъпна (${error.name}).`, true);
    if (startButton?.isConnected) startButton.disabled = false;
  }
}

async function flipCamera() {
  if (!cameraStream) return setNotice('Първо включи камерата.', true);
  if (recorder?.state === 'recording' || recorder?.state === 'paused') {
    return setNotice('Спри записа, преди да смениш камерата.', true);
  }
  const previousFacing = cameraFacing;
  const preview = document.querySelector('.camera-preview');
  stopCamera();
  if (preview) preview.srcObject = null;
  cameraFacing = previousFacing === 'user' ? 'environment' : 'user';
  await startCamera();
  if (!cameraStream) {
    cameraFacing = previousFacing;
    await startCamera();
    setNotice('Не можа да се смени камерата. Възстановена е предишната камера.', true);
  }
}

function startRecording() {
  const input = document.querySelector('#recording-timer');
  const seconds = Number(input?.value || 0);
  if (!Number.isInteger(seconds) || seconds < 0) {
    setNotice('Въведи цяло число от секунди за таймера.', true);
    return;
  }
  if (seconds === 0) return beginRecording();
  let remaining = seconds;
  const button = document.querySelector('[data-action="record"]');
  button.disabled = true;
  setNotice(`Записът започва след ${remaining} сек.`);
  recordingCountdown = setInterval(() => {
    remaining -= 1;
    if (remaining <= 0) {
      clearInterval(recordingCountdown);
      recordingCountdown = undefined;
      button.disabled = false;
      beginRecording();
    } else setNotice(`Записът започва след ${remaining} сек.`);
  }, 1000);
}

function beginRecording() {
  if (!cameraStream || !window.MediaRecorder) {
    setNotice('Записът не се поддържа от този браузър.', true);
    return;
  }
  try {
    const mimeType = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/mp4']
      .find((type) => MediaRecorder.isTypeSupported(type));
    recorder = new MediaRecorder(cameraStream, mimeType ? { mimeType } : undefined);
    const currentRecorder = recorder;
    recordingChunks = [];
    currentRecorder.addEventListener('dataavailable', (event) => {
      if (event.data.size) recordingChunks.push(event.data);
    });
    currentRecorder.addEventListener('stop', async () => {
      const recordButton = document.querySelector('[data-action="record"]');
      const pauseButton = document.querySelector('[data-action="pause-record"]');
      const flipButton = document.querySelector('[data-action="flip-camera"]');
      if (recordButton) {
        recordButton.disabled = !cameraStream;
        recordButton.textContent = 'Запис';
        delete recordButton.dataset.recording;
      }
      if (pauseButton) {
        pauseButton.disabled = true;
        pauseButton.textContent = 'Пауза';
      }
      if (flipButton) flipButton.disabled = !cameraStream;
      if (!recordingChunks.length) return setNotice('Не беше записан видео файл.', true);
      try {
        await storeVideo({ id: crypto.randomUUID(), createdAt: Date.now(), caption: '', tags: [], blob: new Blob(recordingChunks, { type: currentRecorder.mimeType || 'video/webm' }), draft: true, likes: 0, comments: [] });
        recordingChunks = [];
        setNotice('Видеото е запазено в чернови на това устройство.');
        await renderDrafts();
      } catch (error) {
        setNotice('Черновата не можа да се запази. Освободи място и опитай отново.', true);
        console.error('liveOVER: recorded draft could not be saved.', error);
      }
    }, { once: true });
    currentRecorder.start();
    const recordButton = document.querySelector('[data-action="record"]');
    recordButton.textContent = 'Спри записа';
    recordButton.dataset.recording = 'true';
    document.querySelector('[data-action="pause-record"]').disabled = false;
    document.querySelector('[data-action="flip-camera"]').disabled = true;
    setNotice('Записва се…');
  } catch (error) {
    setNotice(`Записът не може да започне (${error.name}).`, true);
  }
}

async function toggleVideoAction(id, action) {
  const videos = await getVideos();
  const video = videos.find((item) => item.id === id);
  if (!video) return;
  if (action === 'like') {
    video.liked = !video.liked;
    video.likes = Math.max(0, (video.likes || 0) + (video.liked ? 1 : -1));
  } else if (action === 'save') video.saved = !video.saved;
  else if (action === 'repost') video.reposted = !video.reposted;
  await storeVideo(video);
  await renderFeed('#feed/for-you');
}

function openComments(video) {
  const dialog = document.createElement('dialog');
  dialog.className = 'comments-dialog';
  dialog.innerHTML = `<form method="dialog" class="dialog-top"><h2>Коментари</h2><button class="icon-button" aria-label="Затвори">×</button></form><div class="comment-list">${(video.comments || []).map((comment) => `<article class="comment"><strong>${escapeHtml(comment.name)}</strong><p>${escapeHtml(comment.text)}</p>${(comment.replies || []).map((reply) => `<div class="comment-reply"><strong>${escapeHtml(reply.name)}</strong><p>${escapeHtml(reply.text)}</p></div>`).join('')}<button type="button" class="text-button" data-action="reply-comment" data-id="${escapeHtml(comment.id)}">Отговори</button></article>`).join('') || '<p class="muted-copy">Бъди първият, който ще коментира.</p>'}</div><p class="dialog-notice" data-dialog-notice role="status" aria-live="polite"></p><form class="comment-form"><label class="sr-only" for="comment-input">Напиши коментар</label><input id="comment-input" name="comment" maxlength="500" placeholder="Добави коментар…" required><input type="hidden" name="replyTo"><button class="primary-button" type="submit">Изпрати</button></form>`;
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="reply-comment"]');
    if (button) {
      dialog.querySelector('[name="replyTo"]').value = button.dataset.id;
      dialog.querySelector('#comment-input').focus();
      dialog.querySelector('#comment-input').placeholder = 'Напиши отговор…';
    }
  });
  dialog.addEventListener('submit', async (event) => {
    if (!event.target.matches('.comment-form')) return;
    event.preventDefault();
    const form = event.target;
    try {
      const videos = await getVideos();
      const stored = videos.find((item) => item.id === video.id);
      if (!stored) throw new Error('The video no longer exists in local storage.');
      const text = new FormData(form).get('comment').trim();
      const replyTo = new FormData(form).get('replyTo');
      if (replyTo) {
        const parent = stored.comments.find((comment) => comment.id === replyTo);
        if (!parent) throw new Error('The comment being replied to no longer exists.');
        parent.replies = [...(parent.replies || []), { id: crypto.randomUUID(), name: profile().name, text }];
      } else {
        stored.comments = [...(stored.comments || []), { id: crypto.randomUUID(), name: profile().name, text, replies: [] }];
      }
      await storeVideo(stored);
      dialog.close();
      await renderFeed('#feed/for-you');
      openComments(stored);
    } catch (error) {
      dialog.querySelector('[data-dialog-notice]').textContent = 'Коментарът не можа да се запази. Опитай отново.';
      console.error('liveOVER: comment could not be saved.', error);
    }
  });
  document.body.append(dialog);
  dialog.showModal();
  dialog.querySelector('#comment-input').focus();
}

app.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-action]');
  if (button) {
    const action = button.dataset.action;
    const card = button.closest('[data-video-card]');
    const id = button.dataset.id || card?.dataset.videoCard;
    try {
      if (action === 'start-camera') await startCamera();
      if (action === 'stop-camera') {
        stopCamera();
        document.querySelector('.camera-preview').srcObject = null;
        document.querySelector('.camera-preview').hidden = true;
        document.querySelector('.camera-placeholder')?.classList.remove('is-hidden');
        document.querySelector('[data-action="record"]').disabled = true;
        document.querySelector('[data-action="flip-camera"]').disabled = true;
        document.querySelector('[data-action="pause-record"]').disabled = true;
        document.querySelector('[data-action="start-camera"]').disabled = false;
        button.disabled = true;
        setNotice('Камерата е изключена.');
      }
      if (action === 'flip-camera') await flipCamera();
      if (action === 'record') {
        if (button.dataset.recording) {
          recorder?.stop();
          delete button.dataset.recording;
          button.textContent = 'Запис';
          button.disabled = true;
        } else startRecording();
      }
      if (action === 'pause-record') {
        if (recorder?.state === 'recording') {
          recorder.pause();
          button.textContent = 'Продължи';
          setNotice('Записът е поставен на пауза.');
        } else if (recorder?.state === 'paused') {
          recorder.resume();
          button.textContent = 'Пауза';
          setNotice('Записът продължава.');
        }
      }
      if (['like', 'save', 'repost'].includes(action)) await toggleVideoAction(id, action);
      if (action === 'comments') {
        const video = (await getVideos()).find((item) => item.id === id);
        if (video) openComments(video);
      }
      if (action === 'sound') {
        const video = card.querySelector('video');
        const wasMuted = video.muted;
        video.muted = !wasMuted;
        try {
          localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ ...playbackPreferences(), muted: video.muted }));
        } catch (error) {
          video.muted = wasMuted;
          throw error;
        }
        button.textContent = video.muted ? 'Включи звука' : 'Изключи звука';
      }
      if (action === 'toggle-play') {
        const video = card.querySelector('video');
        if (video.paused) video.play().catch(() => {});
        else video.pause();
        button.textContent = video.paused ? '▶' : 'Ⅱ';
        button.setAttribute('aria-label', video.paused ? 'Възпроизвеждане' : 'Пауза');
      }
      if (action === 'publish-draft') {
        const video = (await getVideos()).find((item) => item.id === id);
        if (video) {
          video.draft = false;
          await storeVideo(video);
          await renderDrafts();
        }
      }
      if (action === 'delete-draft' || action === 'delete-post') {
        await removeVideo(id);
        await (location.hash === '#profile' ? renderProfile() : renderDrafts());
      }
      if (action === 'share') {
        const video = (await getVideos()).find((item) => item.id === id);
        if (!video) throw new Error('The video is no longer available in local storage.');
        const shareData = { title: 'liveOVER', text: video.caption || 'Виж това видео в liveOVER' };
        const file = new File([video.blob], 'liveover-video', { type: video.blob.type || 'application/octet-stream' });
        if (navigator.share && navigator.canShare?.({ files: [file] })) await navigator.share({ ...shareData, files: [file] });
        else if (navigator.share) await navigator.share(shareData);
        else if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(`${shareData.title}: ${shareData.text}`);
          setNotice('Текстът за споделяне е копиран.');
        } else setNotice('Споделянето не се поддържа от този браузър.', true);
      }
    } catch (error) {
      setNotice('Действието не беше запазено. Опитай отново.', true);
      console.error(`liveOVER: ${action} action failed.`, error);
    }
    return;
  }
  const tile = event.target.closest('[data-video-id]');
  if (tile) {
    event.preventDefault();
    location.hash = '#feed/for-you';
  }
});

app.addEventListener('submit', async (event) => {
  const form = event.target;
  if (form.matches('.upload-form')) {
    event.preventDefault();
    const file = form.elements.video.files[0];
    if (!file || !file.type.startsWith('video/')) return setNotice('Избери валиден видео файл.', true);
    try {
      await storeVideo({ id: crypto.randomUUID(), createdAt: Date.now(), caption: form.elements.caption.value.trim(), tags: parseTags(form.elements.caption.value), blob: file, draft: false, likes: 0, comments: [] });
      form.reset();
      location.hash = '#feed/for-you';
      await renderRoute();
    } catch (error) {
      setNotice('Видеото не можа да се запази. Провери свободното място на устройството.', true);
      console.error('liveOVER: uploaded video could not be saved.', error);
    }
  }
  if (form.matches('.search-form')) {
    event.preventDefault();
    await renderSearch(form.elements.q.value.trim());
  }
  if (form.matches('.profile-form')) {
    event.preventDefault();
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify({ name: form.elements.name.value.trim(), bio: form.elements.bio.value.trim() }));
      localStorage.setItem(PREFERENCES_KEY, JSON.stringify({
        autoplay: form.elements.autoplay.checked,
        muted: form.elements.muted.checked,
      }));
      setNotice('Профилът е запазен на това устройство.');
    } catch (error) {
      setNotice('Профилът не можа да се запази в локалното хранилище.', true);
      console.error('liveOVER: local profile could not be saved.', error);
    }
  }
});

app.addEventListener('click', (event) => {
  const mode = event.target.closest('[data-mode]');
  if (!mode) return;
  if (mode.dataset.mode === 'camera') return;
  if (mode.dataset.mode === 'live') location.hash = '#feed/live';
  if (mode.dataset.mode === 'shop') location.hash = '#shop';
});

window.addEventListener('hashchange', renderRoute);
window.addEventListener('online', () => setNotice('Интернет връзката е възстановена.'));
window.addEventListener('offline', () => setNotice('Офлайн си. Локалните видеа и запазеното приложение остават достъпни.'));
window.addEventListener('pagehide', () => {
  stopCamera();
  void flushPlaybackTrackers();
});
renderRoute();
if (!navigator.onLine) setNotice('Офлайн си. Локалните видеа и запазеното приложение остават достъпни.');

if (window.isSecureContext && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
    .catch((error) => console.warn('liveOVER: service worker registration failed.', error));
}
