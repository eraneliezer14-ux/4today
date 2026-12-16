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
  // Browsers built into other apps (Google app, Instagram, Facebook, TikTok...) cannot add to the home screen.
  const isGoogleApp = /\bGSA\//.test(ua);
  const isInApp = isGoogleApp || /FBAN|FBAV|FB_IAB|Instagram|Snapchat|TikTok|musical_ly|BytedanceWebview|LinkedInApp|Line\/|Twitter|WhatsApp|; wv\)/i.test(ua);
  const isIOSOtherBrowser = isIOS && /CriOS|EdgiOS|FxiOS|OPiOS/.test(ua);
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
    const COPY_ICON = '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>';
    const browserName = isIOS ? 'ספארי' : 'כרום';
    if (isInApp) {
      steps = `
        <p class="install-warn">${isGoogleApp ? 'הדף פתוח עכשיו בתוך אפליקציית Google' : 'הדף פתוח עכשיו בתוך אפליקציה אחרת'}, ומשם אי אפשר להוסיף למסך הבית. צריך לפתוח אותו ב${browserName}.</p>
        <ol class="install-steps">
          <li><span class="step-ico">${COPY_ICON}</span><span>מעתיקים את הקישור <button class="btn btn-primary install-copy" id="install-copy" type="button">העתקת הקישור</button></span></li>
          <li><span class="step-ico step-num">2</span><span>פותחים את <b>${browserName}</b>, מדביקים בשורת הכתובת ונכנסים</span></li>
          <li><span class="step-ico">${SHARE_ICON}</span><span>${isIOS ? 'שם לוחצים <b>שיתוף</b> ← <b>"הוספה למסך הבית"</b>' : 'שם פותחים את התפריט ⋮ ← <b>"התקנת אפליקציה"</b>'}</span></li>
        </ol>
        <p class="install-link" dir="ltr">${location.href.split('?')[0]}</p>`;
    } else if (isIOSOtherBrowser) {
      steps = `
        <ol class="install-steps">
          <li><span class="step-ico">${SHARE_ICON}</span><span>לוחצים על כפתור <b>השיתוף</b> שליד שורת הכתובת</span></li>
          <li><span class="step-ico">${PLUS_ICON}</span><span>בוחרים <b>"הוספה למסך הבית"</b> (אולי צריך לגלול למטה)</span></li>
          <li><span class="step-ico step-num">✓</span><span>לוחצים <b>"הוסף"</b>, ופותחים את 4today מהאייקון במסך הבית</span></li>
        </ol>
        <p class="install-note">לא מוצאים? פותחים את הקישור ב<b>ספארי</b> ושם לוחצים שיתוף ← "הוספה למסך הבית".</p>`;
    } else if (isIOS) {
      steps = `
        <ol class="install-steps">
          <li><span class="step-ico">${SHARE_ICON}</span><span>לוחצים על כפתור <b>השיתוף</b> בדפדפן (אם לא רואים אותו, לוחצים קודם על <b>⋯</b>)</span></li>
          <li><span class="step-ico">${PLUS_ICON}</span><span>בוחרים <b>"הוספה למסך הבית"</b> (אולי צריך לגלול למטה)</span></li>
          <li><span class="step-ico step-num">✓</span><span>לוחצים <b>"הוסף"</b>, ופותחים את 4today מהאייקון במסך הבית</span></li>
        </ol>
        <p class="install-note">אין "הוספה למסך הבית"? כנראה הדף נפתח מתוך אפליקציה אחרת: פותחים אותו ב<b>ספארי</b> עצמו (סמל המצפן) ומנסים שוב. חשוב להתקין לפני שמתחילים, כי באייפון הרשימה בדפדפן והרשימה באפליקציה שמורות בנפרד.</p>`;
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
    const copyBtn = wrap.querySelector('#install-copy');
    if (copyBtn) {
      copyBtn.addEventListener('click', async () => {
        const link = location.href.split('?')[0];
        let ok = false;
        try { await navigator.clipboard.writeText(link); ok = true; } catch (_) { /* try the old way */ }
        if (!ok) {
          const t = document.createElement('textarea');
          t.value = link;
          t.setAttribute('readonly', '');
          t.style.position = 'fixed';
          t.style.opacity = '0';
          document.body.appendChild(t);
          t.select();
          t.setSelectionRange(0, link.length);
          try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
          t.remove();
        }
        copyBtn.textContent = ok ? 'הקישור הועתק ✓' : 'מעתיקים את הכתובת למטה';
        copyBtn.classList.toggle('copied', ok);
      });
    }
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

  window.__4todayWeb = { isIOS, isAndroid, isInApp, isGoogleApp, isIOSOtherBrowser, standalone, showInstall: buildInstallCard };
})();
