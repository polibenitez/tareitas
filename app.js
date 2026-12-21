'use strict';

// ============================================================
// Tareitas — tareas en casa con puntos
// Poli y Julita. PINs por defecto: Poli 1234 · Julita 5678
// Los datos se guardan en localStorage y, si hay servidor
// compartido (/api/data con Upstash), se sincronizan.
// ============================================================

const STORAGE_KEY = 'tareitas:state:v1';
const SESSION_KEY = 'tareitas:session';
const SYNC_KEY = 'tareitas:lastSync';

const USERS = [
  { id: 'poli',   name: 'Poli',   emoji: '🦸', color: '#2563eb' },
  { id: 'julita', name: 'Julita', emoji: '🌸', color: '#ec4899' },
];

const DEFAULT_PINS = { poli: '1234', julita: '5678' };
const CATEGORIES = ['Cocina', 'Limpieza', 'Ropa', 'Hogar', 'Mascotas', 'Otra'];

function seedTasks() {
  const list = [
    ['Sacar la basura', 'Hogar', 3],
    ['Dar de comer al gato / perro', 'Mascotas', 2],
    ['Hacer la cama', 'Hogar', 3],
    ['Lavar los platos', 'Cocina', 5],
    ['Regar las plantas', 'Hogar', 5],
    ['Doblar la ropa', 'Ropa', 4],
    ['Sacar al perro', 'Mascotas', 4],
    ['Recoger el salón', 'Limpieza', 6],
    ['Tender la ropa', 'Ropa', 6],
    ['Cocinar la cena', 'Cocina', 7],
    ['Limpiar la encimera', 'Cocina', 7],
    ['Cambiar las sábanas', 'Hogar', 8],
    ['Limpiar la cocina tras cocinar', 'Cocina', 8],
    ['Lavar la ropa', 'Ropa', 9],
    ['Organizar la despensa', 'Cocina', 10],
    ['Pasar la aspiradora', 'Limpieza', 10],
    ['Limpiar los cristales', 'Limpieza', 12],
    ['Fregar el suelo', 'Limpieza', 15],
    ['Limpiar el baño', 'Limpieza', 14],
    ['Limpiar el frigorífico', 'Cocina', 15],
    ['Ordenar el trastero / armario', 'Hogar', 16],
    ['Limpiar el horno', 'Cocina', 17],
    ['Planchar', 'Ropa', 18],
  ];
  return list.map(([name, category, points], i) => ({
    id: 'seed-' + i,
    name,
    category,
    points,
    description: '',
    builtIn: true,
  }));
}

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function pinHashFor(userId, pin) {
  return sha256(`tareitas:${userId}:${pin}`);
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
}

async function defaultState() {
  const users = [];
  for (const u of USERS) {
    users.push({ ...u, pinHash: await pinHashFor(u.id, DEFAULT_PINS[u.id]) });
  }
  return { version: 1, users, tasks: seedTasks(), completions: [] };
}

// ---------- Persistencia local ----------
function loadLocal() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.tasks) || !Array.isArray(parsed.completions)) return null;
    return parsed;
  } catch { return null; }
}
function saveLocal(state) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
}

// ---------- Servidor compartido (opcional, /api/data) ----------
let serverAvailable = false;
let saveTimer = null;

async function fetchRemote() {
  try {
    const res = await fetch('/api/data', { method: 'GET', headers: { 'Accept': 'application/json' } });
    if (!res.ok) return null;
    const data = await res.json();
    if (data && Array.isArray(data.tasks) && Array.isArray(data.completions)) return data;
    return null;
  } catch { return null; }
}
async function pushRemote(state) {
  try {
    const res = await fetch('/api/data', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state),
    });
    if (res.ok) { serverAvailable = true; localStorage.setItem(SYNC_KEY, String(Date.now())); }
  } catch { /* sin servidor: seguimos en local */ }
}
function queueSync(state) {
  // Guardado local ya hecho por persist(); aquí solo intentamos sincronizar
  // con el servidor compartido (si está configurado) con un pequeño debounce.
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => pushRemote(state), 400);
}

let state = null;
let currentUserId = null;
let selectedUserId = null;
let activeCategory = 'Todas';
let activePeriod = 'week'; // 'week' | 'month'
let lastCompletionId = null; // para poder deshacer el último "Añadir" (toque accidental)

