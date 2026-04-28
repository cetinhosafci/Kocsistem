'use strict';

/* =========================================================
   TASKFLOW — Full-featured Kanban
   ✓ Auth (register / login / logout, SHA-256 hashed passwords)
   ✓ Per-user board data in localStorage
   ✓ Card drag-and-drop between columns (mouse + touch long-press)
   ✓ Column drag-and-drop reordering
   ✓ Fractional indexing — one UPDATE per move, no reindex
   ✓ Card edit: title, description, tag, due date
   ✓ Activity log per card (move history with timestamps)
   ✓ Persistent ordering on page refresh
   ✓ Mobile responsive board layout
   ✓ Visual feedback: ghost, drop placeholder, drag-over highlight
========================================================= */

/* ─── Password hashing (Web Crypto SHA-256) ─── */
async function hashPassword(pw) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pw + '_tf_salt_v1'));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2,'0')).join('');
}

/* ─── User store ─── */
function getUsers()        { try { return JSON.parse(localStorage.getItem('tf_users') || '[]'); } catch { return []; } }
function saveUsers(u)      { localStorage.setItem('tf_users', JSON.stringify(u)); }
function getUserByEmail(e) { return getUsers().find(u => u.email.toLowerCase() === e.toLowerCase()); }

/* ─── Session ─── */
function getSession()    { try { return JSON.parse(localStorage.getItem('tf_session') || 'null'); } catch { return null; } }
function setSession(u)   { localStorage.setItem('tf_session', JSON.stringify({ userId: u.id, email: u.email, name: u.name })); }
function clearSession()  { localStorage.removeItem('tf_session'); }

/* ─── Board storage (per user) ─── */
function boardKey(uid) { return 'tf_board_' + uid; }

function defaultBoard() {
  return {
    boardName: 'Product Roadmap',
    columns: [
      { id: 'c1', title: 'Backlog',     pos: 1000 },
      { id: 'c2', title: 'In Progress', pos: 2000 },
      { id: 'c3', title: 'Review',      pos: 3000 },
      { id: 'c4', title: 'Done',        pos: 4000 },
    ],
    cards: [
      { id: 'k1', colId: 'c1', title: 'Set up CI/CD pipeline',     desc: 'GitHub Actions for automated tests and deploys', tag: 'dx',     pos: 1000, due: null, activity: [] },
      { id: 'k2', colId: 'c1', title: 'Design system tokens',       desc: 'Color, spacing, typography variables in CSS',   tag: 'design', pos: 2000, due: null, activity: [] },
      { id: 'k3', colId: 'c1', title: 'Auth rate limiting',         desc: 'Prevent brute-force attacks on login',          tag: 'bug',    pos: 3000, due: null, activity: [] },
      { id: 'k4', colId: 'c1', title: 'Write API docs',             desc: 'OpenAPI spec for all public endpoints',         tag: 'docs',   pos: 4000, due: null, activity: [] },
      { id: 'k5', colId: 'c2', title: 'Drag & drop implementation', desc: 'Fractional indexing for persistent ordering',   tag: 'feat',   pos: 1000, due: null, activity: [] },
      { id: 'k6', colId: 'c2', title: 'Database schema v2',         desc: 'Labels, due dates, and member assignments',     tag: 'dx',     pos: 2000, due: null, activity: [] },
      { id: 'k7', colId: 'c3', title: 'Card detail modal',          desc: 'Edit title, description, tags and comments',   tag: 'feat',   pos: 1000, due: null, activity: [] },
      { id: 'k8', colId: 'c4', title: 'Project bootstrap',          desc: 'Next.js + Supabase setup complete',            tag: 'dx',     pos: 1000, due: null, activity: [] },
    ]
  };
}

function loadState(uid) {
  try {
    const raw = localStorage.getItem(boardKey(uid));
    state = raw ? JSON.parse(raw) : defaultBoard();
    // Migration: add missing fields to old cards
    state.cards.forEach(c => {
      if (!c.activity) c.activity = [];
      if (c.due === undefined) c.due = null;
    });
  } catch { state = defaultBoard(); }
}
function saveState() {
  const s = getSession(); if (!s) return;
  try { localStorage.setItem(boardKey(s.userId), JSON.stringify(state)); } catch {}
}

/* ─── Tags ─── */
const TAGS = [
  { id: 'feat',   label: 'Feature', bg: '#dbeafe', color: '#1e40af' },
  { id: 'bug',    label: 'Bug',     bg: '#fee2e2', color: '#991b1b' },
  { id: 'design', label: 'Design',  bg: '#fce7f3', color: '#9d174d' },
  { id: 'dx',     label: 'DX',      bg: '#d1fae5', color: '#065f46' },
  { id: 'perf',   label: 'Perf',    bg: '#fef3c7', color: '#92400e' },
  { id: 'docs',   label: 'Docs',    bg: '#ede9fe', color: '#5b21b6' },
];

/* ─── Fractional indexing ─── */
function midPos(before, after) {
  if (before === null && after === null) return 1000;
  if (before === null) return after - 500;
  if (after === null)  return before + 500;
  return (before + after) / 2;
}

