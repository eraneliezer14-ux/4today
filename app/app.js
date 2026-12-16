'use strict';
(function () {
  // ------------------------------------------------------------------
  // Bridge to the desktop shell (falls back to a no-op in a plain browser)
  // ------------------------------------------------------------------
  const api = window.fourToday || {
    initialData: null, systemDark: false,
    save() {}, saveSync() {}, setTheme() {}, onNav() {}, notify() {}, onNotifyResult() {}, onOpenItem() {},
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const IS_WEB = !!api.isWeb;
  const isPhone = () => IS_WEB && window.matchMedia('(max-width: 760px)').matches;
  const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
  let lastPointer = coarsePointer ? 'touch' : 'mouse';
  window.addEventListener('pointerdown', (e) => { lastPointer = e.pointerType || 'mouse'; }, true);
  const touchNow = () => lastPointer === 'touch';
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  // ------------------------------------------------------------------
  // Time and notes helpers
  // ------------------------------------------------------------------
  const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
  const NOTE_TAGS = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'H1', 'H2', 'H3', 'P', 'DIV', 'BR', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'HR', 'SPAN', 'FONT']);
  const NOTE_DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'IMG', 'SVG', 'LINK', 'META', 'TEMPLATE', 'VIDEO', 'AUDIO', 'CANVAS', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT']);
  const NOTE_STYLES = ['font-size', 'color', 'background-color'];

  // Notes are stored as simple HTML; only plain formatting survives.
  function sanitizeNote(html) {
    const tpl = document.createElement('template');
    tpl.innerHTML = String(html || '');
    const walk = (node) => {
      for (const child of [...node.childNodes]) {
        if (child.nodeType === 3) continue;
        if (child.nodeType !== 1) { child.remove(); continue; }
        if (NOTE_DROP.has(child.tagName)) { child.remove(); continue; }
        walk(child);
        if (!NOTE_TAGS.has(child.tagName)) { child.replaceWith(...child.childNodes); continue; }
        for (const attr of [...child.attributes]) {
          const n = attr.name.toLowerCase();
          if (n === 'style') {
            const keep = NOTE_STYLES.map((prop) => [prop, child.style.getPropertyValue(prop)]).filter(([, v]) => v && !/url\(|expression/i.test(v));
            child.removeAttribute('style');
            keep.forEach(([prop, v]) => child.style.setProperty(prop, v));
          } else if (n === 'class') {
            const cls = [...child.classList].filter((c) => c === 'checklist' || c === 'checked');
            child.removeAttribute('class');
            if (cls.length) child.className = cls.join(' ');
          } else if (child.tagName === 'FONT' && (n === 'size' || n === 'color')) {
            // keep
          } else if (n === 'dir' && /^(rtl|ltr|auto)$/i.test(attr.value)) {
            // keep
          } else {
            child.removeAttribute(attr.name);
          }
        }
      }
    };
    walk(tpl.content);
    return tpl.innerHTML;
  }

  function noteHasContent(html) {
    if (!html) return false;
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    return tpl.content.textContent.trim() !== '' || !!tpl.content.querySelector('hr');
  }

  // ------------------------------------------------------------------
  // State
  // ------------------------------------------------------------------
  function cleanItem(x, withSubs, seen) {
    if (!x || typeof x !== 'object') return null;
    const text = String(x.text == null ? '' : x.text).trim().slice(0, 300);
    if (!text) return null;
    let id = typeof x.id === 'string' && x.id ? x.id : uid();
    while (seen.has(id)) id = uid();
    seen.add(id);
    const item = { id, text, done: !!x.done };
    if (typeof x.time === 'string' && TIME_RE.test(x.time)) item.time = x.time;
    if (typeof x.note === 'string' && x.note) {
      const note = sanitizeNote(x.note);
      if (noteHasContent(note)) item.note = note;
    }
    if (withSubs) {
      item.subtasks = Array.isArray(x.subtasks)
        ? x.subtasks.map((s) => cleanItem(s, false, seen)).filter(Boolean)
        : [];
      if (item.subtasks.length) item.done = item.subtasks.every((s) => s.done);
    }
    return item;
  }

  function loadState(raw) {
    const d = raw && typeof raw === 'object' ? raw : {};
    const seen = new Set();
    const s = d.settings && typeof d.settings === 'object' ? d.settings : {};
    return {
      version: 1,
      tasks: Array.isArray(d.tasks) ? d.tasks.map((t) => cleanItem(t, true, seen)).filter(Boolean) : [],
      settings: {
        theme: s.theme === 'dark' || s.theme === 'light' ? s.theme : null,
        muted: !!s.muted,
        sidebarCollapsed: !!s.sidebarCollapsed,
      },
      celebrated: !!d.celebrated,
    };
  }

  const state = loadState(api.initialData);

  function serialize() { return JSON.stringify(state); }
  function save() { api.save(serialize()); }

  const findTask = (id) => state.tasks.find((t) => t.id === id);
  function listOf(owner) {
    if (!owner) return state.tasks;
    const t = findTask(owner);
    return t ? t.subtasks : null;
  }
  function findItem(id) {
    for (const t of state.tasks) {
      if (t.id === id) return { item: t, parent: null };
      const s = t.subtasks.find((x) => x.id === id);
      if (s) return { item: s, parent: t };
    }
    return null;
  }
  function syncParent(task) {
    if (task && task.subtasks.length) task.done = task.subtasks.every((s) => s.done);
  }

  // ------------------------------------------------------------------
  // DOM references
  // ------------------------------------------------------------------
  const root = document.documentElement;
  const stage = $('#stage');
  const viewTpl = $('#view-template');
  const rowTpl = $('#row-template');
  const sidebar = $('#sidebar');
  const sideList = $('#side-list');
  const sideHome = $('#side-home');
  const btnBack = $('#btn-back');
  const btnForward = $('#btn-forward');
  const toast = $('#toast');
  const modal = $('#modal');
  const timeModal = $('#time-modal');
  const timeInput = $('#time-input');
  const timeField = $('#time-field');
  const noteTpl = $('#note-template');
  const cel = $('#celebration');

  // ------------------------------------------------------------------
  // View / navigation state
  // ------------------------------------------------------------------
  let current = { key: 'main', el: null };
  let history = ['main'];
  let hIndex = 0;
  const selection = new Set();
  let anchor = null;
  let editing = null;
  let suppressClick = false;
  let skipTapClick = false;
  let drag = null;

  const isNoteView = () => current.key.startsWith('note:');
  const isTaskView = () => current.key !== 'main' && !isNoteView();
  const currentOwner = () => (isTaskView() ? current.key : null);
  const currentList = () => listOf(currentOwner()) || [];
  const isValidKey = (k) => k === 'main' || (k.startsWith('note:') ? !!findItem(k.slice(5)) : !!findTask(k));
  function activeTaskId() {
    if (isTaskView()) return current.key;
    if (isNoteView()) {
      const f = findItem(current.key.slice(5));
      if (f) return f.parent ? f.parent.id : f.item.id;
    }
    return null;
  }

  // ------------------------------------------------------------------
  // Rendering
  // ------------------------------------------------------------------
  const dateFmt = new Intl.DateTimeFormat('he-IL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  function renderDate() {
    $('#today').textContent = dateFmt.format(new Date());
  }

  function renderHeader() {
    const total = state.tasks.length;
    const done = state.tasks.filter((t) => t.done).length;
    const pct = total ? Math.round((done / total) * 100) : 0;
    $('#progress-text').textContent = `הושלמו ${done} מתוך ${total}`;
    $('#progress-pct').firstElementChild.textContent = pct + '%';
    const fill = $('#progress-fill');
    fill.style.width = pct + '%';
    fill.classList.toggle('full', total > 0 && done === total);
    fill.parentElement.setAttribute('aria-valuenow', String(pct));
  }

  const CHECK_SVG = '<svg viewBox="0 0 24 24"><path d="M6 12.5l4 4 8-8.5"/></svg>';

  function renderSidebar() {
    sidebar.classList.toggle('collapsed', state.settings.sidebarCollapsed && !isPhone());
    $('#btn-sidebar').title = state.settings.sidebarCollapsed ? 'הרחבת התפריט' : 'כיווץ התפריט';
    sideHome.classList.toggle('active', current.key === 'main');
    $('#side-count').textContent = String(state.tasks.length);
    const frag = document.createDocumentFragment();
    const activeId = activeTaskId();
    state.tasks.forEach((t) => {
      const li = document.createElement('li');
      li.className = 'side-item' + (t.done ? ' done' : '') + (activeId === t.id ? ' active' : '');
      li.dataset.id = t.id;
      li.title = t.text;
      const dot = document.createElement('span');
      dot.className = 'side-dot';
      dot.innerHTML = CHECK_SVG;
      const text = document.createElement('span');
      text.className = 'side-item-text';
      text.dir = 'auto';
      text.textContent = t.text;
      li.append(dot, text);
      if (t.subtasks.length) {
        const c = document.createElement('bdi');
        c.className = 'side-item-count';
        c.textContent = `${t.subtasks.filter((s) => s.done).length}/${t.subtasks.length}`;
        li.append(c);
      }
      frag.append(li);
    });
    sideList.replaceChildren(frag);
  }

  function renderNav() {
    btnBack.disabled = findStep(-1) < 0;
    btnForward.disabled = findStep(1) < 0;
  }

  function createRow(item) {
    const li = rowTpl.content.firstElementChild.cloneNode(true);
    li.dataset.id = item.id;
    return li;
  }

  function updateRow(li, item) {
    li.classList.toggle('done', item.done);
    li.classList.toggle('selected', selection.has(item.id));
    li.querySelector('.check').setAttribute('aria-checked', String(item.done));
    const textEl = li.querySelector('.task-text');
    if (textEl.textContent !== item.text) textEl.textContent = item.text;
    const tb = li.querySelector('.row-time');
    tb.classList.toggle('has-value', !!item.time);
    tb.querySelector('.time-text').textContent = item.time || '';
    tb.title = item.time ? `שעה: ${item.time}` : 'הוספת שעה';
    const nb = li.querySelector('.row-note');
    nb.classList.toggle('has-value', !!item.note);
    nb.title = item.note ? 'פתיחת ההערות' : 'הוספת הערות';
    const prog = li.querySelector('.sub-progress');
    if (item.subtasks && item.subtasks.length) {
      const d = item.subtasks.filter((s) => s.done).length;
      const n = item.subtasks.length;
      prog.hidden = false;
      prog.querySelector('.sub-count').textContent = `${d}/${n}`;
      prog.querySelector('.sub-bar-fill').style.width = Math.round((d / n) * 100) + '%';
      prog.classList.toggle('complete', d === n);
      prog.title = `${d} מתוך ${n} תתי-משימות הושלמו`;
    } else {
      prog.hidden = true;
    }
  }

  function animateIn(li) {
    if (reduceMotion) return;
    li.animate(
      [
        { opacity: 0, transform: 'translateY(-10px) scale(0.97)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 320, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' },
    );
  }

  function animateOut(li) {
    li.classList.add('leaving');
    li.classList.remove('selected');
    li.style.pointerEvents = 'none';
    if (reduceMotion) { li.remove(); return; }
    const h = li.offsetHeight;
    const a = li.animate(
      [
        { opacity: 1, transform: 'none', height: h + 'px', minHeight: h + 'px', marginBottom: '0px' },
        { opacity: 0, transform: 'translateX(-80px) scale(0.95)', height: h + 'px', minHeight: h + 'px', marginBottom: '0px', offset: 0.5 },
        { opacity: 0, transform: 'translateX(-80px) scale(0.95)', height: '0px', minHeight: '0px', paddingTop: '0px', paddingBottom: '0px', borderWidth: '0px', marginBottom: '-10px' },
      ],
      { duration: 440, easing: 'ease-in-out', fill: 'forwards' },
    );
    a.onfinish = () => li.remove();
  }

  function renderList(list, opts) {
    const ul = current.el.querySelector('.task-list');
    const existing = new Map();
    for (const li of ul.children) {
      if (li.classList.contains('task') && !li.classList.contains('leaving') && !li.classList.contains('dragging')) {
        existing.set(li.dataset.id, li);
      }
    }
    let prev = null;
    list.forEach((item) => {
      let li = existing.get(item.id);
      let fresh = false;
      if (li) existing.delete(item.id);
      else { li = createRow(item); fresh = true; }
      updateRow(li, item);
      const ref = prev ? prev.nextSibling : ul.firstChild;
      if (li !== ref) ul.insertBefore(li, ref);
      prev = li;
      if (fresh && !opts.instant) animateIn(li);
    });
    existing.forEach((li) => (opts.instant ? li.remove() : animateOut(li)));
  }

  function renderView(opts = {}) {
    const el = current.el;
    if (!el) return;
    if (isNoteView()) { renderNoteView(); return; }
    updateComposerTools(el);
    let list;
    if (isTaskView()) {
      const task = findTask(current.key);
      if (!task) { navigate('main', 'back', true); return; }
      const title = el.querySelector('.view-title');
      if (!title.hidden && title.textContent !== task.text) title.textContent = task.text;
      title.classList.toggle('done', task.done);
      const n = task.subtasks.length;
      const d = task.subtasks.filter((s) => s.done).length;
      el.querySelector('.view-sub').textContent = n ? `הושלמו ${d} מתוך ${n} תתי-משימות` : '';
      list = task.subtasks;
    } else {
      list = state.tasks;
    }

    // keep the selection in sync with what exists
    const ids = new Set(list.map((x) => x.id));
    for (const id of [...selection]) if (!ids.has(id)) selection.delete(id);
    if (anchor && !ids.has(anchor)) anchor = null;

    el.classList.toggle('is-empty', list.length === 0);
    renderList(list, opts);

    const del = el.querySelector('.btn-delete');
    del.disabled = selection.size === 0;
    el.querySelector('.btn-delete-label').textContent = selection.size > 1 ? `מחיקה (${selection.size})` : 'מחיקה';

    const allSelected = list.length > 0 && selection.size === list.length;
    const selBtn = el.querySelector('.btn-select-all');
    selBtn.disabled = list.length === 0;
    selBtn.classList.toggle('on', allSelected);
    el.querySelector('.btn-select-label').textContent = allSelected ? 'ביטול בחירה' : 'בחירת הכל';
    selBtn.title = allSelected ? 'ביטול בחירה' : 'בחירת הכל (Ctrl+A)';

    const clr = el.querySelector('.btn-clear');
    clr.disabled = !list.some((x) => x.done);
    clr.title = 'ניקוי שהושלמו';
  }

  function render(opts) {
    renderHeader();
    renderSidebar();
    renderView(opts);
    renderNav();
  }

  // ------------------------------------------------------------------
  // Mutations
  // ------------------------------------------------------------------
  function updateCelebration(trigger) {
    const all = state.tasks.length > 0 && state.tasks.every((t) => t.done);
    if (!all) { state.celebrated = false; return false; }
    if (state.celebrated) return false;
    state.celebrated = true;
    return trigger === 'check';
  }

  function commit(opts = {}) {
    const party = updateCelebration(opts.trigger);
    save();
    render(opts);
    if (party) celebrate();
    return party;
  }

  function shake(el) {
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
    el.addEventListener('animationend', () => el.classList.remove('shake'), { once: true });
  }

  function addFromInput() {
    const el = current.el;
    const input = el.querySelector('.new-input');
    const text = input.value.trim();
    if (!text) {
      shake(el.querySelector('.input-row'));
      input.focus();
      return null;
    }
    const owner = currentOwner();
    const list = listOf(owner);
    if (!list) return null;
    const item = owner ? { id: uid(), text, done: false } : { id: uid(), text, done: false, subtasks: [] };
    if (el._pendingTime) item.time = el._pendingTime;
    el._pendingTime = null;
    list.push(item);
    if (owner) syncParent(findTask(owner));
    input.value = '';
    input.dataset.dirty = '';
    input.dir = 'rtl';
    Sounds.play('add');
    commit();
    const li = el.querySelector(`.task[data-id="${item.id}"]`);
    if (li) li.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
    return item;
  }

  function itemOf(id) {
    return currentList().find((x) => x.id === id) || null;
  }

  function burst(btn) {
    const old = btn.querySelector('.burst');
    if (old) old.remove();
    const b = document.createElement('span');
    b.className = 'burst';
    const colors = ['#22c55e', '#6d5dfc', '#ffb547', '#ff5a7e', '#38bdf8', '#a3e635'];
    for (let i = 0; i < 10; i++) {
      const dot = document.createElement('i');
      const ang = (Math.PI * 2 * i) / 10 + Math.random() * 0.3;
      const dist = 26 + Math.random() * 12;
      dot.style.setProperty('--dx', Math.cos(ang) * dist + 'px');
      dot.style.setProperty('--dy', Math.sin(ang) * dist + 'px');
      dot.style.background = colors[i % colors.length];
      b.append(dot);
    }
    btn.append(b);
    setTimeout(() => b.remove(), 700);
  }

  function toggleItem(id) {
    let nowDone;
    if (isTaskView()) {
      const parent = findTask(current.key);
      const sub = parent && parent.subtasks.find((s) => s.id === id);
      if (!sub) return;
      sub.done = !sub.done;
      nowDone = sub.done;
      syncParent(parent);
    } else {
      const t = findTask(id);
      if (!t) return;
      t.done = !t.done;
      t.subtasks.forEach((s) => { s.done = t.done; });
      nowDone = t.done;
    }
    Sounds.play(nowDone ? 'check' : 'uncheck');
    commit({ trigger: nowDone ? 'check' : null });
    const btn = current.el.querySelector(`.task[data-id="${id}"] .check`);
    if (btn) {
      btn.classList.remove('pop');
      void btn.offsetWidth;
      btn.classList.add('pop');
      if (nowDone) burst(btn);
    }
  }

  // ---------------- delete + undo ----------------
  let toastTimer = 0;
  let pendingUndo = null;

  function removeItems(removed) {
    if (!removed.length) return;
    const owner = currentOwner();
    const list = listOf(owner);
    const ids = new Set(removed.map((r) => r.item.id));
    for (let i = list.length - 1; i >= 0; i--) if (ids.has(list[i].id)) list.splice(i, 1);
    if (owner) syncParent(findTask(owner));
    selection.clear();
    anchor = null;
    Sounds.play('delete');
    commit();
    showUndo(removed, owner);
  }

  function deleteSelected() {
    if (editing) editing.finish(true);
    const list = currentList();
    const removed = [];
    list.forEach((item, index) => { if (selection.has(item.id)) removed.push({ item, index }); });
    if (!removed.length) {
      shake(current.el.querySelector('.btn-delete'));
      return;
    }
    removeItems(removed);
  }

  function showUndo(removed, owner) {
    pendingUndo = { removed: removed.slice().sort((a, b) => a.index - b.index), owner };
    const n = removed.length;
    const isSub = !!owner;
    $('#toast-text').textContent = n === 1
      ? (isSub ? 'תת-משימה נמחקה' : 'המשימה נמחקה')
      : (isSub ? `${n} תתי-משימות נמחקו` : `${n} משימות נמחקו`);
    toast.classList.add('show');
    const timer = $('#toast-timer');
    timer.getAnimations().forEach((a) => a.cancel());
    timer.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: 6000, easing: 'linear', fill: 'forwards' });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, 6000);
  }

  function hideToast() {
    clearTimeout(toastTimer);
    toast.classList.remove('show');
    pendingUndo = null;
  }

  function undoDelete() {
    const p = pendingUndo;
    if (!p) return;
    hideToast();
    const list = listOf(p.owner);
    if (!list) return;
    const restored = [];
    p.removed.forEach(({ item, index }) => {
      if (list.some((x) => x.id === item.id)) return;
      list.splice(Math.min(index, list.length), 0, item);
      restored.push(item.id);
    });
    if (p.owner) syncParent(findTask(p.owner));
    if (currentOwner() === p.owner) {
      selection.clear();
      restored.forEach((id) => selection.add(id));
      anchor = restored[0] || null;
    }
    Sounds.play('undo');
    commit();
  }

  // ---------------- clear completed ----------------
  function confirmBox({ title, text, ok }) {
    return new Promise((resolve) => {
      $('#modal-title').textContent = title;
      $('#modal-text').textContent = text;
      $('#modal-ok').textContent = ok;
      modal.hidden = false;
      const prevFocus = document.activeElement;
      $('#modal-ok').focus();
      const done = (val) => {
        modal.hidden = true;
        $('#modal-ok').onclick = null;
        $('#modal-cancel').onclick = null;
        modal.onclick = null;
        modalResolve = null;
        if (prevFocus && prevFocus.focus) prevFocus.focus({ preventScroll: true });
        resolve(val);
      };
      modalResolve = done;
      $('#modal-ok').onclick = () => done(true);
      $('#modal-cancel').onclick = () => done(false);
      modal.onclick = (e) => { if (e.target === modal) done(false); };
    });
  }
  let modalResolve = null;

  async function clearCompleted() {
    if (editing) editing.finish(true);
    const list = currentList();
    const n = list.filter((x) => x.done).length;
    if (!n) return;
    const sub = isTaskView();
    const yes = await confirmBox({
      title: 'ניקוי משימות שהושלמו',
      text: n === 1
        ? (sub ? 'למחוק את תת-המשימה שהושלמה?' : 'למחוק את המשימה שהושלמה?')
        : (sub ? `למחוק ${n} תתי-משימות שהושלמו?` : `למחוק ${n} משימות שהושלמו?`),
      ok: 'מחיקה',
    });
    if (!yes) return;
    const now = currentList();
    removeItems(now.map((item, index) => ({ item, index })).filter((r) => r.item.done));
  }

  // ---------------- selection ----------------
  function selectClick(id, e) {
    // On a touch screen each tap adds or removes a task from the selection.
    if (touchNow() && !e.shiftKey && !(e.ctrlKey || e.metaKey)) {
      if (selection.has(id)) selection.delete(id); else selection.add(id);
      anchor = id;
      renderView();
      return;
    }
    const ids = currentList().map((x) => x.id);
    if (e.shiftKey && anchor && ids.includes(anchor)) {
      const a = ids.indexOf(anchor);
      const b = ids.indexOf(id);
      const range = ids.slice(Math.min(a, b), Math.max(a, b) + 1);
      if (!(e.ctrlKey || e.metaKey)) selection.clear();
      range.forEach((x) => selection.add(x));
    } else if (e.ctrlKey || e.metaKey) {
      if (selection.has(id)) selection.delete(id); else selection.add(id);
      anchor = id;
    } else {
      selection.clear();
      selection.add(id);
      anchor = id;
    }
    renderView();
    focusList();
  }

  function selectAll() {
    const list = currentList();
    if (list.length && selection.size === list.length) selection.clear();
    else list.forEach((x) => selection.add(x.id));
    anchor = list.length ? list[0].id : null;
    renderView();
  }

  function clearSelection() {
    if (!selection.size) return;
    selection.clear();
    anchor = null;
    renderView();
  }

  function moveSelection(step) {
    const list = currentList();
    if (!list.length) return;
    let i = anchor ? list.findIndex((x) => x.id === anchor) : -1;
    i = i < 0 ? (step > 0 ? 0 : list.length - 1) : Math.max(0, Math.min(list.length - 1, i + step));
    selection.clear();
    selection.add(list[i].id);
    anchor = list[i].id;
    renderView();
    const li = current.el.querySelector(`.task[data-id="${anchor}"]`);
    if (li) li.scrollIntoView({ block: 'nearest' });
  }

  function focusList() {
    const ul = current.el && current.el.querySelector('.task-list');
    if (ul && document.activeElement !== ul) ul.focus({ preventScroll: true });
  }

  function focusInput() {
    if (isNoteView()) { focusEditor(); return; }
    if (touchNow()) return; // no keyboard popping up on phones
    const input = current.el && current.el.querySelector('.new-input');
    if (input) input.focus({ preventScroll: true });
  }

  // ---------------- editing ----------------
  function inlineEdit(target, value, className, onSave) {
    if (editing) editing.finish(true);
    const input = document.createElement('input');
    input.type = 'text';
    input.className = className;
    input.dir = 'auto';
    input.maxLength = 300;
    input.value = value;
    input.spellcheck = false;
    target.hidden = true;
    target.after(input);
    input.focus();
    input.select();
    let finished = false;
    const finish = (keep, refocus) => {
      if (finished) return;
      finished = true;
      editing = null;
      const val = input.value.trim();
      input.remove();
      target.hidden = false;
      onSave(keep && val && val !== value ? val : null);
      if (refocus) focusList();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); finish(true, true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false, true); }
    });
    input.addEventListener('blur', () => finish(true, false));
    input.addEventListener('pointerdown', (e) => e.stopPropagation());
    editing = { finish: (keep) => finish(keep, false) };
  }

  function startEdit(id) {
    const li = current.el.querySelector(`.task[data-id="${id}"]`);
    const item = itemOf(id);
    if (!li || !item || li.classList.contains('leaving')) return;
    li.classList.add('editing');
    inlineEdit(li.querySelector('.task-text'), item.text, 'edit-input', (val) => {
      li.classList.remove('editing');
      if (val) { item.text = val; commit(); } else render();
    });
  }

  function startTitleEdit() {
    if (!isTaskView()) return;
    const task = findTask(current.key);
    const title = current.el.querySelector('.view-title');
    current.el.querySelector('.title-edit').hidden = true;
    inlineEdit(title, task.text, 'title-input', (val) => {
      current.el.querySelector('.title-edit').hidden = false;
      if (val) { task.text = val; commit(); } else render();
    });
  }

  function editSelected() {
    const id = anchor && selection.has(anchor) ? anchor : [...selection][0];
    if (id) startEdit(id);
    else if (isTaskView()) startTitleEdit();
  }

  // ---------------- drag to reorder ----------------
  function layoutTop(el, ul, ulTop) {
    return ulTop + (el.offsetTop - ul.offsetTop);
  }

  function beginDrag(li, startY) {
    if (editing) editing.finish(true);
    const ul = li.parentElement;
    const rect = li.getBoundingClientRect();
    const ph = document.createElement('li');
    ph.className = 'task-placeholder';
    ph.style.height = rect.height + 'px';
    ul.insertBefore(ph, li);
    li.classList.add('dragging');
    Object.assign(li.style, {
      position: 'fixed', left: rect.left + 'px', top: rect.top + 'px',
      width: rect.width + 'px', height: rect.height + 'px', margin: '0',
    });
    document.body.classList.add('is-dragging');
    drag = { li, ph, ul, offsetY: startY - rect.top, lastY: startY, raf: 0, scroller: current.el };
    const tick = () => {
      if (!drag) return;
      const r = drag.scroller.getBoundingClientRect();
      const zone = 70;
      let v = 0;
      if (drag.lastY < r.top + zone) v = -Math.ceil((r.top + zone - drag.lastY) / 6);
      else if (drag.lastY > r.bottom - zone) v = Math.ceil((drag.lastY - (r.bottom - zone)) / 6);
      if (v) {
        drag.scroller.scrollTop += v;
        placePlaceholder(drag.lastY);
      }
      drag.raf = requestAnimationFrame(tick);
    };
    drag.raf = requestAnimationFrame(tick);
  }

  function placePlaceholder(y) {
    const { ul, ph, li } = drag;
    const ulTop = ul.getBoundingClientRect().top;
    const rows = [...ul.children].filter((c) => c.classList.contains('task') && c !== li && !c.classList.contains('leaving'));
    let target = null;
    for (const r of rows) {
      if (y < layoutTop(r, ul, ulTop) + r.offsetHeight / 2) { target = r; break; }
    }
    let next = ph.nextElementSibling;
    while (next && (next === li || next.classList.contains('leaving'))) next = next.nextElementSibling;
    if (next === target) return;
    const before = new Map(rows.map((r) => [r, r.offsetTop]));
    ul.insertBefore(ph, target);
    rows.forEach((r) => {
      const dy = before.get(r) - r.offsetTop;
      if (dy && !reduceMotion) {
        r.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 200, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
      }
    });
  }

  function moveDrag(y) {
    drag.lastY = y;
    drag.li.style.top = (y - drag.offsetY) + 'px';
    placePlaceholder(y);
  }

  function endDrag() {
    const { li, ph, ul } = drag;
    cancelAnimationFrame(drag.raf);
    drag = null;
    const from = li.getBoundingClientRect();
    ph.replaceWith(li);
    li.classList.remove('dragging');
    ['position', 'left', 'top', 'width', 'height', 'margin'].forEach((p) => { li.style[p] = ''; });
    document.body.classList.remove('is-dragging');
    const to = li.getBoundingClientRect();
    if (!reduceMotion) {
      li.animate(
        [{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(1.03)` }, { transform: 'none' }],
        { duration: 240, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
      );
    }
    const list = currentList();
    const order = [...ul.children].filter((c) => c.classList.contains('task') && !c.classList.contains('leaving')).map((c) => c.dataset.id);
    if (order.join('|') !== list.map((x) => x.id).join('|')) {
      const byId = new Map(list.map((x) => [x.id, x]));
      const next = order.map((id) => byId.get(id)).filter(Boolean);
      list.forEach((x) => { if (!next.includes(x)) next.push(x); });
      list.splice(0, list.length, ...next);
      Sounds.play('drop');
      commit();
    }
  }


  // ------------------------------------------------------------------
  // Time picker: four digits typed in one go, the ":" is added by itself
  // ------------------------------------------------------------------
  let timeResolve = null;
  const timeSlots = [...timeField.querySelectorAll('.tslot')];

  // Turns whatever was typed into up to 4 valid digits (HHMM). "9" becomes "09", "25" becomes "02:5".
  function normalizeTime(raw) {
    let out = '';
    let rejected = false;
    for (const ch of String(raw).replace(/\D/g, '')) {
      if (out.length >= 4) { rejected = true; break; }
      if (out.length === 0) out = ch > '2' ? '0' + ch : ch;
      else if (out.length === 1) out = out === '2' && ch > '3' ? '0' + out + ch : out + ch;
      else if (out.length === 2) { if (ch > '5') rejected = true; else out += ch; }
      else out += ch;
    }
    return { digits: out.slice(0, 4), rejected };
  }

  function digitsToTime(d) {
    if (!d) return null;
    if (d.length <= 2) return d.padStart(2, '0') + ':00';
    if (d.length === 3) return d.slice(0, 2) + ':' + d[2] + '0';
    return d.slice(0, 2) + ':' + d.slice(2, 4);
  }

  function renderTimeSlots() {
    const d = timeInput.value;
    const focused = document.activeElement === timeInput;
    const allSel = focused && d.length > 0 && timeInput.selectionStart === 0 && timeInput.selectionEnd === d.length;
    timeSlots.forEach((slot, i) => {
      slot.textContent = d[i] || '0';
      slot.classList.toggle('filled', i < d.length);
      slot.classList.toggle('active', focused && !allSel && i === Math.min(d.length, 3) && d.length < 4);
    });
    timeField.classList.toggle('all-selected', allSel);
    timeField.classList.toggle('complete', d.length === 4);
  }

  timeInput.addEventListener('input', () => {
    const { digits, rejected } = normalizeTime(timeInput.value);
    timeInput.value = digits;
    timeInput.setSelectionRange(digits.length, digits.length);
    if (rejected) shake(timeField);
    renderTimeSlots();
  });
  ['focus', 'blur', 'select', 'keyup'].forEach((ev) => timeInput.addEventListener(ev, renderTimeSlots));
  timeInput.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    timeInput.focus();
    timeInput.select();
    renderTimeSlots();
  });

  function openTimePicker(initial) {
    return new Promise((resolve) => {
      if (timeResolve) timeResolve(null);
      timeInput.value = initial ? initial.replace(':', '') : '';
      $('#time-clear').hidden = !initial;
      timeModal.hidden = false;
      const prev = document.activeElement;
      timeInput.focus();
      timeInput.select();
      renderTimeSlots();
      const done = (val) => {
        timeModal.hidden = true;
        timeResolve = null;
        $('#time-ok').onclick = null;
        $('#time-clear').onclick = null;
        $('#time-cancel').onclick = null;
        timeModal.onclick = null;
        if (prev && prev.focus && document.contains(prev)) prev.focus({ preventScroll: true });
        resolve(val);
      };
      timeResolve = done;
      $('#time-ok').onclick = saveTime;
      $('#time-clear').onclick = () => done({ action: 'clear' });
      $('#time-cancel').onclick = () => done(null);
      timeModal.onclick = (e) => { if (e.target === timeModal) done(null); };
    });
  }

  function saveTime() {
    if (!timeResolve) return;
    const t = digitsToTime(timeInput.value);
    timeResolve(t ? { action: 'save', time: t } : { action: 'clear' });
  }

  async function editTime(id) {
    if (editing) editing.finish(true);
    const f = findItem(id);
    if (!f) return;
    const r = await openTimePicker(f.item.time || '');
    const f2 = findItem(id);
    if (!r || !f2) return;
    if (r.action === 'clear') delete f2.item.time;
    else f2.item.time = r.time;
    if (r.action === 'save' && api.requestNotifyPermission) api.requestNotifyPermission();
    Sounds.play('time');
    commit();
  }

  function updateComposerTools(el) {
    const b = el.querySelector('.btn-time');
    if (!b) return;
    b.classList.toggle('has-value', !!el._pendingTime);
    b.querySelector('.time-text').textContent = el._pendingTime || '';
    b.title = el._pendingTime ? `שעה: ${el._pendingTime}` : 'שעה';
  }

  // ------------------------------------------------------------------
  // Notes page
  // ------------------------------------------------------------------
  let noteTimer = 0;
  try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch (_) { /* optional */ }

  function noteEditor() {
    return isNoteView() && current.el ? current.el.querySelector('.note-editor') : null;
  }

  function buildNoteView(key) {
    const id = key.slice(5);
    const el = noteTpl.content.firstElementChild.cloneNode(true);
    el.dataset.key = key;
    const ed = el.querySelector('.note-editor');
    const f = findItem(id);
    ed.innerHTML = f && f.item.note ? sanitizeNote(f.item.note) : '';
    ed.addEventListener('input', () => { fixHeadings(ed); scheduleNoteSave(); updateToolbarState(); });
    ed.addEventListener('paste', (e) => {
      e.preventDefault();
      const text = (e.clipboardData && e.clipboardData.getData('text/plain')) || '';
      document.execCommand('insertText', false, text);
    });
    ed.addEventListener('click', (e) => {
      const li = e.target.closest && e.target.closest('ul.checklist > li');
      if (!li || !ed.contains(li)) return;
      const r = li.getBoundingClientRect();
      if (e.clientX >= r.right - 32) {
        li.classList.toggle('checked');
        Sounds.play(li.classList.contains('checked') ? 'check' : 'uncheck');
        scheduleNoteSave();
      }
    });
    const bar = el.querySelector('.note-toolbar');
    bar.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
    bar.addEventListener('click', (e) => {
      const btn = e.target.closest('.nt-btn');
      if (btn) applyNoteCommand(btn.dataset.cmd, btn.dataset.val);
    });
    el.querySelector('.crumb').addEventListener('click', () => {
      const f2 = findItem(id);
      navigate(f2 && f2.parent ? f2.parent.id : 'main', 'back');
    });
    el.querySelector('.note-time').addEventListener('click', () => editTime(id));
    return el;
  }

  function renderNoteView() {
    const f = findItem(current.key.slice(5));
    if (!f) { navigate('main', 'back', true); return; }
    const el = current.el;
    const title = el.querySelector('.view-title');
    if (title.textContent !== f.item.text) title.textContent = f.item.text;
    title.classList.toggle('done', f.item.done);
    el.querySelector('.crumb-label').textContent = f.parent ? f.parent.text : 'כל המשימות';
    const tb = el.querySelector('.note-time');
    tb.classList.toggle('has-value', !!f.item.time);
    tb.querySelector('.time-text').textContent = f.item.time || '';
    tb.title = f.item.time ? `שעה: ${f.item.time}` : 'הוספת שעה';
  }

  // After bold is switched off the browser keeps typing in "normal weight"; headings must stay bold.
  function fixHeadings(ed) {
    ed.querySelectorAll('h1 [style*="font-weight"], h2 [style*="font-weight"], h3 [style*="font-weight"]').forEach((n) => {
      n.style.removeProperty('font-weight');
      if (!n.getAttribute('style')) n.removeAttribute('style');
    });
  }

  function focusEditor() {
    const ed = noteEditor();
    if (!ed || document.activeElement === ed) return;
    ed.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(ed);
    range.collapse(false);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function selectionInside(ed) {
    const sel = window.getSelection();
    return sel && sel.rangeCount && ed.contains(sel.anchorNode);
  }

  function closestInEditor(tag) {
    const ed = noteEditor();
    let n = window.getSelection().anchorNode;
    while (n && n !== ed) {
      if (n.nodeType === 1 && n.tagName === tag) return n;
      n = n.parentNode;
    }
    return null;
  }

  function applyNoteCommand(cmd, val) {
    const ed = noteEditor();
    if (!ed) return;
    if (!selectionInside(ed)) focusEditor();
    else ed.focus({ preventScroll: true });
    const withCss = (fn) => {
      document.execCommand('styleWithCSS', false, true);
      fn();
      document.execCommand('styleWithCSS', false, false);
    };
    switch (cmd) {
      case 'block': {
        const curBlock = String(document.queryCommandValue('formatBlock') || '').toLowerCase();
        document.execCommand('formatBlock', false, curBlock === val && val !== 'p' ? 'p' : val);
        fixHeadings(ed);
        break;
      }
      case 'size': withCss(() => document.execCommand('fontSize', false, val)); break;
      case 'color': withCss(() => document.execCommand('foreColor', false, val)); break;
      case 'highlight': withCss(() => document.execCommand('hiliteColor', false, val)); break;
      case 'checklist': {
        const li = closestInEditor('LI');
        if (li && li.parentElement.classList.contains('checklist')) {
          document.execCommand('insertUnorderedList');
        } else {
          if (!li || li.parentElement.tagName !== 'UL') document.execCommand('insertUnorderedList');
          const li2 = closestInEditor('LI');
          if (li2) li2.parentElement.classList.add('checklist');
        }
        break;
      }
      case 'clear':
        document.execCommand('removeFormat');
        document.execCommand('formatBlock', false, 'p');
        break;
      default:
        document.execCommand(cmd);
    }
    scheduleNoteSave();
    updateToolbarState();
  }

  function updateToolbarState() {
    const ed = noteEditor();
    if (!ed) return;
    const inside = selectionInside(ed);
    const block = inside ? String(document.queryCommandValue('formatBlock') || '').toLowerCase() : '';
    const inChecklist = inside && !!(closestInEditor('LI') && closestInEditor('LI').parentElement.classList.contains('checklist'));
    current.el.querySelectorAll('.nt-btn').forEach((b) => {
      const c = b.dataset.cmd;
      let on = false;
      if (inside) {
        if (['bold', 'italic', 'underline', 'strikeThrough'].includes(c)) on = document.queryCommandState(c);
        else if (c === 'insertUnorderedList') on = document.queryCommandState(c) && !inChecklist;
        else if (c === 'insertOrderedList') on = document.queryCommandState(c);
        else if (c === 'checklist') on = inChecklist;
        else if (c === 'block') on = block === b.dataset.val;
      }
      b.classList.toggle('on', on);
    });
  }
  document.addEventListener('selectionchange', () => { if (isNoteView()) updateToolbarState(); });

  function scheduleNoteSave() {
    clearTimeout(noteTimer);
    noteTimer = setTimeout(flushNote, 350);
  }

  function flushNote() {
    clearTimeout(noteTimer);
    const ed = noteEditor();
    if (!ed) return;
    const f = findItem(current.key.slice(5));
    if (!f) return;
    const html = sanitizeNote(ed.innerHTML);
    const val = noteHasContent(html) ? html : '';
    if ((f.item.note || '') === val) return;
    if (val) f.item.note = val; else delete f.item.note;
    save();
  }

  // ------------------------------------------------------------------
  // Views and navigation
  // ------------------------------------------------------------------
  function buildView(key) {
    if (key.startsWith('note:')) return buildNoteView(key);
    const el = viewTpl.content.firstElementChild.cloneNode(true);
    el.dataset.key = key;
    const sub = key !== 'main';
    el.classList.toggle('is-task', sub);
    const input = el.querySelector('.new-input');
    input.placeholder = sub ? 'הוספת תת-משימה…' : 'מה צריך לעשות היום?';
    el.querySelector('.empty-text').textContent = sub ? 'אין תתי-משימות עדיין. מה עושים קודם?' : 'אין משימות עדיין. מה עושים היום?';
    el.querySelector('.btn-add').title = 'הוספה (Enter)';
    el.querySelector('.btn-delete').title = 'מחיקת הנבחרות (Delete)';

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); addFromInput(); }
      else if (e.key === 'Escape') { input.value = ''; input.dataset.dirty = ''; input.dir = 'rtl'; input.blur(); }
    });
    // Empty box: right-to-left (so the Hebrew placeholder reads correctly); with text: follow the text.
    input.addEventListener('input', () => { input.dataset.dirty = '1'; input.dir = input.value.trim() ? 'auto' : 'rtl'; });
    input.addEventListener('blur', () => { if (!input.value) input.dataset.dirty = ''; });

    el.querySelector('.btn-add').addEventListener('click', addFromInput);
    el.querySelector('.btn-time').addEventListener('click', async () => {
      const r = await openTimePicker(el._pendingTime || '');
      if (r) {
        el._pendingTime = r.action === 'save' ? r.time : null;
        if (r.action === 'save' && api.requestNotifyPermission) api.requestNotifyPermission();
        Sounds.play('time');
        updateComposerTools(el);
      }
      input.focus();
    });
    el.querySelector('.btn-note').addEventListener('click', () => {
      const item = addFromInput();
      if (item) navigate('note:' + item.id, 'forward');
    });
    el.querySelector('.btn-delete').addEventListener('click', deleteSelected);
    el.querySelector('.btn-select-all').addEventListener('click', selectAll);
    el.querySelector('.btn-clear').addEventListener('click', clearCompleted);
    el.querySelector('.crumb').addEventListener('click', () => navigate('main', 'back'));
    el.querySelector('.title-edit').addEventListener('click', startTitleEdit);
    el.querySelector('.view-title').addEventListener('dblclick', startTitleEdit);

    const ul = el.querySelector('.task-list');
    ul.addEventListener('click', (e) => {
      const li = e.target.closest('.task');
      if (!li || li.classList.contains('leaving')) return;
      if (skipTapClick) { skipTapClick = false; return; }
      const id = li.dataset.id;
      if (e.target.closest('.check')) { toggleItem(id); return; }
      if (e.target.closest('.row-edit')) { startEdit(id); return; }
      if (e.target.closest('.row-open')) { navigate(id, 'forward'); return; }
      if (e.target.closest('.row-time')) { editTime(id); return; }
      if (e.target.closest('.row-note')) { navigate('note:' + id, 'forward'); return; }
      if (e.target.closest('input') || suppressClick) return;
      selectClick(id, e);
    });
    // Double-tap on a touch screen = double-click.
    let lastTap = { id: null, t: 0, x: 0, y: 0 };
    ul.addEventListener('pointerup', (e) => {
      if (e.pointerType !== 'touch' || drag || suppressClick) return;
      const li = e.target.closest('.task');
      if (!li || li.classList.contains('leaving') || e.target.closest('button, input, .grip')) return;
      const now = performance.now();
      const id = li.dataset.id;
      const isDouble = lastTap.id === id && now - lastTap.t < 400 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30;
      if (isDouble) {
        lastTap = { id: null, t: 0, x: 0, y: 0 };
        skipTapClick = true;
        setTimeout(() => { skipTapClick = false; }, 500);
        if (isTaskView()) startEdit(id); else navigate(id, 'forward');
      } else {
        lastTap = { id, t: now, x: e.clientX, y: e.clientY };
      }
    });
    ul.addEventListener('dblclick', (e) => {
      if (touchNow()) return;
      const li = e.target.closest('.task');
      if (!li || li.classList.contains('leaving') || e.target.closest('button, input')) return;
      if (isTaskView()) startEdit(li.dataset.id);
      else navigate(li.dataset.id, 'forward');
    });
    ul.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const li = e.target.closest('.task');
      if (!li || li.classList.contains('editing') || li.classList.contains('leaving')) return;
      if (e.target.closest('button, input')) return;
      // With a finger, dragging starts only from the handle, so the list can still scroll.
      if (e.pointerType === 'touch' && !e.target.closest('.grip')) return;
      const sx = e.clientX;
      const sy = e.clientY;
      let started = false;
      const onMove = (ev) => {
        if (!started) {
          if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
          started = true;
          beginDrag(li, sy);
        }
        moveDrag(ev.clientY);
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        if (started && drag) {
          endDrag();
          suppressClick = true;
          setTimeout(() => { suppressClick = false; }, 0);
        }
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });

    el.addEventListener('click', (e) => {
      if (!e.target.closest('.task, .composer, .view-head, button, input, .modal')) clearSelection();
    });
    return el;
  }

  function showView(key, direction) {
    flushNote();
    document.body.dataset.view = key === 'main' ? 'main' : (key.startsWith('note:') ? 'note' : 'task');
    closeDrawer();
    if (editing) editing.finish(true);
    const old = current.el;
    const el = buildView(key);
    current = { key, el };
    selection.clear();
    anchor = null;
    stage.appendChild(el);
    render({ instant: true });
    if (old) {
      if (direction && !reduceMotion) {
        const sign = direction === 'forward' ? -1 : 1;
        old.style.pointerEvents = 'none';
        old.classList.add('leaving-view');
        el.animate(
          [{ transform: `translateX(${sign * 38}%)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
          { duration: 420, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
        );
        const a = old.animate(
          [{ transform: 'none', opacity: 1 }, { transform: `translateX(${-sign * 38}%)`, opacity: 0 }],
          { duration: 420, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'forwards' },
        );
        a.onfinish = () => old.remove();
      } else {
        old.remove();
      }
    }
    focusInput();
  }

  function navigate(key, direction, replace) {
    if (!isValidKey(key) || key === current.key) { closeDrawer(); return; }
    if (IS_WEB && window.history.state && window.history.state.fourtoday === 'base') window.history.pushState({ fourtoday: 'guard' }, '');
    if (replace) history[hIndex] = key;
    else {
      history = history.slice(0, hIndex + 1);
      history.push(key);
      hIndex = history.length - 1;
    }
    showView(key, direction);
  }

  function findStep(step) {
    let i = hIndex + step;
    while (i >= 0 && i < history.length && (!isValidKey(history[i]) || history[i] === current.key)) i += step;
    return i >= 0 && i < history.length ? i : -1;
  }

  function bump(btn) {
    btn.classList.remove('bump');
    void btn.offsetWidth;
    btn.classList.add('bump');
  }

  function goBack() {
    const i = findStep(-1);
    if (i < 0) { bump(btnBack); return; }
    hIndex = i;
    showView(history[i], 'back');
  }

  function goForward() {
    const i = findStep(1);
    if (i < 0) { bump(btnForward); return; }
    hIndex = i;
    showView(history[i], 'forward');
  }

  // Mouse side buttons arrive both as DOM events and as app commands: run each press once.
  let lastNav = { dir: '', src: '', t: 0 };
  function navCommand(dir, src) {
    const now = performance.now();
    if (lastNav.dir === dir && lastNav.src !== src && now - lastNav.t < 400) return;
    lastNav = { dir, src, t: now };
    if (celebrating) closeCelebration();
    if (!modal.hidden || !timeModal.hidden) return;
    if (dir === 'back') goBack(); else goForward();
  }

  // ------------------------------------------------------------------
  // Celebration
  // ------------------------------------------------------------------
  let celebrating = false;
  let celebratedAt = 0;
  function celebrate() {
    celebrating = true;
    celebratedAt = performance.now();
    cel.hidden = false;
    cel.classList.remove('closing');
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    Confetti.start($('#confetti'));
    setTimeout(() => { if (celebrating) Sounds.play('celebrate'); }, 180);
  }
  function closeCelebration() {
    if (!celebrating) return;
    celebrating = false;
    cel.classList.add('closing');
    setTimeout(() => {
      if (celebrating) return;
      cel.hidden = true;
      cel.classList.remove('closing');
      Confetti.stop();
    }, 300);
  }
  cel.addEventListener('click', () => {
    if (performance.now() - celebratedAt < 350) return;
    closeCelebration();
  });

  // ------------------------------------------------------------------
  // Settings: theme, sound, sidebar
  // ------------------------------------------------------------------
  function currentTheme() {
    return state.settings.theme || (api.systemDark ? 'dark' : 'light');
  }
  function applyTheme() {
    const t = currentTheme();
    root.dataset.theme = t;
    api.setTheme(t);
    $('#btn-theme').title = t === 'dark' ? 'מצב בהיר' : 'מצב כהה';
  }
  function applySound() {
    Sounds.setMuted(state.settings.muted);
    root.classList.toggle('muted', state.settings.muted);
    $('#btn-sound').title = state.settings.muted ? 'הפעלת צלילים' : 'השתקה';
    $('#btn-sound').setAttribute('aria-pressed', String(state.settings.muted));
  }

  $('#btn-theme').addEventListener('click', () => {
    document.body.classList.add('theme-anim');
    state.settings.theme = currentTheme() === 'dark' ? 'light' : 'dark';
    applyTheme();
    save();
    setTimeout(() => document.body.classList.remove('theme-anim'), 450);
  });
  $('#btn-sound').addEventListener('click', () => {
    state.settings.muted = !state.settings.muted;
    applySound();
    save();
    if (!state.settings.muted) Sounds.play('check');
  });
  $('#btn-sidebar').addEventListener('click', () => {
    if (isPhone()) { closeDrawer(); return; }
    state.settings.sidebarCollapsed = !state.settings.sidebarCollapsed;
    save();
    renderSidebar();
  });
  sideHome.addEventListener('click', () => navigate('main', 'back'));
  sideList.addEventListener('click', (e) => {
    const li = e.target.closest('.side-item');
    if (li) navigate(li.dataset.id, 'forward');
  });
  btnBack.addEventListener('click', goBack);
  btnForward.addEventListener('click', goForward);
  $('#toast-undo').addEventListener('click', undoDelete);

  // ------------------------------------------------------------------
  // Keyboard and mouse
  // ------------------------------------------------------------------
  function isTextField(t) {
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
  }
  // "In the middle of typing": an edit box, or the new-task box once something was typed into it.
  function isTyping(t) {
    if (!isTextField(t)) return false;
    if (!t.classList.contains('new-input')) return true;
    return t.value !== '' || t.dataset.dirty === '1';
  }

  document.addEventListener('keydown', (e) => {
    const ctrl = e.ctrlKey || e.metaKey;

    if (!timeModal.hidden) {
      if (e.key === 'Escape') { e.preventDefault(); timeResolve && timeResolve(null); }
      else if (e.key === 'Enter') { e.preventDefault(); saveTime(); }
      return;
    }
    if (!modal.hidden) {
      if (e.key === 'Escape') { e.preventDefault(); modalResolve && modalResolve(false); }
      else if (e.key === 'Enter') { e.preventDefault(); modalResolve && modalResolve(true); }
      else if (e.key === 'Tab') { /* allow moving between the two buttons */ }
      else if (ctrl) e.preventDefault();
      return;
    }
    if (celebrating) {
      if (['Escape', 'Enter', ' '].includes(e.key)) { e.preventDefault(); closeCelebration(); }
      else if (ctrl && e.code === 'KeyZ') e.preventDefault();
      return;
    }
    if (drag) return;

    const t = e.target;
    if (ctrl && !e.altKey && (e.code === 'KeyZ' || e.code === 'KeyY')) {
      if (isTyping(t)) return; // let the text box undo / redo the typing
      e.preventDefault();
      const forward = e.code === 'KeyY' || e.shiftKey;
      navCommand(forward ? 'forward' : 'back', 'key');
      return;
    }
    if (e.key === 'BrowserBack') { e.preventDefault(); navCommand('back', 'key'); return; }
    if (e.key === 'BrowserForward') { e.preventDefault(); navCommand('forward', 'key'); return; }

    if (isTextField(t)) return;
    if (isNoteView()) {
      if (e.key.length === 1 && !ctrl && !e.altKey) focusEditor();
      return;
    }

    if (ctrl && e.code === 'KeyA') { e.preventDefault(); selectAll(); return; }
    if (e.key === 'Delete') { e.preventDefault(); deleteSelected(); return; }
    if (e.key === 'F2') { e.preventDefault(); editSelected(); return; }
    if (e.key === 'Escape') { clearSelection(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); moveSelection(1); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); moveSelection(-1); return; }
    if (e.key === ' ' && selection.size) {
      e.preventDefault();
      [...selection].forEach((id) => toggleItem(id));
      return;
    }
    if (e.key === 'Enter' && selection.size === 1) {
      e.preventDefault();
      const id = [...selection][0];
      if (isTaskView()) startEdit(id); else navigate(id, 'forward');
      return;
    }
    // Start typing anywhere: the letters go into the new-task box.
    if (e.key.length === 1 && !ctrl && !e.altKey && e.key !== ' ') focusInput();
  });

  // Mouse back / forward side buttons.
  window.addEventListener('mousedown', (e) => { if (e.button === 3 || e.button === 4) e.preventDefault(); });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 3) { e.preventDefault(); navCommand('back', 'mouse'); }
    if (e.button === 4) { e.preventDefault(); navCommand('forward', 'mouse'); }
  });
  api.onNav((dir) => navCommand(dir === 'forward' ? 'forward' : 'back', 'app'));

  // No file drops / page navigation inside the app.
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());

  window.addEventListener('beforeunload', () => {
    flushNote();
    if (editing) editing.finish(true);
    api.saveSync(serialize());
  });

  // ------------------------------------------------------------------
  // Reminders: while the app is open, a Windows alert pops up when a task's time arrives
  // ------------------------------------------------------------------
  const reminded = new Set();
  const reminderLog = [];
  const pad2 = (n) => String(n).padStart(2, '0');

  function checkReminders(now = new Date()) {
    const hhmm = pad2(now.getHours()) + ':' + pad2(now.getMinutes());
    const day = now.getFullYear() + '-' + (now.getMonth() + 1) + '-' + now.getDate();
    const visit = (item, parent) => {
      if (!item.time || item.done || item.time !== hhmm) return;
      const key = item.id + '|' + day + '|' + item.time;
      if (reminded.has(key)) return;
      reminded.add(key);
      const body = `יש לך עכשיו ${item.text}!` + (parent ? `\n(${parent.text})` : '');
      reminderLog.push({ id: item.id, title: `⏰ ${item.time}`, body, result: null });
      Sounds.play('remind');
      if (IS_WEB) showReminderBanner(item, parent);
      api.notify({ id: item.id, title: `⏰ ${item.time}`, body, silent: state.settings.muted });
    };
    state.tasks.forEach((t) => {
      visit(t, null);
      t.subtasks.forEach((s) => visit(s, t));
    });
  }

  api.onNotifyResult((r) => {
    const entry = [...reminderLog].reverse().find((x) => x.id === r.id && !x.result);
    if (entry) entry.result = r;
  });

  // Clicking the alert opens the list that holds the task, with the task selected.
  function revealItem(id) {
    const f = findItem(id);
    if (!f) return;
    const key = f.parent ? f.parent.id : 'main';
    if (current.key !== key) navigate(key, key === 'main' ? 'back' : 'forward');
    selection.clear();
    selection.add(id);
    anchor = id;
    renderView();
    const li = current.el.querySelector(`.task[data-id="${id}"]`);
    if (li) {
      li.scrollIntoView({ block: 'center', behavior: 'smooth' });
      if (!reduceMotion) li.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.03)' }, { transform: 'scale(1)' }], { duration: 500, iterations: 2 });
    }
  }
  api.onOpenItem(revealItem);

  // Phone version: a banner inside the app when a task's time arrives.
  let reminderTimer = 0;
  let reminderId = null;
  function showReminderBanner(item, parent) {
    const el = $('#reminder');
    $('#reminder-title').textContent = `⏰ ${item.time}` + (parent ? ` · ${parent.text}` : '');
    $('#reminder-body').textContent = `יש לך עכשיו ${item.text}!`;
    reminderId = item.id;
    el.hidden = false;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    clearTimeout(reminderTimer);
    reminderTimer = setTimeout(hideReminderBanner, 60000);
  }
  function hideReminderBanner() {
    const el = $('#reminder');
    clearTimeout(reminderTimer);
    el.classList.remove('show');
    setTimeout(() => { if (!el.classList.contains('show')) el.hidden = true; }, 450);
  }
  $('#reminder-open').addEventListener('click', () => { const id = reminderId; hideReminderBanner(); revealItem(id); });
  $('#reminder-close').addEventListener('click', hideReminderBanner);

  // Phone version: the side menu slides in from the right.
  function openDrawer() { document.body.classList.add('drawer-open'); }
  function closeDrawer() { document.body.classList.remove('drawer-open'); }
  $('#btn-menu').addEventListener('click', () => {
    if (document.body.classList.contains('drawer-open')) closeDrawer(); else openDrawer();
  });
  $('#drawer-backdrop').addEventListener('click', closeDrawer);
  window.addEventListener('resize', () => { renderSidebar(); if (!isPhone()) closeDrawer(); });

  // Phone version: the phone's own Back button (Android) goes back inside the app.
  if (IS_WEB) {
    window.history.replaceState({ fourtoday: 'base' }, '');
    window.history.pushState({ fourtoday: 'guard' }, '');
    window.addEventListener('popstate', () => {
      const guard = () => window.history.pushState({ fourtoday: 'guard' }, '');
      if (document.body.classList.contains('drawer-open')) { closeDrawer(); guard(); return; }
      if (!timeModal.hidden) { timeResolve && timeResolve(null); guard(); return; }
      if (!modal.hidden) { modalResolve && modalResolve(false); guard(); return; }
      if (celebrating) { closeCelebration(); guard(); return; }
      if (findStep(-1) >= 0) { goBack(); guard(); }
    });
  }

  // ------------------------------------------------------------------
  // Start
  // ------------------------------------------------------------------
  applyTheme();
  applySound();
  renderDate();
  setInterval(renderDate, 30000);
  setInterval(() => checkReminders(), 10000);
  setTimeout(() => checkReminders(), 1500);
  showView('main', null);

  // Read-only hooks used by the automated tests.
  window.__4today = {
    state: () => JSON.parse(serialize()),
    view: () => current.key,
    history: () => ({ history: history.slice(), index: hIndex }),
    selection: () => [...selection],
    sounds: () => Sounds.log.slice(),
    celebrating: () => celebrating,
    reminders: () => JSON.parse(JSON.stringify(reminderLog)),
    checkRemindersAt: (iso) => checkReminders(new Date(iso)),
    noteHTML: () => { const ed = noteEditor(); return ed ? ed.innerHTML : null; },
  };
})();
