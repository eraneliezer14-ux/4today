'use strict';
// Phone tests for the web version: iPhone (WebKit, the engine of Safari) and Android (Chromium).
// Usage: node tests/web-tests.js [web folder]   (default: web-dist). Runs headless: nothing shows on screen.
const { webkit, chromium, devices } = require('playwright-core');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DIR = path.resolve(process.argv[2] || path.join(__dirname, '..', 'web-dist'));
const SHOTS = process.env.SHOTS_DIR || path.join(os.tmpdir(), '4today-web-shots');
fs.mkdirSync(SHOTS, { recursive: true });

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/4today') { res.writeHead(301, { Location: '/4today/' }); res.end(); return; }
  if (!u.pathname.startsWith('/4today/')) { res.writeHead(404); res.end(); return; }
  let rel = decodeURIComponent(u.pathname.slice('/4today/'.length)) || 'index.html';
  const file = path.join(DIR, rel);
  if (!file.startsWith(DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
});

let passed = 0;
let failed = 0;
const failures = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function suite(label, browserType, device, extra) {
  const tag = label.toLowerCase().replace(/\W+/g, '-');
  const check = (name, cond, info) => {
    if (cond) { passed++; console.log('  ✔ ' + name); }
    else { failed++; failures.push(label + ': ' + name); console.log('  ✘ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); }
  };
  console.log(`\n=== ${label} ===`);
  const browser = await browserType.launch();
  const context = await browser.newContext({ ...device, locale: 'he-IL', serviceWorkers: 'allow' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const URL0 = `http://localhost:${server.address().port}/4today/`;
  const cur = '.view:not(.leaving-view)';
  const row = (t) => `${cur} .task:not(.leaving):has(.task-text:text-is("${t}"))`;
  const S = () => page.evaluate(() => window.__4today.state());
  const view = () => page.evaluate(() => window.__4today.view());
  const rows = () => page.$$eval(`${cur} .task:not(.leaving) .task-text`, (els) => els.map((e) => e.textContent));
  const waitView = async (k) => { await page.waitForFunction((x) => window.__4today.view() === x, k); await sleep(500); };
  const add = async (t) => { await page.fill(`${cur} .new-input`, t); await page.tap(`${cur} .btn-add`); await sleep(150); };

  await page.goto(URL0);
  await page.waitForSelector('.view .composer');
  await page.waitForFunction(() => document.fonts.status === 'loaded');
  await sleep(1200);

  console.log('1. Opening');
  check('opens as the phone version', await page.evaluate(() => document.documentElement.classList.contains('is-web') && document.documentElement.classList.contains('is-touch')));
  check('Hebrew, right-to-left', await page.evaluate(() => document.documentElement.dir === 'rtl'));
  check('Rubik font loaded', await page.evaluate(() => document.fonts.check('16px Rubik', 'שלום')));
  check('install card shows in the browser', await page.isVisible('#install-sheet'));
  if (extra.ios) check('install card has the iPhone steps', (await page.textContent('#install-sheet')).includes('הוספה למסך הבית'));
  await page.screenshot({ path: path.join(SHOTS, `${tag}-01-install.png`) });
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.install-card')).transform === 'none', null, { timeout: 5000 }).catch(() => {});
  await page.screenshot({ path: path.join(SHOTS, `${tag}-01-install.png`) });
  await page.tap('#install-later');
  await sleep(450);
  check('install card closes', !(await page.isVisible('#install-sheet')));
  check('nothing spills sideways', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  check('menu button is shown', await page.isVisible('#btn-menu'));
  check('side menu is hidden until opened', await page.$eval('#sidebar', (el) => el.getBoundingClientRect().left >= innerWidth - 2));
  await page.screenshot({ path: path.join(SHOTS, `${tag}-01b-empty.png`) });
  check('keyboard does not pop up by itself', await page.evaluate(() => !document.activeElement || !document.activeElement.classList.contains('new-input')));
  check('empty screen text', (await page.textContent(`${cur} .empty-text`)) === 'אין משימות עדיין. מה עושים היום?');

  console.log('2. Tasks');
  await add('שיעורי בית');
  await add('לקנות milk ו-3 לחמניות');
  await add('להתקשר לסבתא');
  check('three tasks added with the Add button', JSON.stringify(await rows()) === JSON.stringify(['שיעורי בית', 'לקנות milk ו-3 לחמניות', 'להתקשר לסבתא']), await rows());
  await page.tap(`${row('להתקשר לסבתא')} .check`);
  await sleep(300);
  check('tapping the circle checks the task', (await S()).tasks[2].done === true);
  check('progress bar updates', (await page.textContent('#progress-text')) === 'הושלמו 1 מתוך 3');
  await page.screenshot({ path: path.join(SHOTS, `${tag}-02-list.png`) });

  console.log('3. Select, delete, undo');
  await page.tap(`${row('לקנות milk ו-3 לחמניות')} .task-text`);
  await sleep(300);
  check('tap selects a task', (await page.evaluate(() => window.__4today.selection())).length === 1);
  check('selected task keeps its name on one line (buttons go underneath)', await page.$eval(`${row('לקנות milk ו-3 לחמניות')}`, (li) => li.querySelector('.task-text').getClientRects().length === 1 && li.querySelector('.task-text').offsetHeight < 32 && li.querySelector('.row-actions').getBoundingClientRect().top > li.querySelector('.task-text').getBoundingClientRect().bottom - 2));
  check('a selected task shows its buttons', await page.isVisible(`${row('לקנות milk ו-3 לחמניות')} .row-time`) && await page.isVisible(`${row('לקנות milk ו-3 לחמניות')} .row-note`));
  await page.tap(`${row('להתקשר לסבתא')} .task-text`);
  await sleep(200);
  check('tapping another task adds it to the selection', (await page.evaluate(() => window.__4today.selection())).length === 2);
  await page.screenshot({ path: path.join(SHOTS, `${tag}-03-selected.png`) });
  await sleep(500); // two quick taps on the same task would be a double-tap
  await page.tap(`${row('להתקשר לסבתא')} .task-text`);
  await sleep(200);
  check('tapping a selected task removes it from the selection', (await page.evaluate(() => window.__4today.selection())).length === 1);
  await page.tap(`${cur} .btn-delete`);
  await sleep(600);
  check('delete removes the selected task', (await rows()).length === 2);
  check('undo message shows', await page.$eval('#toast', (t) => t.classList.contains('show')));
  await page.tap('#toast-undo');
  await sleep(400);
  check('undo brings it back', (await rows()).join('|') === 'שיעורי בית|לקנות milk ו-3 לחמניות|להתקשר לסבתא');

  console.log('4. Subtasks and going back');
  const hw = (await S()).tasks[0];
  const box = await page.$eval(`${row('שיעורי בית')} .task-text`, (el) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.touchscreen.tap(box.x, box.y);
  await sleep(120);
  await page.touchscreen.tap(box.x, box.y);
  await waitView(hw.id);
  check('double-tap opens the subtasks screen', (await view()) === hw.id);
  check('big header steps aside inside a task', !(await page.isVisible('.hero')));
  await add('אנגלית - אופק');
  await add('שפה - עמוד 41');
  check('subtasks added', (await rows()).join('|') === 'אנגלית - אופק|שפה - עמוד 41');
  await page.screenshot({ path: path.join(SHOTS, `${tag}-04-subtasks.png`) });
  await page.goBack();
  await waitView('main');
  check('the phone Back button goes back inside the app', (await view()) === 'main' && page.url().startsWith(URL0));
  check('main row shows 0/2', (await page.textContent(`${row('שיעורי בית')} .sub-count`)) === '0/2');

  console.log('5. Side menu');
  await page.tap('#btn-menu');
  const slid = await page.waitForFunction(() => { const r = document.getElementById('sidebar').getBoundingClientRect(); return r.right <= innerWidth + 1 && r.left < innerWidth - 100; }, null, { timeout: 5000 }).then(() => true, () => false);
  check('menu slides in', slid);
  check('menu covers the top buttons', await page.evaluate(() => { const r = document.getElementById('btn-back').getBoundingClientRect(); const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!el && !!el.closest('#sidebar'); }) || await page.evaluate(() => document.getElementById('btn-back').getBoundingClientRect().right < document.getElementById('sidebar').getBoundingClientRect().left));
  await page.screenshot({ path: path.join(SHOTS, `${tag}-05-menu.png`) });
  await page.tap('#side-list .side-item:has-text("שיעורי בית")');
  await waitView(hw.id);
  check('tapping a task in the menu opens it', (await view()) === hw.id);
  check('menu closes after choosing', !(await page.evaluate(() => document.body.classList.contains('drawer-open'))));
  await page.tap(`${cur} .crumb`);
  await waitView('main');

  console.log('6. Time');
  await page.tap(`${row('לקנות milk ו-3 לחמניות')} .task-text`);
  await sleep(200);
  await page.tap(`${row('לקנות milk ו-3 לחמניות')} .row-time`);
  await sleep(300);
  check('time box opens', await page.isVisible('#time-modal'));
  check('the number keypad is used', (await page.getAttribute('#time-input', 'inputmode')) === 'numeric');
  check('time box is focused for typing', await page.evaluate(() => document.activeElement && document.activeElement.id === 'time-input'));
  await page.keyboard.type('1730');
  await page.screenshot({ path: path.join(SHOTS, `${tag}-06-time.png`) });
  await page.tap('#time-ok');
  await sleep(300);
  await page.tap(`${cur} .composer`).catch(() => {});
  await sleep(200);
  const chips = await page.$eval(`${row('לקנות milk ו-3 לחמניות')}`, (li) => { const a = li.querySelector('.row-time').getBoundingClientRect(); const b = li.querySelector('.row-note').getBoundingClientRect(); return { a: [a.left, a.right], b: [b.left, b.right], w: a.width }; });
  check('time button is wide enough for the time', chips.w >= 60, chips);
  check('time saved and shown', (await S()).tasks[1].time === '17:30' && (await page.textContent(`${row('לקנות milk ו-3 לחמניות')} .row-time .time-text`)) === '17:30');

  console.log('7. Notes');
  await page.tap(`${row('לקנות milk ו-3 לחמניות')} .row-note`);
  await waitView('note:' + (await S()).tasks[1].id);
  check('notes page opens', (await view()).startsWith('note:'));
  await page.tap(`${cur} .note-editor`);
  await page.tap(`${cur} .nt-btn[data-val="h1"]`);
  await page.keyboard.type('רשימת קניות');
  await page.keyboard.press('Enter');
  await page.tap(`${cur} .nt-btn[data-cmd="bold"]`);
  await page.keyboard.type('חלב');
  await page.tap(`${cur} .nt-btn[data-cmd="bold"]`);
  await page.keyboard.press('Enter');
  await page.tap(`${cur} .nt-btn[data-cmd="checklist"]`);
  await page.keyboard.type('ביצים');
  await sleep(600);
  const html = await page.evaluate(() => window.__4today.noteHTML());
  check('heading works', /<h1>רשימת קניות<\/h1>/.test(html), html);
  check('bold works', /<(b|strong)>חלב<\/(b|strong)>|font-weight: (bold|700)[^>]*>חלב/.test(html), html);
  check('checklist works', /class="checklist"/.test(html) && html.includes('ביצים'), html);
  check('note toolbar fits by scrolling sideways', await page.$eval(`${cur} .note-toolbar`, (t) => t.getBoundingClientRect().width <= innerWidth));
  await page.screenshot({ path: path.join(SHOTS, `${tag}-07-note.png`) });
  await page.tap(`${cur} .crumb`);
  await waitView('main');
  check('note saved', ((await S()).tasks[1].note || '').includes('רשימת קניות'));

  console.log('8. Alert when the time arrives');
  await page.evaluate(() => window.__4today.checkRemindersAt('2026-12-16T17:30:05'));
  await sleep(700);
  check('alert banner shows inside the app', await page.isVisible('#reminder') && (await page.textContent('#reminder-body')) === 'יש לך עכשיו לקנות milk ו-3 לחמניות!');
  await page.screenshot({ path: path.join(SHOTS, `${tag}-08-reminder.png`) });
  await page.tap('#reminder-open');
  await sleep(600);
  check('tapping "open" selects the task', (await page.evaluate(() => window.__4today.selection())).includes((await S()).tasks[1].id));

  console.log('9. Drag to reorder (handle)');
  await page.evaluate(() => { document.querySelector('.view:not(.leaving-view)').scrollTop = 0; });
  await sleep(1500);
  const g = await page.$eval(`${row('להתקשר לסבתא')} .grip`, (el) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  const top = await page.$eval(`${row('שיעורי בית')}`, (el) => el.getBoundingClientRect().top + 6);
  await page.evaluate(async ({ g, top }) => {
    const grip = [...document.querySelectorAll('.view:not(.leaving-view) .task')].find((li) => li.querySelector('.task-text').textContent === 'להתקשר לסבתא').querySelector('.grip');
    const ev = (type, y, target) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'touch', pointerId: 7, isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: g.x, clientY: y }));
    ev('pointerdown', g.y, grip);
    for (let i = 1; i <= 12; i++) { ev('pointermove', g.y + ((top - g.y) * i) / 12, window); await new Promise((r) => setTimeout(r, 16)); }
    ev('pointerup', top, window);
  }, { g, top });
  await sleep(500);
  check('dragging by the handle moves the task to the top', (await rows())[0] === 'להתקשר לסבתא', await rows());

  console.log('10. Saved on the phone');
  await page.reload();
  await page.waitForSelector('.view .composer');
  await sleep(1200);
  if (await page.isVisible('#install-sheet')) { await page.tap('#install-later'); await sleep(400); }
  const re = await S();
  check('tasks are still there after reopening', re.tasks.map((t) => t.text).join('|') === 'להתקשר לסבתא|שיעורי בית|לקנות milk ו-3 לחמניות');
  check('time, note and subtasks kept', re.tasks[2].time === '17:30' && (re.tasks[2].note || '').includes('חלב') && re.tasks[1].subtasks.length === 2);
  await page.tap('#btn-theme');
  await sleep(500);
  await page.screenshot({ path: path.join(SHOTS, `${tag}-09-dark.png`) });

  if (extra.offline) {
    console.log('11. Works without internet');
    const ready = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return !!r.active; });
    check('offline helper is installed', ready);
    await page.reload();
    await page.waitForSelector('.view .composer');
    check('the offline helper controls the page', await page.evaluate(() => !!navigator.serviceWorker.controller));
    await context.setOffline(true);
    await page.reload();
    await page.waitForSelector('.view .composer');
    await sleep(800);
    check('opens with no internet, tasks there', (await S()).tasks.length === 3 && await page.evaluate(() => document.fonts.check('16px Rubik')));
    await context.setOffline(false);
    const man = await page.evaluate(async () => (await fetch('manifest.webmanifest')).json());
    check('install info (manifest) is valid', man.display === 'standalone' && man.icons.some((i) => i.purpose === 'maskable') && man.start_url === './');
  }
  check('no script errors', errors.length === 0, errors);
  await browser.close();
}

// The install card must give the right steps in each browser.
async function installVariants() {
  console.log('\n=== Install card in different browsers ===');
  const check = (name, cond, info) => {
    if (cond) { passed++; console.log('  ✔ ' + name); }
    else { failed++; failures.push('install: ' + name); console.log('  ✘ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); }
  };
  const URL0 = `http://localhost:${server.address().port}/4today/`;
  const iosBase = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
  const cases = [
    { name: 'iPhone, Google app', bt: webkit, dev: devices['iPhone 15'], ua: iosBase + ' GSA/350.0.698229154 Mobile/15E148 Safari/604.1', expect: 'inapp', want: 'אפליקציית Google' },
    { name: 'iPhone, Chrome', bt: webkit, dev: devices['iPhone 15'], ua: iosBase + ' CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1', expect: 'other', want: 'ליד שורת הכתובת' },
    { name: 'iPhone, Safari', bt: webkit, dev: devices['iPhone 15'], ua: null, expect: 'safari', want: 'סמל המצפן' },
    { name: 'Android, Instagram', bt: chromium, dev: devices['Pixel 7'], ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 Instagram 350.0.0.0', expect: 'inapp', want: 'בכרום' },
  ];
  for (const c of cases) {
    const browser = await c.bt.launch();
    const context = await browser.newContext({ ...c.dev, ...(c.ua ? { userAgent: c.ua } : {}) });
    const page = await context.newPage();
    await page.goto(URL0);
    await page.waitForSelector('#install-sheet', { timeout: 8000 }).catch(() => {});
    const text = (await page.textContent('#install-sheet').catch(() => '')) || '';
    check(`${c.name}: right steps shown`, text.includes(c.want), text.slice(0, 120));
    if (c.expect === 'inapp') {
      check(`${c.name}: says to open in another browser`, text.includes('אי אפשר להוסיף למסך הבית'));
      await page.waitForFunction(() => getComputedStyle(document.querySelector('.install-card')).transform === 'none', null, { timeout: 5000 }).catch(() => {});
      await page.tap('#install-copy');
      await page.waitForTimeout(400);
      const label = await page.textContent('#install-copy');
      check(`${c.name}: copy-link button answers`, label === 'הקישור הועתק ✓' || label === 'מעתיקים את הכתובת למטה', label);
      check(`${c.name}: the link is written out too`, (await page.textContent('.install-link')) === URL0);
      await page.screenshot({ path: path.join(SHOTS, `install-${c.name.replace(/\W+/g, '-')}.png`) });
    }
    await browser.close();
  }
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    await suite('iPhone 15 (Safari engine)', webkit, devices['iPhone 15'], { ios: true });
    await suite('Android Pixel 7 (Chrome)', chromium, devices['Pixel 7'], { offline: true });
    await installVariants();
  } catch (err) {
    console.error('TEST CRASH', err.message.split('\n')[0]);
    failed++;
  }
  server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failures.length) console.log('FAILED: ' + failures.join(' | '));
  process.exit(failed ? 1 : 0);
})();