/* ─── Helpers ─── */
function genId()      { return Date.now().toString(36) + Math.random().toString(36).slice(2,6); }
function escHtml(s)   { if (!s) return ''; return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
function getColCards(colId) { return state.cards.filter(c => c.colId === colId).sort((a,b) => a.pos - b.pos); }
function getTag(id)   { return TAGS.find(t => t.id === id) || null; }
function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso); if (isNaN(d)) return '';
  return d.toLocaleDateString('en-GB', { day:'numeric', month:'short', year:'numeric' });
}
function isOverdue(iso) {
  if (!iso) return false;
  return new Date(iso) < new Date(new Date().toDateString());
}
function logActivity(card, msg) {
  if (!card.activity) card.activity = [];
  card.activity.unshift({ msg, ts: Date.now() });
  if (card.activity.length > 30) card.activity.length = 30; // cap
}
function timeAgo(ts) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60)   return 'just now';
  if (s < 3600) return Math.floor(s/60) + 'm ago';
  if (s < 86400) return Math.floor(s/3600) + 'h ago';
  return Math.floor(s/86400) + 'd ago';
}

/* ─── App state ─── */
let state        = null;
let modalCardId  = null;
let editingColId = null;

/* =========================================================
   DRAG STATE — cards AND columns share same engine
   dragType: 'card' | 'column'
========================================================= */
let drag = {
  active: false,
  type: null,           // 'card' | 'column'
  id: null,             // cardId or colId being dragged
  srcColId: null,       // for cards
  overColId: null,      // for cards: target column
  overCardId: null,     // for cards: card to insert before/after
  overPosition: null,   // 'above' | 'below'
  overColumnId: null,   // for columns: column to insert before/after
  overColPosition: null,// 'left' | 'right'
  ghost: null,
  offX: 0, offY: 0,
};

/* ─── Touch long-press state ─── */
let touchTimer    = null;
let touchStartX   = 0;
let touchStartY   = 0;
const LONG_PRESS  = 380; // ms before drag begins on touch
const TOUCH_SLOP  = 8;   // px movement tolerance before cancelling long-press

/* =========================================================
   BOOT
========================================================= */
function boot() {
  const s = getSession();
  if (s) { loadState(s.userId); showApp(s); }
  else   { showAuthScreen('login'); }
}

/* =========================================================
   AUTH SCREEN
========================================================= */
function showAuthScreen(mode) {
  document.getElementById('app').style.display         = 'none';
  document.getElementById('auth-screen').style.display = 'flex';

  const isLogin  = mode === 'login';
  document.getElementById('auth-screen').innerHTML = `
    <div class="auth-left">
      <div class="auth-brand">
        <div class="auth-logo">Task<span>Flow</span></div>
        <p class="auth-tagline">Organize your work.<br>Ship faster.</p>
      </div>
      <div class="auth-features">
        <div class="auth-feat"><span class="feat-dot"></span>Drag-and-drop Kanban boards</div>
        <div class="auth-feat"><span class="feat-dot"></span>Reorder columns and cards</div>
        <div class="auth-feat"><span class="feat-dot"></span>Tags, due dates, activity log</div>
        <div class="auth-feat"><span class="feat-dot"></span>Persistent — survives refresh</div>
      </div>
    </div>
    <div class="auth-right">
      <div class="auth-box">
        <div class="auth-box-header">
          <h1 class="auth-title">${isLogin ? 'Welcome back' : 'Create account'}</h1>
          <p class="auth-subtitle">${isLogin ? 'Sign in to your workspace' : 'Get started for free'}</p>
        </div>
        <div id="auth-error" class="auth-error"></div>
        ${!isLogin ? `<div class="field"><label>Full name</label><input type="text" id="auth-name" placeholder="Alex Johnson" maxlength="60" autocomplete="name"></div>` : ''}
        <div class="field"><label>Email</label><input type="email" id="auth-email" placeholder="you@example.com" autocomplete="email"></div>
        <div class="field"><label>Password</label>
          <div class="pw-wrap">
            <input type="password" id="auth-pw" placeholder="${isLogin ? 'Your password' : 'Min. 6 characters'}" autocomplete="${isLogin ? 'current-password':'new-password'}">
            <button type="button" class="pw-toggle" onclick="togglePwVis()" title="Show/hide">
              <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><ellipse cx="10" cy="10" rx="8" ry="5"/><circle cx="10" cy="10" r="2.5" fill="currentColor" stroke="none"/></svg>
            </button>
          </div>
        </div>
        ${!isLogin ? `<div class="field"><label>Confirm password</label><input type="password" id="auth-confirm" placeholder="Repeat password"></div>` : ''}
        <button class="btn btn-primary auth-submit" id="auth-btn" onclick="${isLogin ? 'doLogin()' : 'doRegister()'}">
          ${isLogin ? 'Sign in' : 'Create account'}
        </button>
        ${isLogin ? `<div class="auth-demo">Demo: <strong>demo@taskflow.com</strong> / <strong>demo123</strong></div>` : ''}
        <div class="auth-switch">
          ${isLogin
            ? 'No account? <a href="#" onclick="showAuthScreen(\'register\');return false">Sign up</a>'
            : 'Have an account? <a href="#" onclick="showAuthScreen(\'login\');return false">Sign in</a>'}
        </div>
      </div>
    </div>`;

  setTimeout(() => (document.getElementById(isLogin ? 'auth-email' : 'auth-name') || document.getElementById('auth-email'))?.focus(), 80);

  document.getElementById('auth-screen').onkeydown = e => {
    if (e.key === 'Enter') { e.preventDefault(); isLogin ? doLogin() : doRegister(); }
  };

  seedDemo();
}