async function initState() {
  const remote = await fetchRemote();
  const local = loadLocal();
  if (remote) {
    serverAvailable = true;
    state = remote;
    saveLocal(state); // espejo local para funcionar offline
  } else if (local) {
    state = local;
  } else {
    state = await defaultState();
    saveLocal(state);
    pushRemote(state); // si hay servidor, siembra el estado inicial
  }
  // Migración defensiva: si faltan PINs, recalcula los por defecto
  for (const u of state.users) {
    if (!u.pinHash) {
      u.pinHash = await pinHashFor(u.id, DEFAULT_PINS[u.id] || '1234');
    }
  }
  return state;
}

// ---------- Sesión / login ----------
function getSession() {
  try { return sessionStorage.getItem(SESSION_KEY); } catch { return null; }
}
function setSession(userId) {
  try { sessionStorage.setItem(SESSION_KEY, userId || ''); } catch {}
}
function showLogin() {
  document.getElementById('main-app').hidden = true;
  document.getElementById('login-screen').hidden = false;
  document.getElementById('pin-input').value = '';
  document.getElementById('pin-input').focus();
}
function showApp() {
  document.getElementById('login-screen').hidden = true;
  document.getElementById('main-app').hidden = false;
}
function enterApp(userId) {
  currentUserId = userId;
  setSession(userId);
  showApp();
  renderAll();
}
async function tryLogin(userId, pin) {
  const user = state.users.find(u => u.id === userId);
  if (!user) return false;
  const hash = await pinHashFor(userId, pin);
  return hash === user.pinHash;
}

async function changePin(userId, oldPin, newPin) {
  const user = state.users.find(u => u.id === userId);
  if (!user || (await pinHashFor(userId, oldPin)) !== user.pinHash) return false;
  user.pinHash = await pinHashFor(userId, newPin);
  persist();
  return true;
}

// ---------- Persistencia ----------
function persist() {
  saveLocal(state);
  queueSync(state);
}

