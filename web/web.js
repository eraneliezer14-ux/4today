'use strict';
// Phone / browser version of 4today: stands in for the desktop shell (saving, alerts) and handles installing.
(function () {
  const KEY = '4today-data';
  const root = document.documentElement;
  root.classList.add('is-web');
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  if (coarse) root.classList.add('is-touch');
  const ua = navigator.userAgent;
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (standalone) root.classList.add('is-standalone');
  if (isIOS) root.classList.add('is-ios');

  let initial = null;
  try { initial = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (_) { initial = null; }

  const resultListeners = [];
  const openListeners = [];
  let swReg = null;

  function store(text) {
    try { localStorage.setItem(KEY, text); } catch (_) { /* storage full or blocked */ }
  }

  window.fourToday = {
    isWeb: true,
    initialData: initial,
    systemDark: window.matchMedia('(prefers-color-scheme: dark)').matches,
    save: store,
    saveSync: store,
    setTheme(theme) {
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', theme === 'dark' ? '#10131f' : '#eef1f8');
    },
    onNav() {},
    notify(n) {
      const done = (r) => resultListeners.forEach((cb) => cb({ id: n.id, ...r }));
      if (!('Notification' in window) || Notification.permission !== 'granted' || !swReg) {
        done({ ok: false, error: 'no permission', inApp: true });
        return;
      }
      swReg.showNotification(n.title, {
        body: n.body, icon: 'icon-192.png', badge: 'icon-192.png', tag: 'task-' + n.id, data: { id: n.id }, dir: 'rtl', lang: 'he', silent: !!n.silent,
      }).then(() => done({ ok: true }), (err) => done({ ok: false, error: String(err) }));
    },
    onNotifyResult(cb) { resultListeners.push(cb); },
    onOpenItem(cb) { openListeners.push(cb); },
    requestNotifyPermission() {
      try {
        if ('Notification' in window && Notification.permission === 'default' && (standalone || !isIOS)) Notification.requestPermission();
      } catch (_) { /* not available */ }
    },
  };

  // Offline support + alerts through the service worker.
  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('sw.js').then((reg) => { swReg = reg; }).catch(() => {});
    navigator.serviceWorker.ready.then((reg) => { swReg = reg; }).catch(() => {});
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data && e.data.type === 'open-item') openListeners.forEach((cb) => cb(e.data.id));
    });
  }
  // Opened from an alert while the app was closed.
  const openId = new URLSearchParams(location.search).get('open');
  if (openId) window.addEventListener('load', () => setTimeout(() => openListeners.forEach((cb) => cb(openId)), 600));

  // Ask the phone to keep our data even when space is low.
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (_) { /* optional */ }

  // ---------------- "Install the app" card ----------------
  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    const btn = document.getElementById('install-go');
    if (btn) btn.hidden = false;
  });

  const SHARE_ICON = '<svg viewBox="0 0 24 24"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>';
  const PLUS_ICON = '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/></svg>';

  function buildInstallCard() {
    const wrap = document.createElement('div');
    wrap.className = 'install-sheet';
    wrap.id = 'install-sheet';
    let steps;
    if (isIOS) {
      steps = `
        <ol class="install-steps">
          <li><span class="step-ico">${SHARE_ICON}</span><span>לוחצים על כפתור <b>השיתוף</b> בדפדפן (אם לא רואים אותו, לוחצים קודם על <b>⋯</b>)</span></li>
          <li><span class="step-ico">${PLUS_ICON}</span><span>בוחרים <b>"הוספה למסך הבית"</b> (אולי צריך לגלול למטה)</span></li>
          <li><span class="step-ico step-num">✓</span><span>לוחצים <b>"הוסף"</b>, ופותחים את 4today מהאייקון במסך הבית</span></li>
        </ol>
        <p class="install-note">חשוב להתקין לפני שמתחילים: באייפון, הרשימה בדפדפן והרשימה באפליקציה שמורות בנפרד.</p>`;
    } else {
      steps = `
        <ol class="install-steps">
          <li><span class="step-ico">⋮</span><span>פותחים את <b>התפריט</b> של הדפדפן</span></li>
          <li><span class="step-ico">${PLUS_ICON}</span><span>בוחרים <b>"התקנת אפליקציה"</b> או <b>"הוספה למסך הבית"</b></span></li>
        </ol>`;
    }
    wrap.innerHTML = `
      <div class="install-card" role="dialog" aria-modal="true" aria-labelledby="install-title">
        <img class="install-logo" src="icon.svg" alt="">
        <h3 id="install-title">מתקינים את 4today בטלפון</h3>
        <p class="install-sub">כך היא נפתחת כמו אפליקציה רגילה, עם אייקון משלה, ועובדת גם בלי אינטרנט.</p>
        ${steps}
        <div class="install-actions">
          <button class="btn btn-primary" id="install-go" type="button" ${deferredPrompt ? '' : 'hidden'}>התקנה</button>
          <button class="btn btn-ghost" id="install-later" type="button">אחר כך</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add('show'));
    const close = () => {
      wrap.classList.remove('show');
      setTimeout(() => wrap.remove(), 350);
      try { sessionStorage.setItem('4today-install-dismissed', '1'); } catch (_) { /* ignore */ }
    };
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
    wrap.querySelector('#install-later').addEventListener('click', close);
    wrap.querySelector('#install-go').addEventListener('click', async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      try { await deferredPrompt.userChoice; } catch (_) { /* ignore */ }
      deferredPrompt = null;
      close();
    });
  }

  let dismissed = false;
  try { dismissed = sessionStorage.getItem('4today-install-dismissed') === '1'; } catch (_) { /* ignore */ }
  if (!standalone && (isIOS || isAndroid || coarse) && !dismissed) {
    window.addEventListener('load', () => setTimeout(buildInstallCard, 700));
  }

  // Sounds on iPhone only play after the first touch: wake the audio on the first tap.
  window.addEventListener('pointerdown', function wake() {
    window.removeEventListener('pointerdown', wake, true);
    try { if (window.Sounds && window.Sounds.unlock) window.Sounds.unlock(); } catch (_) { /* ignore */ }
  }, true);

  window.__4todayWeb = { isIOS, isAndroid, standalone, showInstall: buildInstallCard };
})();