function seedDemo() {
  hashPassword('demo123').then(hash => {
    const users = getUsers();
    if (!users.find(u => u.email === 'demo@taskflow.com')) {
      users.push({ id: genId(), email: 'demo@taskflow.com', name: 'Demo User', passwordHash: hash, createdAt: Date.now() });
      saveUsers(users);
    }
  });
}

function togglePwVis() {
  const inp = document.getElementById('auth-pw');
  if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
}

function setAuthErr(msg) {
  const el = document.getElementById('auth-error');
  if (!el) return;
  el.textContent   = msg;
  el.style.display = msg ? 'block' : 'none';
}

function setAuthBusy(busy) {
  const btn = document.getElementById('auth-btn');
  if (btn) { btn.disabled = busy; if (busy) btn.textContent = 'Please wait…'; }
}

async function doRegister() {
  const name = (document.getElementById('auth-name')?.value || '').trim();
  const email = (document.getElementById('auth-email')?.value || '').trim();
  const pw    = document.getElementById('auth-pw')?.value || '';
  const conf  = document.getElementById('auth-confirm')?.value || '';
  setAuthErr('');
  if (!name)                                    return setAuthErr('Enter your full name.');
  if (!email || !/\S+@\S+\.\S+/.test(email))    return setAuthErr('Enter a valid email.');
  if (pw.length < 6)                            return setAuthErr('Password must be at least 6 characters.');
  if (pw !== conf)                              return setAuthErr('Passwords do not match.');
  if (getUserByEmail(email))                    return setAuthErr('An account with this email already exists.');
  setAuthBusy(true);
  const user = { id: genId(), email: email.toLowerCase(), name, passwordHash: await hashPassword(pw), createdAt: Date.now() };
  const users = getUsers(); users.push(user); saveUsers(users);
  setSession(user); loadState(user.id); showApp(user);
  showToast('Welcome, ' + name.split(' ')[0] + '!');
}

async function doLogin() {
  const email = (document.getElementById('auth-email')?.value || '').trim();
  const pw    = document.getElementById('auth-pw')?.value || '';
  setAuthErr('');
  if (!email)  return setAuthErr('Enter your email.');
  if (!pw)     return setAuthErr('Enter your password.');
  setAuthBusy(true);
  const user = getUserByEmail(email);
  if (!user) { setAuthBusy(false); return setAuthErr('No account found for this email.'); }
  if (await hashPassword(pw) !== user.passwordHash) { setAuthBusy(false); return setAuthErr('Incorrect password.'); }
  setSession(user); loadState(user.id); showApp(user);
  showToast('Welcome back, ' + user.name.split(' ')[0] + '!');
}

function logout() {
  showConfirm('Sign out of TaskFlow?', () => {
    clearSession(); state = null; modalCardId = null; editingColId = null;
    resetDrag();
    showAuthScreen('login'); showToast('Signed out');
  }, 'Sign out', false);
}

/* =========================================================
   APP SCREEN
========================================================= */
function showApp(session) {
  document.getElementById('auth-screen').style.display = 'none';
  document.getElementById('app').style.display         = 'flex';
  const uname = document.getElementById('topbar-user-name');
  const avatar = document.getElementById('topbar-avatar');
  if (uname)  uname.textContent  = session.name.split(' ')[0];
  if (avatar) avatar.textContent = initials(session.name);
  render();
}

function initials(name) {
  const p = name.trim().split(/\s+/);
  return (p.length >= 2 ? p[0][0] + p[p.length-1][0] : name.slice(0,2)).toUpperCase();
}

/* =========================================================
   RENDER
========================================================= */
function render() {
  const board = document.getElementById('board');
  if (!board || !state) return;
  const cols = [...state.columns].sort((a,b) => a.pos - b.pos);
  board.innerHTML = '';
  const nl = document.getElementById('board-name-label');
  if (nl) nl.textContent = state.boardName;
  cols.forEach(col => renderColumn(board, col));
  // Add column button
  const btn = document.createElement('button');
  btn.className = 'add-col-btn';
  btn.innerHTML = svgPlus(14) + ' Add Column';
  btn.onclick   = addColumn;
  board.appendChild(btn);
  if (modalCardId) { const c = state.cards.find(c => c.id === modalCardId); if (c) renderModal(c); }
}