// ---------- Helpers de fechas ----------
function startOfDay(date) {
  const d = new Date(date); d.setHours(0, 0, 0, 0); return d;
}
function periodStart(period) {
  const days = period === 'week' ? 7 : 30;
  return startOfDay(Date.now() - (days - 1) * 86400000);
}
function fmtDate(iso) {
  return new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
}
function fmtDateTime(iso) {
  return new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
function esc(str) {
  return String(str ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- Puntuaciones ----------
function totalPoints(userId) {
  return state.completions.filter(c => c.userId === userId).reduce((s, c) => s + (c.points || 0), 0);
}
function periodStats(userId, period) {
  const start = periodStart(period);
  const rows = state.completions.filter(c => c.userId === userId && new Date(c.date) >= start);
  return {
    points: rows.reduce((s, c) => s + (c.points || 0), 0),
    count: rows.length,
    rows: rows.sort((a, b) => new Date(b.date) - new Date(a.date)),
  };
}
function dailyTotals(period) {
  // Devuelve [{label, poli, julita}] — 7 días o 4 semanas (mes)
  const out = [];
  if (period === 'week') {
    for (let i = 6; i >= 0; i--) {
      const day = startOfDay(Date.now() - i * 86400000);
      const next = new Date(day.getTime() + 86400000);
      out.push({
        label: day.toLocaleDateString('es-ES', { weekday: 'short' }),
        poli: state.completions.filter(c => c.userId === 'poli' && new Date(c.date) >= day && new Date(c.date) < next).reduce((s, c) => s + c.points, 0),
        julita: state.completions.filter(c => c.userId === 'julita' && new Date(c.date) >= day && new Date(c.date) < next).reduce((s, c) => s + c.points, 0),
      });
    }
  } else {
    for (let w = 3; w >= 0; w--) {
      const start = startOfDay(Date.now() - (w * 7 + 6) * 86400000);
      const end = new Date(start.getTime() + 7 * 86400000);
      out.push({
        label: `Sem ${4 - w}`,
        poli: state.completions.filter(c => c.userId === 'poli' && new Date(c.date) >= start && new Date(c.date) < end).reduce((s, c) => s + c.points, 0),
        julita: state.completions.filter(c => c.userId === 'julita' && new Date(c.date) >= start && new Date(c.date) < end).reduce((s, c) => s + c.points, 0),
      });
    }
  }
  return out;
}

// ---------- UI: toast ----------
let toastTimer = null;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

// ---------- UI: render ----------
function currentUser() {
  return state.users.find(u => u.id === currentUserId);
}

function renderAll() {
  const u = currentUser();
  if (!u) { showLogin(); return; }
  document.getElementById('current-user-badge').textContent = `${u.emoji} ${u.name}`;
  document.getElementById('current-user-badge').className = `user-badge ${u.id}`;
  document.getElementById('hero-greeting').textContent = `Hola, ${u.name} ${u.emoji} 👋`;
  document.getElementById('hero-points').textContent = totalPoints(u.id);
  renderLastAdded();
  renderChips();
  renderTaskList();
  renderStats();
  renderCatalog();
}

function renderLastAdded() {
  const bar = document.getElementById('last-added');
  if (!bar) return;
  const completion = lastCompletionId && state.completions.find(c => c.id === lastCompletionId);
  if (!completion) { bar.hidden = true; return; }
  const task = state.tasks.find(t => t.id === completion.taskId);
  const name = task ? task.name : '(tarea eliminada)';
  document.getElementById('last-added-text').textContent = `Última añadida: «${name}» (+${completion.points} pts)`;
  bar.hidden = false;
}

function renderChips() {
  const wrap = document.getElementById('category-chips');
  const labels = ['Todas', ...CATEGORIES];
  wrap.innerHTML = labels.map(l =>
    `<button type="button" class="chip${l === activeCategory ? ' active' : ''}" data-cat="${esc(l)}">${esc(l)}</button>`
  ).join('');
  wrap.querySelectorAll('.chip').forEach(btn => btn.addEventListener('click', () => {
    activeCategory = btn.dataset.cat;
    renderChips(); renderTaskList();
  }));
}

function taskCard(task, { showActions = false } = {}) {
  const actions = showActions
    ? `<div class="task-actions">
         <button class="edit-btn" data-edit="${task.id}">✏️ Editar</button>
         <button class="delete-btn" data-delete="${task.id}">🗑 Eliminar</button>
       </div>`
    : `<button class="add-btn" data-add="${task.id}">Añadir +${task.points}</button>`;
  return `<article class="task-card" data-task="${task.id}">
    <div class="task-info">
      <p class="task-name">${esc(task.name)}</p>
      ${task.description ? `<p class="task-desc">${esc(task.description)}</p>` : ''}
      <div class="task-meta">
        <span class="tag">${esc(task.category)}</span>
        <span class="tag points">⭐ ${task.points} pts</span>
        ${task.builtIn ? '<span class="tag">⭐ Predeterminada</span>' : ''}
      </div>
    </div>
    ${actions}
  </article>`;
}

function renderTaskList() {
  const q = document.getElementById('search-input').value.trim().toLowerCase();
  const filtered = state.tasks
    .filter(t => activeCategory === 'Todas' || t.category === activeCategory)
    .filter(t => !q || t.name.toLowerCase().includes(q) || (t.description || '').toLowerCase().includes(q))
    .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name, 'es'));
  document.getElementById('task-list').innerHTML = filtered.map(t => taskCard(t)).join('');
  document.getElementById('empty-state').hidden = filtered.length > 0;
  document.querySelectorAll('[data-add]').forEach(btn => btn.addEventListener('click', () => addCompletion(btn.dataset.add)));
}

function renderStats() {
  const poli = periodStats('poli', activePeriod);
  const julita = periodStats('julita', activePeriod);

  document.getElementById('period-week').classList.toggle('active', activePeriod === 'week');
  document.getElementById('period-month').classList.toggle('active', activePeriod === 'month');

  const winner = poli.points > julita.points ? 'poli'
    : julita.points > poli.points ? 'julita' : null;
  const winnerName = winner ? state.users.find(u => u.id === winner).name : 'Empate';
  document.getElementById('leaderboard').innerHTML = `
    <div class="crown">${winner ? '👑' : '🤝'}</div>
    <p><strong>${winner ? `¡${winnerName} va ganando!` : '¡Estáis empatados!'}</strong></p>
    <p class="muted">${winner ? `Lleva ${winner === 'poli' ? poli.points : julita.points} puntos en ${activePeriod === 'week' ? 'la semana' : 'el mes'}.` : 'Seguid así, ¡a por los puntos!'}</p>
  `;

  document.getElementById('user-stats').innerHTML = [poli, julita].map((s, i) => {
    const u = state.users[i];
    return `<div class="user-stat">
      <div class="who">${u.emoji} ${u.name}</div>
      <div class="big">${s.points} pts</div>
      <div class="sub">${s.count} tareas · ${activePeriod === 'week' ? 'últimos 7 días' : 'últimos 30 días'}</div>
    </div>`;
  }).join('');

  const data = dailyTotals(activePeriod);
  const max = Math.max(...data.map(d => Math.max(d.poli, d.julita)), 1);
  document.getElementById('chart').innerHTML = data.map(d => `
    <div class="bar-wrap">
      <div class="bars">
        <div class="bar" style="height:${Math.max(4, (d.poli / max) * 100)}%; background:#2563eb" title="Poli: ${d.poli} pts"></div>
        <div class="bar" style="height:${Math.max(4, (d.julita / max) * 100)}%; background:#ec4899" title="Julita: ${d.julita} pts"></div>
      </div>
      <span class="bar-label">${esc(d.label)}</span>
    </div>
  `).join('');

  const allRows = [...poli.rows, ...julita.rows].sort((a, b) => new Date(b.date) - new Date(a.date));
  document.getElementById('detail-list').innerHTML = allRows.map(r => {
    const u = state.users.find(x => x.id === r.userId);
    const task = state.tasks.find(t => t.id === r.taskId);
    const name = task ? task.name : '(tarea eliminada)';
    return `<div class="detail-item">
      <span class="who-dot" style="background:${u.color}"></span>
      <span><strong>${esc(u.name)}</strong> · ${esc(name)}</span>
      <span>${fmtDateTime(r.date)}</span>
      <span class="points">+${r.points}</span>
      <button type="button" class="detail-delete-btn" data-delete-completion="${r.id}" aria-label="Borrar esta tarea registrada" title="Borrar">🗑</button>
    </div>`;
  }).join('');
  document.querySelectorAll('[data-delete-completion]').forEach(btn => btn.addEventListener('click', () => deleteCompletion(btn.dataset.deleteCompletion)));
  document.getElementById('stats-empty').hidden = allRows.length > 0;
}

function renderCatalog() {
  const sorted = [...state.tasks].sort((a, b) => b.points - a.points || a.name.localeCompare(b.name, 'es'));
  document.getElementById('catalog-list').innerHTML = sorted.map(t => taskCard(t, { showActions: true })).join('');
  document.querySelectorAll('[data-edit]').forEach(btn => btn.addEventListener('click', () => editTask(btn.dataset.edit)));
  document.querySelectorAll('[data-delete]').forEach(btn => btn.addEventListener('click', () => deleteTask(btn.dataset.delete)));
}

// ---------- Acciones ----------
function addCompletion(taskId) {
  const task = state.tasks.find(t => t.id === taskId);
  if (!task || !currentUserId) return;
  const completion = {
    id: uid(),
    taskId: task.id,
    userId: currentUserId,
    date: new Date().toISOString(),
    points: task.points,
  };
  state.completions.push(completion);
  lastCompletionId = completion.id;
  persist();
  renderAll();
  toast(`✅ ${currentUserId === 'poli' ? 'Poli' : 'Julita'} hizo «${task.name}» (+${task.points} pts)`);
}

function undoLastCompletion() {
  if (!lastCompletionId) return;
  state.completions = state.completions.filter(c => c.id !== lastCompletionId);
  lastCompletionId = null;
  persist();
  renderAll();
  toast('↩ Última tarea deshecha');
}

function deleteCompletion(id) {
  if (!confirm('¿Borrar esta tarea registrada? Se quitarán sus puntos de las estadísticas.')) return;
  state.completions = state.completions.filter(c => c.id !== id);
  if (lastCompletionId === id) lastCompletionId = null;
  persist();
  renderAll();
  toast('🗑 Tarea registrada borrada');
}

function deleteTask(id) {
  if (!confirm('¿Eliminar esta tarea del catálogo? Las ya registradas se conservan en estadísticas.')) return;
  state.tasks = state.tasks.filter(t => t.id !== id);
  persist(); renderAll();
  toast('🗑 Tarea eliminada');
}

let editingTaskId = null;

function resetTaskForm() {
  document.getElementById('task-form').reset();
  document.getElementById('new-points').value = 10;
  document.getElementById('points-preview').textContent = '10';
  document.getElementById('task-submit-btn').textContent = 'Guardar tarea';
  document.getElementById('task-cancel-edit').hidden = true;
  editingTaskId = null;
}

function editTask(id) {
  const task = state.tasks.find(t => t.id === id);
  if (!task) return;
  editingTaskId = id;
  document.getElementById('new-name').value = task.name;
  document.getElementById('new-category').value = task.category;
  document.getElementById('new-points').value = task.points;
  document.getElementById('points-preview').textContent = task.points;
  document.getElementById('new-desc').value = task.description || '';
  document.getElementById('task-submit-btn').textContent = 'Guardar cambios';
  document.getElementById('task-cancel-edit').hidden = false;
  switchTab('catalog');
  document.getElementById('new-name').focus();
}

function addTaskFromForm(ev) {
  ev.preventDefault();
  const name = document.getElementById('new-name').value.trim();
  const category = document.getElementById('new-category').value;
  const points = Math.max(1, Math.min(30, parseInt(document.getElementById('new-points').value, 10) || 10));
  const description = document.getElementById('new-desc').value.trim();
  if (!name) { toast('Falta el nombre de la tarea'); return; }
  if (editingTaskId) {
    const task = state.tasks.find(t => t.id === editingTaskId);
    if (task) {
      task.name = name;
      task.category = category;
      task.points = points;
      task.description = description;
      task.builtIn = false;
      toast('✏️ Tarea actualizada');
    }
  } else {
    state.tasks.push({ id: uid(), name, category, points, description, builtIn: false });
    toast(`➕ Tarea «${name}» guardada (${points} pts)`);
  }
  persist(); renderAll();
  resetTaskForm();
}

// ---------- Tabs ----------
function switchTab(name) {
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab-panel').forEach(p => p.hidden = p.id !== `tab-${name}`);
}

// ---------- Inicio ----------
document.addEventListener('DOMContentLoaded', async () => {
  await initState();

  // Login
  const userCards = document.querySelectorAll('.user-card');
  userCards.forEach(card => card.addEventListener('click', () => {
    selectedUserId = card.dataset.user;
    userCards.forEach(c => c.setAttribute('aria-pressed', String(c === card)));
    document.querySelector('#pin-form .primary-btn').disabled = !selectedUserId;
    document.getElementById('pin-input').focus();
  }));
  document.getElementById('pin-form').addEventListener('submit', async ev => {
    ev.preventDefault();
    const pin = document.getElementById('pin-input').value.trim();
    if (!selectedUserId || !/^\d{4}$/.test(pin)) return;
    if (await tryLogin(selectedUserId, pin)) {
      enterApp(selectedUserId);
    } else {
      const err = document.getElementById('pin-error');
      err.hidden = false;
      const card = document.getElementById('pin-input');
      card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake');
      card.value = '';
      card.focus();
    }
  });

  // Sesión existente
  const session = getSession();
  if (session && state.users.some(u => u.id === session)) {
    enterApp(session);
  } else {
    showLogin();
  }

  // Búsqueda
  document.getElementById('search-input').addEventListener('input', renderTaskList);

  // Tabs
  document.querySelectorAll('.nav-btn').forEach(btn => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));

  // Periodos
  document.getElementById('period-week').addEventListener('click', () => { activePeriod = 'week'; renderStats(); });
  document.getElementById('period-month').addEventListener('click', () => { activePeriod = 'month'; renderStats(); });

  // Catálogo
  document.getElementById('task-form').addEventListener('submit', addTaskFromForm);
  document.getElementById('task-cancel-edit').addEventListener('click', resetTaskForm);
  document.getElementById('new-points').addEventListener('input', ev => {
    document.getElementById('points-preview').textContent = ev.target.value;
  });

  // Deshacer última tarea añadida
  document.getElementById('undo-btn').addEventListener('click', undoLastCompletion);

  // Sesión
  document.getElementById('logout-btn').addEventListener('click', () => { setSession(null); currentUserId = null; lastCompletionId = null; showLogin(); });

  // Cambiar PIN
  const modal = document.getElementById('settings-modal');
  document.getElementById('settings-btn').addEventListener('click', () => { modal.hidden = false; });
  document.getElementById('settings-cancel').addEventListener('click', () => { modal.hidden = true; });
  modal.addEventListener('click', e => { if (e.target === modal) modal.hidden = true; });
  document.getElementById('pin-change-form').addEventListener('submit', async ev => {
    ev.preventDefault();
    const oldPin = document.getElementById('old-pin').value.trim();
    const newPin = document.getElementById('new-pin').value.trim();
    const err = document.getElementById('pin-change-error');
    if (!/^\d{4}$/.test(newPin)) { err.textContent = 'El nuevo PIN debe tener 4 dígitos.'; err.hidden = false; return; }
    if (await changePin(currentUserId, oldPin, newPin)) {
      modal.hidden = true;
      toast('🔐 PIN actualizado');
      ev.target.reset();
    } else {
      err.textContent = 'PIN actual incorrecto.'; err.hidden = false;
    }
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
});