/* ─── Column ─── */
function renderColumn(board, col) {
  const cards = getColCards(col.id);
  const isDraggingThisCol = drag.active && drag.type === 'column' && drag.id === col.id;
  const isDropTarget      = drag.active && drag.type === 'column' && drag.overColumnId === col.id;
  const isCardDropTarget  = drag.active && drag.type === 'card'   && drag.overColId === col.id && drag.overCardId === null;

  const colEl = document.createElement('div');
  colEl.className = 'col'
    + (isDraggingThisCol ? ' col-dragging' : '')
    + (isDropTarget      ? ' col-drop-target col-drop-' + (drag.overColPosition || 'right') : '')
    + (isCardDropTarget  ? ' drag-over' : '');
  colEl.dataset.colId = col.id;

  /* ── Col Header ── */
  const hdr  = document.createElement('div'); hdr.className = 'col-header';
  const left = document.createElement('div'); left.className = 'col-header-left';

  // Column drag handle
  const handle = document.createElement('div');
  handle.className = 'col-drag-handle';
  handle.title     = 'Drag to reorder column';
  handle.innerHTML = svgGrip();
  handle.addEventListener('mousedown',  e => { if (e.button === 0) startColDrag(e, col.id); });
  handle.addEventListener('touchstart', e => startColTouchDrag(e, col.id), { passive: false });
  left.appendChild(handle);

  if (editingColId === col.id) {
    const inp = document.createElement('input');
    inp.className = 'col-title-input'; inp.value = col.title; inp.maxLength = 40;
    inp.onblur    = () => finishEditCol(col.id, inp.value);
    inp.onkeydown = e => { if (e.key === 'Enter') inp.blur(); if (e.key === 'Escape') { editingColId = null; render(); } };
    left.appendChild(inp);
    setTimeout(() => { inp.focus(); inp.select(); }, 0);
  } else {
    const t = document.createElement('span');
    t.className  = 'col-title'; t.textContent = col.title;
    t.title      = 'Double-click to rename';
    t.ondblclick = () => startEditCol(col.id);
    left.appendChild(t);
  }

  const badge = document.createElement('span');
  badge.className   = 'col-badge'; badge.textContent = cards.length;
  left.appendChild(badge);

  const delBtn = document.createElement('button');
  delBtn.className = 'col-del-btn'; delBtn.innerHTML = '&times;'; delBtn.title = 'Delete column';
  delBtn.onclick   = () => deleteColumn(col.id);

  hdr.appendChild(left); hdr.appendChild(delBtn);
  colEl.appendChild(hdr);

  /* ── Cards list ── */
  const list = document.createElement('div');
  list.className = 'cards-list'; list.id = 'list-' + col.id;

  if (cards.length === 0 && !(drag.active && drag.type === 'card' && drag.overColId === col.id)) {
    const empty = document.createElement('div');
    empty.className = 'col-empty';
    empty.innerHTML = svgEmpty() + '<p>Drop cards here</p>';
    list.appendChild(empty);
  }

  cards.forEach(card => {
    if (drag.active && drag.type === 'card' && drag.overColId === col.id && drag.overCardId === card.id && drag.overPosition === 'above')
      list.appendChild(makePlaceholder());
    list.appendChild(makeCardEl(card));
    if (drag.active && drag.type === 'card' && drag.overColId === col.id && drag.overCardId === card.id && drag.overPosition === 'below')
      list.appendChild(makePlaceholder());
  });

  if (drag.active && drag.type === 'card' && drag.overColId === col.id && drag.overCardId === null)
    list.appendChild(makePlaceholder());

  colEl.appendChild(list);

  /* ── Add card btn ── */
  const addBtn     = document.createElement('button');
  addBtn.className = 'add-card-btn';
  addBtn.innerHTML = svgPlus(12) + ' Add card';
  addBtn.onclick   = () => addCard(col.id);
  colEl.appendChild(addBtn);

  board.appendChild(colEl);
}

/* ─── Card element ─── */
function makeCardEl(card) {
  const tag        = getTag(card.tag);
  const isDragging = drag.active && drag.type === 'card' && drag.id === card.id;
  const overdue    = isOverdue(card.due);

  const el = document.createElement('div');
  el.className      = 'card' + (isDragging ? ' is-dragging' : '');
  el.dataset.cardId = card.id;

  const title = document.createElement('div');
  title.className = 'card-title'; title.textContent = card.title;
  el.appendChild(title);

  if (card.desc) {
    const desc = document.createElement('div');
    desc.className = 'card-desc'; desc.textContent = card.desc;
    el.appendChild(desc);
  }

  // Meta row: due date + tag + actions
  const footer   = document.createElement('div'); footer.className = 'card-footer';
  const metaLeft = document.createElement('div'); metaLeft.className = 'card-meta';

  if (card.due) {
    const due = document.createElement('span');
    due.className   = 'card-due' + (overdue ? ' overdue' : '');
    due.textContent = fmtDate(card.due);
    due.title       = overdue ? 'Overdue!' : 'Due ' + fmtDate(card.due);
    metaLeft.appendChild(due);
  }

  if (tag) {
    const tagEl = document.createElement('span');
    tagEl.className        = 'card-tag';
    tagEl.textContent      = tag.label;
    tagEl.style.background = tag.bg;
    tagEl.style.color      = tag.color;
    metaLeft.appendChild(tagEl);
  }

  footer.appendChild(metaLeft);

  // Action buttons — always visible on mobile, hover on desktop
  const actions = document.createElement('div'); actions.className = 'card-actions';

  const editBtn = document.createElement('button');
  editBtn.className = 'icon-btn'; editBtn.title = 'Edit'; editBtn.innerHTML = svgEdit();
  editBtn.onclick   = e => { e.stopPropagation(); openModal(card.id); };

  const delBtn = document.createElement('button');
  delBtn.className = 'icon-btn danger'; delBtn.title = 'Delete'; delBtn.innerHTML = svgX(11);
  delBtn.onclick   = e => { e.stopPropagation(); deleteCard(card.id); };

  actions.appendChild(editBtn); actions.appendChild(delBtn);
  footer.appendChild(actions);
  el.appendChild(footer);

  /* ── Drag listeners — card ── */
  el.addEventListener('mousedown',  e => { if (e.button === 0) startCardDrag(e, card.id, card.colId); });
  el.addEventListener('touchstart', e => startCardTouchDrag(e, card.id, card.colId), { passive: false });

  return el;
}

function makePlaceholder() {
  const ph = document.createElement('div'); ph.className = 'drop-placeholder'; return ph;
}

/* =========================================================
   DRAG — CARDS (mouse)
========================================================= */
function startCardDrag(e, cardId, colId) {
  if (e.target.closest('.icon-btn')) return;
  e.preventDefault();
  initCardDrag(cardId, colId, e.clientX, e.clientY);
}

function initCardDrag(cardId, colId, cx, cy) {
  const el = document.querySelector(`[data-card-id="${cardId}"]`);
  if (!el) return;
  const r = el.getBoundingClientRect();
  drag = { active: true, type: 'card', id: cardId, srcColId: colId,
    overColId: colId, overCardId: null, overPosition: 'end',
    overColumnId: null, overColPosition: null,
    ghost: null, offX: cx - r.left, offY: cy - r.top };

  drag.ghost = buildCardGhost(cardId, cx, cy);
  document.body.appendChild(drag.ghost);

  document.addEventListener('mousemove', onMouseMove);
  document.addEventListener('mouseup',   onMouseUp);
  render();
}

/* ─── CARDS (touch — long press) ─── */
function startCardTouchDrag(e, cardId, colId) {
  if (e.target.closest('.icon-btn')) return;
  const t = e.touches[0];
  touchStartX = t.clientX; touchStartY = t.clientY;

  clearTimeout(touchTimer);
  touchTimer = setTimeout(() => {
    // Remove pre-drag listeners before starting real drag
    document.removeEventListener('touchmove', cancelMove);
    document.removeEventListener('touchend',  cancelEnd);
    if (navigator.vibrate) navigator.vibrate(40);
    initCardDrag(cardId, colId, touchStartX, touchStartY);
    document.addEventListener('touchmove', onTouchMove, { passive: false });
    document.addEventListener('touchend',  onMouseUp);
  }, LONG_PRESS);

  // Cancel long-press if finger moves too much
  const cancelMove = ev => {
    const tt = ev.touches[0];
    if (Math.abs(tt.clientX - touchStartX) > TOUCH_SLOP || Math.abs(tt.clientY - touchStartY) > TOUCH_SLOP) {
      clearTimeout(touchTimer);
      document.removeEventListener('touchmove', cancelMove);
      document.removeEventListener('touchend',  cancelEnd);
    }
  };
  // Cancel long-press if finger lifts before timer fires
  const cancelEnd = () => {
    clearTimeout(touchTimer);
    document.removeEventListener('touchmove', cancelMove);
    document.removeEventListener('touchend',  cancelEnd);
  };

  document.addEventListener('touchmove', cancelMove, { passive: true });
  document.addEventListener('touchend',  cancelEnd,  { passive: true });
}

/* =========================================================
   DRAG — COLUMNS (mouse)
========================================================= */
function startColDrag(e, colId) {
  e.preventDefault();
  initColDrag(colId, e.clientX, e.clientY);
}

function initColDrag(colId, cx, cy) {
  const el = document.querySelector(`[data-col-id="${colId}"]`);
  if (!el) return;
  const r = el.getBoundingClientRect();
  drag = { active: true, type: 'column', id: colId, srcColId: null,
    overColId: null, overCardId: null, overPosition: null,
    overColumnId: null, overColPosition: null,
    ghost: null, offX: cx - r.left, offY: cy - r.top };

  const col = state.columns.find(c => c.id === colId);
  const ghost = document.createElement('div');
  ghost.className = 'col-ghost';
  ghost.style.left   = (cx - drag.offX) + 'px';
  ghost.style.top    = (cy - drag.offY) + 'px';
  ghost.style.width  = r.width + 'px';
  ghost.textContent  = col ? col.title : '';
  document.body.appendChild(ghost);
  drag.ghost = ghost;

  document.addEventListener('mousemove', onMouseMove);
  document.addEventListener('mouseup',   onMouseUp);
  render();
}

/* ─── COLUMNS (touch) ─── */
function startColTouchDrag(e, colId) {
  e.preventDefault(); // allow immediate drag on column handle
  const t = e.touches[0];
  if (navigator.vibrate) navigator.vibrate(40);
  initColDrag(colId, t.clientX, t.clientY);
  document.addEventListener('touchmove', onTouchMove, { passive: false });
  document.addEventListener('touchend',  onMouseUp);
}

/* =========================================================
   DRAG — SHARED MOVE / END
   Ghost position updates every event for smoothness.
   render() is throttled via rAF — fires at most once per
   animation frame (~60fps) regardless of mousemove rate.
========================================================= */
let rafPending = false;

function scheduleRender() {
  if (rafPending) return;
  rafPending = true;
  requestAnimationFrame(() => { rafPending = false; render(); });
}

function onMouseMove(e) { moveDrag(e.clientX, e.clientY); }
function onTouchMove(e) { e.preventDefault(); const t = e.touches[0]; moveDrag(t.clientX, t.clientY); }

function moveDrag(cx, cy) {
  if (!drag.active) return;
  // Ghost follows pointer immediately — no throttle needed here
  drag.ghost.style.left = (cx - drag.offX) + 'px';
  drag.ghost.style.top  = (cy - drag.offY) + 'px';

  drag.ghost.style.display = 'none';
  const el = document.elementFromPoint(cx, cy);
  drag.ghost.style.display = '';

  if (drag.type === 'card') {
    let newOverCol  = drag.overColId;
    let newOverCard = null;
    let newOverPos  = 'end';
    const colEl  = el?.closest('[data-col-id]');
    const cardEl = el?.closest('[data-card-id]');
    if (colEl) newOverCol = colEl.dataset.colId;
    if (cardEl && cardEl.dataset.cardId !== drag.id) {
      newOverCard = cardEl.dataset.cardId;
      const r = cardEl.getBoundingClientRect();
      newOverPos = cy < r.top + r.height / 2 ? 'above' : 'below';
      if (!colEl) { const pc = cardEl.closest('[data-col-id]'); if (pc) newOverCol = pc.dataset.colId; }
    }
    if (newOverCol !== drag.overColId || newOverCard !== drag.overCardId || newOverPos !== drag.overPosition) {
      drag.overColId = newOverCol; drag.overCardId = newOverCard; drag.overPosition = newOverPos;
      scheduleRender(); // throttled — max once per animation frame
    }
  } else {
    // Column drag — find which column we're hovering
    let newOverCol = null;
    let newOverPos = 'right';
    const colEl = el?.closest('[data-col-id]');
    if (colEl && colEl.dataset.colId !== drag.id) {
      newOverCol = colEl.dataset.colId;
      const r  = colEl.getBoundingClientRect();
      newOverPos = cx < r.left + r.width / 2 ? 'left' : 'right';
    }
    if (newOverCol !== drag.overColumnId || newOverPos !== drag.overColPosition) {
      drag.overColumnId = newOverCol; drag.overColPosition = newOverPos;
      scheduleRender(); // throttled — max once per animation frame
    }
  }
}

function onMouseUp() {
  clearTimeout(touchTimer);
  document.removeEventListener('mousemove', onMouseMove);
  document.removeEventListener('mouseup',   onMouseUp);
  document.removeEventListener('touchmove', onTouchMove);
  document.removeEventListener('touchend',  onMouseUp);
  if (drag.ghost) { drag.ghost.remove(); drag.ghost = null; }

  if (!drag.active) return;

  if (drag.type === 'card')   commitCardDrag();
  else                        commitColDrag();
}

/* ─── Commit card drop ─── */
function commitCardDrag() {
  if (!drag.overColId) { resetDrag(); render(); return; }
  const card = state.cards.find(c => c.id === drag.id);
  if (!card)            { resetDrag(); render(); return; }

  const oldCol  = state.columns.find(c => c.id === card.colId);
  const newCol  = state.columns.find(c => c.id === drag.overColId);
  const moved   = card.colId !== drag.overColId;

  const colCards = state.cards.filter(c => c.colId === drag.overColId && c.id !== drag.id).sort((a,b) => a.pos - b.pos);
  let newPos;
  if (drag.overCardId) {
    const idx = colCards.findIndex(c => c.id === drag.overCardId);
    newPos = drag.overPosition === 'above'
      ? midPos(idx > 0 ? colCards[idx-1].pos : null, colCards[idx].pos)
      : midPos(colCards[idx].pos, idx+1 < colCards.length ? colCards[idx+1].pos : null);
  } else {
    newPos = midPos(colCards.length ? colCards[colCards.length-1].pos : null, null);
  }

  if (moved) {
    logActivity(card, `Moved from "${oldCol?.title || '?'}" → "${newCol?.title || '?'}"`);
    showToast(`Moved to "${newCol?.title || 'column'}"`);
  }

  card.colId = drag.overColId;
  card.pos   = newPos;
  resetDrag(); saveState(); render();
}

/* ─── Commit column drop ─── */
function commitColDrag() {
  if (!drag.overColumnId) { resetDrag(); render(); return; }

  const cols   = [...state.columns].sort((a,b) => a.pos - b.pos);
  const ovIdx  = cols.findIndex(c => c.id === drag.overColumnId);
  const srcCol = state.columns.find(c => c.id === drag.id);
  if (!srcCol || ovIdx === -1) { resetDrag(); render(); return; }

  // Remove dragged column from list, insert at new position
  const others = cols.filter(c => c.id !== drag.id);
  let insertAt = ovIdx;
  // Adjust index after removal
  const srcIdx = cols.findIndex(c => c.id === drag.id);
  if (srcIdx < ovIdx) insertAt = ovIdx - 1;

  const finalIdx = drag.overColPosition === 'left' ? insertAt : insertAt + 1;
  others.splice(Math.max(0, Math.min(finalIdx, others.length)), 0, srcCol);

  // Reassign positions
  others.forEach((c, i) => { c.pos = (i + 1) * 1000; });

  showToast(`Column reordered`);
  resetDrag(); saveState(); render();
}

function resetDrag() {
  drag = { active: false, type: null, id: null, srcColId: null,
    overColId: null, overCardId: null, overPosition: null,
    overColumnId: null, overColPosition: null,
    ghost: null, offX: 0, offY: 0 };
}

/* ─── Build card ghost ─── */
function buildCardGhost(cardId, cx, cy) {
  const card = state.cards.find(c => c.id === cardId);
  const tag  = card ? getTag(card.tag) : null;
  const g    = document.createElement('div');
  g.className    = 'drag-ghost';
  g.style.left   = (cx - drag.offX) + 'px';
  g.style.top    = (cy - drag.offY) + 'px';

  const t = document.createElement('div'); t.className = 'card-title'; t.textContent = card?.title || '';
  g.appendChild(t);
  if (card?.desc) {
    const d = document.createElement('div'); d.className = 'card-desc';
    d.textContent = card.desc.slice(0,80) + (card.desc.length > 80 ? '…' : '');
    g.appendChild(d);
  }
  if (tag) {
    const tg = document.createElement('span'); tg.className = 'card-tag';
    tg.textContent = tag.label; tg.style.background = tag.bg; tg.style.color = tag.color;
    tg.style.display = 'inline-block'; tg.style.marginTop = '7px';
    g.appendChild(tg);
  }
  return g;
}

/* =========================================================
   COLUMN ACTIONS
========================================================= */
function addColumn() {
  const title = prompt('Column name:');
  if (!title?.trim()) return;
  const maxPos = state.columns.length ? Math.max(...state.columns.map(c => c.pos)) : 0;
  state.columns.push({ id: genId(), title: title.trim(), pos: maxPos + 1000 });
  saveState(); render(); showToast('Column added');
}

function deleteColumn(colId) {
  const col   = state.columns.find(c => c.id === colId);
  const count = state.cards.filter(c => c.colId === colId).length;
  showConfirm(count > 0 ? `Delete "${col?.title}" and its ${count} card(s)?` : `Delete "${col?.title}"?`, () => {
    state.columns = state.columns.filter(c => c.id !== colId);
    state.cards   = state.cards.filter(c => c.colId !== colId);
    saveState(); render(); showToast('Column deleted');
  });
}

function startEditCol(colId)  { editingColId = colId; render(); }
function finishEditCol(colId, v) {
  const val = v?.trim(); if (val) { const c = state.columns.find(c => c.id === colId); if (c) c.title = val; saveState(); }
  editingColId = null; render();
}

/* =========================================================
   CARD ACTIONS
========================================================= */
function addCard(colId) {
  const title = prompt('Card title:');
  if (!title?.trim()) return;
  const cc = getColCards(colId);
  state.cards.push({ id: genId(), colId, title: title.trim(), desc: '', tag: null, pos: midPos(cc.length ? cc[cc.length-1].pos : null, null), due: null, activity: [] });
  saveState(); render(); showToast('Card added');
}

function deleteCard(cardId) {
  const c = state.cards.find(c => c.id === cardId);
  showConfirm(`Delete "${c?.title || 'this card'}"?`, () => {
    state.cards = state.cards.filter(c => c.id !== cardId);
    saveState(); render(); showToast('Card deleted');
  });
}

/* =========================================================
   MODAL — Edit card (title, desc, tag, due date, activity log)
========================================================= */
function openModal(cardId) {
  modalCardId = cardId;
  const c = state.cards.find(c => c.id === cardId);
  if (c) renderModal(c);
}

function renderModal(card) {
  let root = document.getElementById('modal-root');
  if (!root) { root = document.createElement('div'); root.id = 'modal-root'; document.body.appendChild(root); }
  root.innerHTML = '';
  let selTag = card.tag;

  const backdrop = document.createElement('div'); backdrop.className = 'modal-backdrop';
  backdrop.onclick = e => { if (e.target === backdrop) closeModal(); };

  const modal = document.createElement('div'); modal.className = 'modal'; modal.onclick = e => e.stopPropagation();

  // Header
  const hdr = document.createElement('div'); hdr.className = 'modal-header';
  const mTitle = document.createElement('div'); mTitle.className = 'modal-title'; mTitle.textContent = 'Edit Card';
  const closeBtn = document.createElement('button'); closeBtn.className = 'modal-close'; closeBtn.innerHTML = '&times;'; closeBtn.onclick = closeModal;
  hdr.appendChild(mTitle); hdr.appendChild(closeBtn); modal.appendChild(hdr);

  // Two-column layout for main fields + activity
  const body = document.createElement('div'); body.className = 'modal-body';

  // Left: fields
  const fields = document.createElement('div'); fields.className = 'modal-fields';

  const titleWrap = makeFieldWrap('Title');
  const titleInp = document.createElement('input');
  titleInp.type = 'text'; titleInp.value = card.title; titleInp.maxLength = 120; titleInp.id = 'modal-title';
  titleInp.onkeydown = e => { if (e.key === 'Enter') doSave(); };
  titleWrap.appendChild(titleInp); fields.appendChild(titleWrap);

  const descWrap = makeFieldWrap('Description');
  const descArea = document.createElement('textarea');
  descArea.value = card.desc || ''; descArea.id = 'modal-desc'; descArea.placeholder = 'Add a description…'; descArea.rows = 3;
  descWrap.appendChild(descArea); fields.appendChild(descWrap);

  const dueWrap = makeFieldWrap('Due date');
  const dueInp  = document.createElement('input');
  dueInp.type  = 'date'; dueInp.id = 'modal-due'; dueInp.value = card.due || '';
  dueWrap.appendChild(dueInp); fields.appendChild(dueWrap);

  const tagWrap  = makeFieldWrap('Tag');
  const tagGrid  = document.createElement('div'); tagGrid.className = 'tag-grid';
  function buildTagGrid() {
    tagGrid.innerHTML = '';
    TAGS.forEach(t => {
      const opt = document.createElement('span');
      opt.className = 'tag-opt' + (selTag === t.id ? ' active' : '');
      opt.textContent = t.label; opt.style.background = t.bg; opt.style.color = t.color;
      opt.onclick = () => { selTag = selTag === t.id ? null : t.id; buildTagGrid(); };
      tagGrid.appendChild(opt);
    });
    if (selTag) {
      const none = document.createElement('span'); none.className = 'tag-opt';
      none.textContent = '✕ None'; none.style.cssText = 'background:#f1f0ed;color:#6e6b65';
      none.onclick = () => { selTag = null; buildTagGrid(); };
      tagGrid.appendChild(none);
    }
  }
  buildTagGrid();
  tagWrap.appendChild(tagGrid); fields.appendChild(tagWrap);
  body.appendChild(fields);

  // Right: activity log
  if (card.activity && card.activity.length > 0) {
    const actWrap = document.createElement('div'); actWrap.className = 'modal-activity';
    const actTitle = document.createElement('div'); actTitle.className = 'activity-title'; actTitle.textContent = 'Activity';
    actWrap.appendChild(actTitle);
    const actList = document.createElement('div'); actList.className = 'activity-list';
    card.activity.forEach(a => {
      const item = document.createElement('div'); item.className = 'activity-item';
      item.innerHTML = `<span class="activity-msg">${escHtml(a.msg)}</span><span class="activity-ts">${timeAgo(a.ts)}</span>`;
      actList.appendChild(item);
    });
    actWrap.appendChild(actList);
    body.appendChild(actWrap);
  }

  modal.appendChild(body);

  // Footer
  const footer = document.createElement('div'); footer.className = 'modal-footer';
  const cancelBtn = document.createElement('button'); cancelBtn.className = 'btn'; cancelBtn.textContent = 'Cancel'; cancelBtn.onclick = closeModal;
  const saveBtn   = document.createElement('button'); saveBtn.className = 'btn btn-primary'; saveBtn.textContent = 'Save changes'; saveBtn.onclick = doSave;
  footer.appendChild(cancelBtn); footer.appendChild(saveBtn); modal.appendChild(footer);

  backdrop.appendChild(modal); root.appendChild(backdrop);
  setTimeout(() => document.getElementById('modal-title')?.focus(), 50);

  function doSave() {
    const t = document.getElementById('modal-title')?.value.trim();
    const d = document.getElementById('modal-desc')?.value.trim();
    const due = document.getElementById('modal-due')?.value || null;
    if (!t) { document.getElementById('modal-title')?.focus(); return; }
    const c2 = state.cards.find(c => c.id === modalCardId);
    if (c2) { c2.title = t; c2.desc = d; c2.tag = selTag; c2.due = due || null; }
    saveState(); closeModal(); showToast('Card saved');
  }
}

function makeFieldWrap(lbl) {
  const w = document.createElement('div'); w.className = 'field';
  const l = document.createElement('label'); l.textContent = lbl;
  w.appendChild(l); return w;
}

function closeModal() {
  modalCardId = null;
  const el = document.getElementById('modal-root'); if (el) el.innerHTML = '';
  render();
}

/* =========================================================
   CONFIRM DIALOG
========================================================= */
function showConfirm(msg, onOk, label = 'Delete', isDanger = true) {
  let root = document.getElementById('confirm-root');
  if (!root) { root = document.createElement('div'); root.id = 'confirm-root'; document.body.appendChild(root); }

  const bd  = document.createElement('div'); bd.className = 'confirm-backdrop';
  const box = document.createElement('div'); box.className = 'confirm-box';
  const p   = document.createElement('p');   p.textContent = msg;
  const ac  = document.createElement('div'); ac.className = 'confirm-actions';

  const cancel = document.createElement('button'); cancel.className = 'btn'; cancel.textContent = 'Cancel'; cancel.onclick = () => { root.innerHTML = ''; };
  const ok     = document.createElement('button'); ok.className = 'btn ' + (isDanger ? 'btn-danger' : 'btn-primary'); ok.textContent = label; ok.onclick = () => { root.innerHTML = ''; onOk(); };

  ac.appendChild(cancel); ac.appendChild(ok);
  box.appendChild(p); box.appendChild(ac);
  bd.appendChild(box); root.innerHTML = ''; root.appendChild(bd);
  setTimeout(() => ok.focus(), 50);
}

/* =========================================================
   BOARD RENAME
========================================================= */
function renameBoardPrompt() {
  const name = prompt('Board name:', state.boardName);
  if (name?.trim()) { state.boardName = name.trim(); saveState(); render(); }
}

/* =========================================================
   TOAST
========================================================= */
let toastTimer = null;
function showToast(msg) {
  const t = document.getElementById('toast'); if (!t) return;
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2300);
}

/* =========================================================
   SVG HELPERS
========================================================= */
function svgPlus(s)  { return `<svg width="${s}" height="${s}" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="6" y1="1" x2="6" y2="11"/><line x1="1" y1="6" x2="11" y2="6"/></svg>`; }
function svgX(s)     { return `<svg width="${s}" height="${s}" viewBox="0 0 11 11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><line x1="1" y1="1" x2="10" y2="10"/><line x1="10" y1="1" x2="1" y2="10"/></svg>`; }
function svgEdit()   { return `<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 1.5l2 2L3 11H1V9L8.5 1.5z"/></svg>`; }
function svgEmpty()  { return `<svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="2" y="2" width="18" height="18" rx="4"/><path d="M8 11h6M11 8v6"/></svg>`; }
function svgGrip()   { return `<svg width="12" height="14" viewBox="0 0 12 14" fill="currentColor"><rect x="1" y="1" width="4" height="4" rx="1"/><rect x="7" y="1" width="4" height="4" rx="1"/><rect x="1" y="6" width="4" height="4" rx="1"/><rect x="7" y="6" width="4" height="4" rx="1"/><rect x="1" y="11" width="4" height="4" rx="1"/><rect x="7" y="11" width="4" height="4" rx="1"/></svg>`; }

/* =========================================================
   KEYBOARD SHORTCUTS
========================================================= */
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    clearTimeout(touchTimer);
    if (modalCardId) closeModal();
    const cr = document.getElementById('confirm-root'); if (cr) cr.innerHTML = '';
  }
});

/* =========================================================
   BOOT
========================================================= */
boot();
