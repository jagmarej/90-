const STORAGE_KEY_ROSTERS = 'delegado_rosters_v1';
const STORAGE_KEY_MATCH = 'delegado_match_v1';

let rosters = {
  local: {
    name: 'Local',
    players: [],
    staff: []
  },
  visitante: {
    name: 'Visitante',
    players: [],
    staff: []
  }
};

let matchState = {
  startDateISO: null,
  startDateFormatted: '',
  endDateFormatted: '',
  isFinished: false,
  period: 1,
  isRunning: false,
  baseSeconds: 0,
  lastStartTime: null,
  score: { local: 0, visitante: 0 },
  events: []
};

let timerInterval = null;
let currentConfigTeam = null;
let tempConfigData = null;
let currentEventContext = null;
let currentSubContext = null;
let editingEventId = null;

window.addEventListener('DOMContentLoaded', () => {
  loadFromStorage();
  registerServiceWorker();
  renderMainUI();
  if (matchState.isRunning) {
    startTimerLoop();
  }
});

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

function loadFromStorage() {
  const savedRosters = localStorage.getItem(STORAGE_KEY_ROSTERS);
  if (savedRosters) {
    rosters = JSON.parse(savedRosters);
  }
  const savedMatch = localStorage.getItem(STORAGE_KEY_MATCH);
  if (savedMatch) {
    matchState = JSON.parse(savedMatch);
    matchState.events.forEach((ev, idx) => {
      if (!ev.id) ev.id = `ev_${Date.now()}_${idx}`;
    });
  }
}

function saveRosters() {
  localStorage.setItem(STORAGE_KEY_ROSTERS, JSON.stringify(rosters));
}

function saveMatch() {
  localStorage.setItem(STORAGE_KEY_MATCH, JSON.stringify(matchState));
}

// --- CONTROL DE EXPULSADOS (ROJA DIRECTA O DOBLE AMARILLA) ---
function getExpelledIds(team) {
  const yellowCounts = {};
  const expelled = new Set();

  matchState.events.forEach(ev => {
    const evTeam = ev.cardTeam || ev.team;
    if (evTeam !== team || !ev.personId) return;
    if (ev.type === 'ROJA') {
      expelled.add(ev.personId);
    } else if (ev.type === 'AMARILLA') {
      yellowCounts[ev.personId] = (yellowCounts[ev.personId] || 0) + 1;
      if (yellowCounts[ev.personId] >= 2) {
        expelled.add(ev.personId);
      }
    }
  });

  return expelled;
}

function getYellowCountForPerson(team, personId) {
  return matchState.events.filter(
    ev => (ev.cardTeam || ev.team) === team && ev.personId === personId && ev.type === 'AMARILLA'
  ).length;
}

// Marca de tarjetas que acompaña al nombre: 🟥 expulsado, 🟨 amonestado
function cardMark(team, personId) {
  if (getExpelledIds(team).has(personId)) return ' 🟥';
  return getYellowCountForPerson(team, personId) ? ' 🟨' : '';
}

function eventIcon(ev) {
  if (ev.type === 'AMARILLA') return ev.detail.startsWith('2ª') ? '🟨🟥' : '🟨';
  if (ev.type === 'PENALTI') return ev.scored ? '🎯✅' : '🎯❌';
  return { REMATE: '💥', CORNER: '🚩', FALTA: '✋', GOL: '⚽', ROJA: '🟥', CAMBIO: '🔄' }[ev.type] || '';
}

function getOnField(team) {
  const on = new Set(rosters[team].players.filter(p => p.status === 'T').map(p => p.id));
  [...matchState.events]
    .sort((a, b) => (a.period - b.period) || (a.totalSeconds - b.totalSeconds))
    .forEach(ev => {
      if (ev.type === 'CAMBIO' && ev.team === team && on.has(ev.playerOutId)) {
        on.delete(ev.playerOutId);
        on.add(ev.playerInId);
      }
    });
  return on;
}

const getSubbedIds = team => new Set(matchState.events
  .filter(e => e.type === 'CAMBIO' && e.team === team)
  .flatMap(e => [e.playerOutId, e.playerInId]));

const ROLE_NAMES = { E: 'Entrenador', D: 'Delegado', S: '2º Entr.', F: 'Fisio' };
const playerLabel = p => `#${p.dorsal || '-'} ${p.name || 'Sin nombre'}`;

function getPeople(team, withStaff) {
  const list = rosters[team].players.map(p => ({ id: p.id, label: playerLabel(p) }));
  if (withStaff) rosters[team].staff.forEach(t => list.push({ id: t.id, label: `[${ROLE_NAMES[t.role]}] ${t.name}` }));
  return list;
}

const GOAL_TYPES = ['Falta', 'Córner', 'Penalti', 'Organizado', 'Transición', 'Intercepción'];

// Pone, cambia o quita el tipo de gol, siempre antes del marcador "(1-0)"
function setGoalType(detail, goalType) {
  const tag = (detail.match(/\s*\(\d+-\d+\)$/) || [''])[0];
  const base = detail.slice(0, detail.length - tag.length)
    .replace(new RegExp(` · (${GOAL_TYPES.join('|')})$`), '');
  return base + (goalType ? ` · ${goalType}` : '') + tag;
}

function buildDetail(ev, person) {
  if (ev.type === 'GOL' && ev.assistText) return buildDetail({ ...ev, assistText: '' }, person) + ev.assistText;
  if (ev.type === 'PENALTI') return `PENALTI ${ev.scored ? 'MARCADO' : 'FALLADO'} por ${person}`;
  if (ev.type === 'GOL') {
    const own = ev.cardTeam && ev.cardTeam !== ev.team;
    return own ? `GOL EN PROPIA PUERTA de ${person} (${rosters[ev.cardTeam].name})` : `GOL de ${person}`;
  }
  return ev.type === 'ROJA' ? `ROJA DIRECTA (EXPULSIÓN) a ${person}` : `AMARILLA a ${person}`;
}

// Comprueba que todos los cambios del equipo sigan teniendo sentido en orden
function subsAreValid(events, team) {
  const on = new Set(rosters[team].players.filter(p => p.status === 'T').map(p => p.id));
  const gone = new Set();
  return events
    .filter(e => e.type === 'CAMBIO' && e.team === team && e.playerOutId && e.playerInId)
    .sort((a, b) => (a.period - b.period) || (a.totalSeconds - b.totalSeconds))
    .every(e => {
      if (!on.has(e.playerOutId) || on.has(e.playerInId) || gone.has(e.playerInId)) return false;
      on.delete(e.playerOutId);
      on.add(e.playerInId);
      gone.add(e.playerOutId);
      return true;
    });
}

function fillSelect(id, groups, currentId) {
  const sel = document.getElementById(id);
  sel.innerHTML = '';
  sel.add(new Option('— Sin cambiar —', ''));
  sel.people = [];
  groups.forEach(([title, list]) => {
    const group = document.createElement('optgroup');
    group.label = title;
    list.forEach(p => {
      group.appendChild(new Option(p.name, sel.people.length, false, p.id === currentId));
      sel.people.push(p);
    });
    sel.appendChild(group);
  });
}
const picked = id => {
  const sel = document.getElementById(id);
  return sel.value === '' ? null : sel.people[sel.value];
};

// Demarcaciones en el orden en que se listan
const POSITIONS = ['POR', 'LAD', 'LAI', 'CED', 'CEI', 'PVD', 'PVI', 'MCD', 'MCI', 'EXD', 'EXI', 'MOD', 'MOI', 'DCD', 'DCI'];

// Ordena por dorsal o demarcación; con "grouped": titulares, suplentes y desconvocados
function sortPlayers(players, sortBy, grouped = false) {
  const dorsal = p => Number(p.dorsal) || 999;
  const pos = p => (POSITIONS.indexOf(p.pos) + 1) || 99;
  const status = p => ({ T: 0, S: 1 })[p.status] ?? 2;
  return [...players].sort((a, b) =>
    (grouped ? status(a) - status(b) : 0) ||
    (sortBy === 'pos' ? pos(a) - pos(b) : 0) ||
    (dorsal(a) - dorsal(b)));
}
const rosterSorted = team => sortPlayers(rosters[team].players, rosters[team].sortBy);
const posTag = p => (POSITIONS.includes(p.pos) ? ` · ${p.pos}` : '');

function groupPeople(team, withBench, withStaff) {
  const on = getOnField(team);
  const used = getSubbedIds(team);
  const players = rosterSorted(team);
  const groups = [['Titulares', players.filter(p => on.has(p.id))]];
  if (withBench) {
    groups.push(
      ['Suplentes', players.filter(p => p.status === 'S' && !on.has(p.id) && !used.has(p.id))],
      ['Sustituidos', players.filter(p => !on.has(p.id) && used.has(p.id))]
    );
  }
  const result = groups.map(([title, list]) =>
    [title, list.map(p => ({ id: p.id, name: playerLabel(p) + posTag(p) + cardMark(team, p.id), label: playerLabel(p) }))]);
  if (withStaff) {
    result.push(['Cuerpo técnico', rosters[team].staff.map(t => (
      { id: t.id, name: (t.name || 'Sin nombre') + cardMark(team, t.id), label: `[${ROLE_NAMES[t.role]}] ${t.name}` }))]);
  }
  return result.filter(([, list]) => list.length);
}

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

// --- BOTÓN AYUDA ---
document.getElementById('btn-help').addEventListener('click', () => {
  document.getElementById('modal-help').classList.remove('hidden');
});

// --- CRONÓMETRO ---
// Fases (en minutos): inicio, tope y comienzo del añadido. 5 = penaltis
const PHASES = {
  1: { label: '1ª PARTE', start: 0, max: 60, over: 45 },
  2: { label: '2ª PARTE', start: 45, max: 105, over: 90 },
  3: { label: '1ª PARTE PRÓRROGA', start: 90, max: 115, over: 105 },
  4: { label: '2ª PARTE PRÓRROGA', start: 105, max: 130, over: 120 },
  5: { label: 'PENALTIS', start: 120, max: 120, over: 999 }
};
const PHASE_BUTTON = { 1: '1ª', 2: '2ª', 3: '1ªE', 4: '2ªE', 5: 'P' };
const getMaxSeconds = () => PHASES[matchState.period].max * 60;
const scoreText = team => {
  const pens = matchState.events.some(e => e.type === 'PENALTI') ? ` (${matchState.pens?.[team] ?? 0})` : '';
  return `${matchState.score[team]}${pens}`;
};

function getElapsedSeconds() {
  if (!matchState.isRunning || !matchState.lastStartTime) {
    return matchState.baseSeconds;
  }
  const diff = Math.floor((Date.now() - matchState.lastStartTime) / 1000);
  return Math.min(matchState.baseSeconds + diff, getMaxSeconds());
}

function formatClock(totalSeconds) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatMatchMinute(totalSeconds, period) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  const clockStr = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  if (period === 5) return 'Penaltis';
  if (period === 3 && mins >= 105) return `105+${mins - 104}' (${clockStr})`;
  if (period === 4 && mins >= 120) return `120+${mins - 119}' (${clockStr})`;
  if (period === 1 && mins >= 45) {
    return `45+${mins - 44}' (${clockStr})`;
  }
  if (period === 2 && mins >= 90) {
    return `90+${mins - 89}' (${clockStr})`;
  }
  return `${mins + 1}' (${clockStr})`;
}

function updateClockUI() {
  const totalSeconds = getElapsedSeconds();
  const clockEl = document.getElementById('clock-display');
  clockEl.textContent = formatClock(totalSeconds);

  const isOvertime = totalSeconds >= PHASES[matchState.period].over * 60;

  clockEl.classList.toggle('overtime', isOvertime);
  checkAlerts(totalSeconds);

  if (matchState.isRunning && totalSeconds >= getMaxSeconds()) {
    matchState.baseSeconds = getMaxSeconds();
    matchState.isRunning = false;
    clearInterval(timerInterval);
    saveMatch();
    renderMainUI();
  }
}

function startTimerLoop() {
  clearInterval(timerInterval);
  updateClockUI();
  timerInterval = setInterval(updateClockUI, 250);
}

document.getElementById('btn-play-pause').addEventListener('click', () => {
  if (!matchState.startDateISO) {
    const now = new Date();
    matchState.startDateISO = now.toISOString();
    matchState.startDateFormatted = now.toLocaleString('es-ES', {
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    });
  }

  unlockAudio();
  if (matchState.isRunning) {
    const atTap = getElapsedSeconds();
    if (!confirm(`¿Pausar el reloj en ${formatClock(atTap)}?`)) return;
    matchState.baseSeconds = atTap;
    matchState.isRunning = false;
    matchState.lastStartTime = null;
    clearInterval(timerInterval);
  } else {
    matchState.isFinished = false;
    matchState.isRunning = true;
    matchState.lastStartTime = Date.now();
    startTimerLoop();
  }
  saveMatch();
  renderMainUI();
});

// step: -1 fase anterior, 1 fase siguiente
function changePhase(step) {
  const period = matchState.period + step;
  if (matchState.isRunning || !PHASES[period]) return;
  const saved = matchState.savedClock || (matchState.savedClock = {});
  const seconds = saved[period] ?? PHASES[period].start * 60;
  const clock = period === 5 ? '' : ` El reloj marcará ${formatClock(seconds)}.`;
  if (!confirm(`¿Ir a ${PHASES[period].label}?${clock}`)) return;
  saved[matchState.period] = matchState.baseSeconds;
  matchState.period = period;
  matchState.baseSeconds = seconds;
  saveMatch();
  renderMainUI();
}
document.getElementById('btn-prev').addEventListener('click', () => changePhase(-1));
document.getElementById('btn-next').addEventListener('click', () => changePhase(1));

document.getElementById('btn-nuevo-partido').addEventListener('click', () => {
  if (!confirm('¿Iniciar nuevo partido? Se borrará el cronómetro, marcador y eventos actuales, manteniendo tus plantillas.')) {
    return;
  }
  clearInterval(timerInterval);
  const now = new Date();
  matchState = {
    startDateISO: now.toISOString(),
    startDateFormatted: now.toLocaleString('es-ES', {
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    }),
    endDateFormatted: '',
    isFinished: false,
    period: 1,
    isRunning: false,
    baseSeconds: 0,
    lastStartTime: null,
    score: { local: 0, visitante: 0 },
    events: []
  };
  saveMatch();
  renderMainUI();
});

// --- BOTÓN FINAL ---
document.getElementById('btn-final-partido').addEventListener('click', () => {
  if (!confirm('¿Finalizar el partido? Se detendrá el cronómetro y se descargará el archivo en el teléfono para verlo otro día.')) {
    return;
  }

  if (matchState.isRunning) {
    matchState.baseSeconds = getElapsedSeconds();
    matchState.isRunning = false;
    matchState.lastStartTime = null;
    clearInterval(timerInterval);
  }

  const now = new Date();
  matchState.isFinished = true;
  matchState.endDateFormatted = now.toLocaleString('es-ES', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit'
  });

  saveMatch();
  renderMainUI();

  downloadMatchArchive(now);
  openSummaryModal();
});

function downloadMatchArchive(dateObj = new Date()) {
  const yyyy = dateObj.getFullYear();
  const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
  const dd = String(dateObj.getDate()).padStart(2, '0');
  const hh = String(dateObj.getHours()).padStart(2, '0');
  const min = String(dateObj.getMinutes()).padStart(2, '0');

  const fileName = `90'-${yyyy}-${mm}-${dd}_${hh}-${min}.txt`;

  const payload = {
    version: 1,
    rosters,
    matchState
  };

  const fullContent =
    buildPlainSummaryText() +
    `

==================== DATOS_APP_DELEGADO ====================
` +
    JSON.stringify(payload);

  const blob = new Blob([fullContent], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
}

// --- CARGAR PARTIDO DE OTRO DÍA ---
document.getElementById('input-load-match').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (ev) => {
    try {
      const content = ev.target.result;
      let parsed = null;

      const marker = '==================== DATOS_APP_DELEGADO ====================';
      if (content.includes(marker)) {
        const jsonPart = content.split(marker)[1].trim();
        parsed = JSON.parse(jsonPart);
      } else {
        parsed = JSON.parse(content);
      }

      if (parsed && parsed.matchState) {
        if (!confirm('Se sustituirán el partido actual y tus plantillas por los del archivo. ¿Continuar?')) {
          e.target.value = '';
          return;
        }
        clearInterval(timerInterval);
        matchState = parsed.matchState;
        matchState.isRunning = false;
        matchState.lastStartTime = null;
        if (parsed.rosters) {
          rosters = parsed.rosters;
          saveRosters();
        }
        saveMatch();
        renderMainUI();
        openSummaryModal();
      } else {
        alert('El archivo seleccionado no contiene datos válidos de un partido.');
      }
    } catch {
      alert('No se pudo leer el archivo del partido.');
    }
    e.target.value = '';
  };
  reader.readAsText(file);
});

function renderMainUI() {
  document.getElementById('name-local').textContent = rosters.local.name || 'Local';
  document.getElementById('name-visitante').textContent = rosters.visitante.name || 'Visitante';
  document.getElementById('score-local').textContent = scoreText('local');
  document.getElementById('score-visitante').textContent = scoreText('visitante');

  const btnPlay = document.getElementById('btn-play-pause');
  if (matchState.isRunning) {
    btnPlay.textContent = '⏸';
    btnPlay.classList.add('paused');
  } else {
    btnPlay.textContent = '▶';
    btnPlay.classList.remove('paused');
  }

  const isPenalties = matchState.period === 5;
  document.querySelectorAll('.btn-sub').forEach(btn => {
    const team = btn.closest('.team-card').dataset.team;
    btn.textContent = isPenalties ? '🔄 Cambio' : `🔄 Cambio (${countSubWindows(matchState.events, team)}/${getMaxWindows()})`;
  });
  document.querySelectorAll('.btn-goal').forEach(btn => {
    const team = btn.closest('.team-card').dataset.team;
    // En la tanda se muestra cuántos lleva lanzados cada equipo (marcados y fallados)
    const taken = matchState.events.filter(e => e.type === 'PENALTI' && e.team === team).length;
    btn.textContent = isPenalties ? `🎯 Penalti (${taken})` : '💥 Ocasión';
  });

  document.getElementById('period-label').textContent = matchState.isFinished
    ? 'PARTIDO FINALIZADO'
    : PHASES[matchState.period].label;
  const p = matchState.period;
  const prevBtn = document.getElementById('btn-prev');
  const nextBtn = document.getElementById('btn-next');
  prevBtn.textContent = PHASE_BUTTON[Math.max(1, p - 1)];
  nextBtn.textContent = PHASE_BUTTON[Math.min(5, p + 1)];
  prevBtn.disabled = matchState.isRunning || p === 1;
  nextBtn.disabled = matchState.isRunning || p === 5;
  document.getElementById('btn-play-pause').disabled = isPenalties;
  document.getElementById('btn-final-partido').disabled = matchState.isRunning;
  document.getElementById('btn-nuevo-partido').disabled = matchState.isRunning;
  syncWakeLock();
  updateClockUI();
}

function recalculateScoreAndGoalLabels() {
  let localGoals = 0;
  let visitGoals = 0;

  matchState.events.sort((a, b) => (a.period - b.period) || (a.totalSeconds - b.totalSeconds));

  const yellows = {};
  const pens = { local: 0, visitante: 0 };
  matchState.pens = pens;
  matchState.events.forEach(ev => {
    if (ev.type === 'AMARILLA' && ev.personId) {
      const key = `${ev.cardTeam || ev.team}-${ev.personId}`;
      yellows[key] = (yellows[key] || 0) + 1;
      const prefix = yellows[key] >= 2 ? '2ª AMARILLA Y EXPULSIÓN a ' : 'AMARILLA a ';
      ev.detail = ev.detail.replace(/^(2ª AMARILLA Y EXPULSIÓN a |AMARILLA a )/, prefix);
    }
    if (ev.type === 'PENALTI' && ev.scored) pens[ev.team]++;
    if (ev.type === 'GOL') {
      if (ev.team === 'local') localGoals++;
      if (ev.team === 'visitante') visitGoals++;
      const scoreTag = `(${localGoals}-${visitGoals})`;
      if (/\(\d+-\d+\)$/.test(ev.detail)) {
        ev.detail = ev.detail.replace(/\(\d+-\d+\)$/, scoreTag);
      } else {
        ev.detail = `${ev.detail} ${scoreTag}`;
      }
    }
  });

  matchState.score.local = localGoals;
  matchState.score.visitante = visitGoals;
}

// --- CONFIGURACIÓN ---
function openConfigModal(team) {
  currentConfigTeam = team;
  tempConfigData = JSON.parse(JSON.stringify(rosters[team]));
  document.getElementById('config-modal-title').textContent =
    `Configurar ${team === 'local' ? 'Local' : 'Visitante'}`;
  document.getElementById('input-team-name').value = tempConfigData.name;
  renderConfigLists();
  document.getElementById('modal-config').classList.remove('hidden');
}

function renderConfigLists() {
  const playersContainer = document.getElementById('players-list');
  playersContainer.innerHTML = '';

  let titulares = 0;
  let suplentes = 0;

  tempConfigData.players.forEach((p, idx) => {
    if (p.status === 'T') titulares++;
    if (p.status === 'S') suplentes++;

    const row = document.createElement('div');
    row.className = 'row-item';
    row.innerHTML = `
      <input type="number" min="1" step="1" class="input-dorsal" placeholder="#" value="${p.dorsal}"
        oninput="sanitizeDorsal(this)"
        onchange="updatePlayerField(${idx}, 'dorsal', this.value, this)" />
      <input type="text" class="input-name" placeholder="Nombre jugador" value="${esc(p.name)}"
        onchange="updatePlayerField(${idx}, 'name', this.value)" />
      <select class="input-pos" aria-label="Demarcación" onchange="updatePlayerField(${idx}, 'pos', this.value)">
        <option value="">—</option>
        ${POSITIONS.map(x => `<option ${p.pos === x ? 'selected' : ''}>${x}</option>`).join('')}
      </select>
      <button type="button" class="role-btn ${p.status === 'T' ? 'active-t' : ''}"
        onclick="togglePlayerStatus(${idx}, 'T')">T</button>
      <button type="button" class="role-btn ${p.status === 'S' ? 'active-s' : ''}"
        onclick="togglePlayerStatus(${idx}, 'S')">S</button>
      <button type="button" class="btn-del-row" onclick="removePlayer(${idx})">✕</button>
    `;
    playersContainer.appendChild(row);
  });

  const sortBy = tempConfigData.sortBy || 'dorsal';
  document.getElementById('btn-sort-dorsal').classList.toggle('active', sortBy === 'dorsal');
  document.getElementById('btn-sort-pos').classList.toggle('active', sortBy === 'pos');
  document.getElementById('btn-sort-group').classList.toggle('active', !!tempConfigData.grouped);

  const titEl = document.getElementById('counter-titulares');
  const supEl = document.getElementById('counter-suplentes');

  titEl.textContent = `Titulares: ${titulares}/11`;
  titEl.className = 'counter-pill ' + (titulares === 11 ? 'ok' : titulares > 11 ? 'error' : 'warn');

  supEl.textContent = `Suplentes: ${suplentes}/7`;
  supEl.className = 'counter-pill ' + (suplentes === 7 ? 'ok' : suplentes > 7 ? 'error' : 'warn');

  const staffContainer = document.getElementById('staff-list');
  staffContainer.innerHTML = '';
  const roles = ['E', 'D', 'S', 'F'];

  tempConfigData.staff.forEach((s, idx) => {
    const row = document.createElement('div');
    row.className = 'row-item';
    const roleButtons = roles.map(r => `
      <button type="button" class="role-btn ${s.role === r ? 'active-staff' : ''}"
        onclick="setStaffRole(${idx}, '${r}')">${r}</button>
    `).join('');

    row.innerHTML = `
      <input type="text" class="input-name" placeholder="Nombre técnico" value="${esc(s.name)}"
        onchange="updateStaffName(${idx}, this.value)" />
      ${roleButtons}
      <button type="button" class="btn-del-row" onclick="removeStaff(${idx})">✕</button>
    `;
    staffContainer.appendChild(row);
  });
}

function applySort() {
  tempConfigData.players = sortPlayers(tempConfigData.players, tempConfigData.sortBy, tempConfigData.grouped);
  renderConfigLists();
}
document.getElementById('btn-sort-dorsal').addEventListener('click', () => { tempConfigData.sortBy = 'dorsal'; applySort(); });
document.getElementById('btn-sort-pos').addEventListener('click', () => { tempConfigData.sortBy = 'pos'; applySort(); });
document.getElementById('btn-sort-group').addEventListener('click', () => { tempConfigData.grouped = !tempConfigData.grouped; applySort(); });

window.sanitizeDorsal = (inputEl) => {
  inputEl.value = inputEl.value.replace(/[^0-9]/g, '');
  if (inputEl.value !== '' && parseInt(inputEl.value, 10) < 1) {
    inputEl.value = '';
  }
};

window.updatePlayerField = (idx, field, val, inputEl = null) => {
  if (field === 'dorsal') {
    const clean = String(val).replace(/[^0-9]/g, '');
    const validNum = clean && parseInt(clean, 10) >= 1 ? String(parseInt(clean, 10)) : '';

    if (validNum !== '') {
      const isDuplicate = tempConfigData.players.some(
        (p, i) => i !== idx && String(p.dorsal) === validNum
      );
      if (isDuplicate) {
        alert(`El dorsal #${validNum} ya está asignado a otro jugador de este equipo.`);
        tempConfigData.players[idx].dorsal = '';
        if (inputEl) inputEl.value = '';
        return;
      }
    }

    tempConfigData.players[idx].dorsal = validNum;
    if (inputEl) inputEl.value = validNum;
  } else {
    tempConfigData.players[idx][field] = val;
  }
};

window.togglePlayerStatus = (idx, status) => {
  const current = tempConfigData.players[idx].status;
  tempConfigData.players[idx].status = current === status ? 'D' : status;
  renderConfigLists();
};

window.removePlayer = (idx) => {
  tempConfigData.players.splice(idx, 1);
  renderConfigLists();
};

document.getElementById('btn-add-player').addEventListener('click', () => {
  tempConfigData.players.push({
    id: Date.now() + Math.random(),
    dorsal: '',
    name: '',
    status: 'D'
  });
  renderConfigLists();
});

window.updateStaffName = (idx, val) => {
  tempConfigData.staff[idx].name = val;
};

window.setStaffRole = (idx, role) => {
  tempConfigData.staff[idx].role = role;
  renderConfigLists();
};

window.removeStaff = (idx) => {
  tempConfigData.staff.splice(idx, 1);
  renderConfigLists();
};

document.getElementById('btn-add-staff').addEventListener('click', () => {
  tempConfigData.staff.push({
    id: Date.now() + Math.random(),
    name: '',
    role: 'E'
  });
  renderConfigLists();
});

document.getElementById('btn-save-config').addEventListener('click', () => {
  const seenDorsals = new Set();
  for (const p of tempConfigData.players) {
    if (p.dorsal !== '' && p.dorsal != null) {
      const dStr = String(p.dorsal).trim();
      if (seenDorsals.has(dStr)) {
        alert(`Hay dorsales duplicados (#${dStr}). Corrige el número antes de guardar.`);
        return;
      }
      seenDorsals.add(dStr);
    }
  }

  tempConfigData.name = document.getElementById('input-team-name').value.trim() ||
    (currentConfigTeam === 'local' ? 'Local' : 'Visitante');
  tempConfigData.players = sortPlayers(tempConfigData.players, tempConfigData.sortBy, tempConfigData.grouped);
  rosters[currentConfigTeam] = tempConfigData;
  saveRosters();
  renderMainUI();
  closeModal('modal-config');
});

document.getElementById('btn-export-roster').addEventListener('click', () => {
  tempConfigData.name = document.getElementById('input-team-name').value.trim() || 'Equipo';
  const blob = new Blob([JSON.stringify(tempConfigData, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Plantilla-${tempConfigData.name.replace(/\s+/g, '_')}.json`;
  a.click();
});

document.getElementById('input-import-roster').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    try {
      const imported = JSON.parse(ev.target.result);
      if (imported.players && imported.staff) {
        tempConfigData = imported;
        document.getElementById('input-team-name').value = tempConfigData.name || '';
        renderConfigLists();
      }
    } catch {
      alert('Archivo de plantilla no válido');
    }
  };
  reader.readAsText(file);
});

// --- EVENTOS (GOL / AMARILLA / ROJA / PENALTI) ---
const RESULTS = { parada: 'Parada', fuera: 'Fuera', sin: 'Sin remate' };

function openEventModal(team, type) {
  // El botón Ocasión abre la ocasión; dentro se marca si fue gol
  if (type === 'GOL') type = matchState.period === 5 ? 'PENALTI' : 'REMATE';
  let capturedSeconds = getElapsedSeconds();
  if (matchState.period === 5) {
    capturedSeconds += matchState.events.filter(e => e.period === 5).length;
  }
  const minuteLabel = formatMatchMinute(capturedSeconds, matchState.period);

  currentEventContext = {
    team,
    type,
    capturedSeconds,
    minuteLabel,
    selectedPerson: null,
    selectedPersonId: null,
    isOwnGoal: false,
    isMissed: false,
    isPenalty: false,
    doubleYellow: false,
    noShot: false,
    goalType: ''
  };

  document.getElementById('event-modal-title').textContent =
    `${type === 'REMATE' ? 'OCASIÓN' : type} - ${rosters[team].name}`;
  document.getElementById('event-minute-display').textContent = minuteLabel;

  const listEl = document.getElementById('event-players-list');
  listEl.innerHTML = '';

  const existingOwnGoalBtn = document.getElementById('btn-own-goal-toggle');
  if (existingOwnGoalBtn) existingOwnGoalBtn.remove();

  const expelledIds = getExpelledIds(team);
  const isCard = type === 'AMARILLA' || type === 'ROJA';

  groupPeople(team, isCard, isCard).forEach(([title, people]) => {
    const free = people.filter(p => !expelledIds.has(p.id));
    if (!free.length) return;
    const heading = document.createElement('div');
    heading.className = 'group-title';
    heading.textContent = title;
    if (isCard) listEl.appendChild(heading);
    free.forEach(p => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'player-chip';
      btn.textContent = p.name;
      btn.onclick = () => selectEventPerson(btn, p.label, p.id);
      listEl.appendChild(btn);
    });
  });

  document.getElementById('goal-type-group').hidden = type !== 'GOL' && type !== 'REMATE';
  document.getElementById('goal-type-label').textContent = `Tipo de ${type === 'REMATE' ? 'ocasión' : 'gol'} (opcional)`;
  const typeList = document.getElementById('goal-type-list');
  typeList.innerHTML = '';
  GOAL_TYPES.forEach(name => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'player-chip';
    btn.textContent = name;
    btn.onclick = () => {
      // Un segundo toque lo desmarca: el tipo es opcional
      currentEventContext.goalType = currentEventContext.goalType === name ? '' : name;
      typeList.querySelectorAll('button').forEach(b =>
        b.classList.toggle('selected', b.textContent === currentEventContext.goalType));
      updateExtraLabel();
    };
    typeList.appendChild(btn);
  });

  if (type === 'REMATE') {
    const row = document.createElement('div');
    row.id = 'btn-own-goal-toggle';
    row.className = 'goal-row';
    row.innerHTML = '<button type="button" class="btn-own-goal-toggle">⚽ Gol</button><button type="button" class="btn-own-goal-toggle" disabled>Propia puerta</button>';
    const [goalBtn, ownBtn] = row.children;
    const results = document.createElement('div');
    results.className = 'result-row';
    const resultBtns = Object.entries(RESULTS).map(([key, label]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-own-goal-toggle';
      btn.textContent = label;
      btn.onclick = () => {
        const c = currentEventContext;
        c.result = c.result === key ? '' : key;
        c.noShot = c.result === 'sin';
        c.isGoal = c.isOwnGoal = false;
        paint();
      };
      results.appendChild(btn);
      return [key, btn];
    });
    const paint = () => {
      goalBtn.classList.toggle('active-goal', !!currentEventContext.isGoal);
      ownBtn.disabled = !currentEventContext.isGoal;
      ownBtn.classList.toggle('active-own-goal', currentEventContext.isOwnGoal);
      resultBtns.forEach(([key, btn]) => btn.classList.toggle('active-result', currentEventContext.result === key));
      updateSaveEventButtonState();
    };
    goalBtn.onclick = () => {
      const c = currentEventContext;
      c.isGoal = !c.isGoal;
      c.isOwnGoal = false;
      c.result = '';
      c.noShot = false;
      paint();
    };
    ownBtn.onclick = () => { currentEventContext.isOwnGoal = !currentEventContext.isOwnGoal; paint(); };
    const wrap = document.createElement('div');
    wrap.id = row.id;
    row.removeAttribute('id');
    wrap.append(row, results);
    listEl.parentElement.insertBefore(wrap, listEl.previousElementSibling);
  }

  if (type === 'GOL') {
    const ownGoalBtn = document.createElement('button');
    ownGoalBtn.type = 'button';
    ownGoalBtn.id = 'btn-own-goal-toggle';
    ownGoalBtn.className = 'btn-own-goal-toggle';
    ownGoalBtn.textContent = 'Propia puerta';
    ownGoalBtn.onclick = () => {
      currentEventContext.isOwnGoal = !currentEventContext.isOwnGoal;
      ownGoalBtn.classList.toggle('active-own-goal', currentEventContext.isOwnGoal);
      updateSaveEventButtonState();
    };
    listEl.parentElement.appendChild(ownGoalBtn);
  }

  if (type === 'PENALTI') {
    const missBtn = document.createElement('button');
    missBtn.type = 'button';
    missBtn.id = 'btn-own-goal-toggle';
    missBtn.className = 'btn-own-goal-toggle';
    missBtn.textContent = 'Fallado';
    missBtn.onclick = () => {
      currentEventContext.isMissed = !currentEventContext.isMissed;
      missBtn.classList.toggle('active-own-goal', currentEventContext.isMissed);
    };
    listEl.parentElement.appendChild(missBtn);
  }

  if (type === 'FALTA') {
    const penBtn = document.createElement('button');
    penBtn.type = 'button';
    penBtn.id = 'btn-own-goal-toggle';
    penBtn.className = 'btn-own-goal-toggle';
    penBtn.textContent = 'Es penalti';
    penBtn.onclick = () => {
      currentEventContext.isPenalty = !currentEventContext.isPenalty;
      penBtn.classList.toggle('active-own-goal', currentEventContext.isPenalty);
    };
    listEl.parentElement.appendChild(penBtn);
  }

  if (type === 'AMARILLA' && !groupPeople(team, true, false).length) {
    const dblBtn = document.createElement('button');
    dblBtn.type = 'button';
    dblBtn.id = 'btn-own-goal-toggle';
    dblBtn.className = 'btn-own-goal-toggle';
    dblBtn.textContent = 'Doble amarilla';
    dblBtn.onclick = () => {
      currentEventContext.doubleYellow = !currentEventContext.doubleYellow;
      dblBtn.classList.toggle('active-own-goal', currentEventContext.doubleYellow);
    };
    listEl.parentElement.appendChild(dblBtn);
  }

  setupExtraFields(team, type);
  updateSaveEventButtonState();
  document.getElementById('modal-event').classList.remove('hidden');
}

function selectEventPerson(btnEl, label, personId) {
  const isNoShot = btnEl.classList.contains('no-shot');
  // Un segundo toque quita "Sin remate"
  if (isNoShot && currentEventContext.noShot) {
    btnEl.classList.remove('selected');
    currentEventContext.noShot = false;
    updateSaveEventButtonState();
    return;
  }
  document.querySelectorAll('#event-players-list .player-chip').forEach(b => b.classList.remove('selected'));
  btnEl.classList.add('selected');
  currentEventContext.selectedPerson = label;
  currentEventContext.selectedPersonId = personId;
  updateSaveEventButtonState();
}

function updateSaveEventButtonState() {
  const { selectedPerson, isOwnGoal, noShot, type } = currentEventContext;
  const goalWithoutPlayers = ['GOL', 'PENALTI', 'REMATE', 'FALTA'].includes(type) && !document.querySelector('#event-players-list .player-chip:not(.no-shot)');
  const cardWithoutPlayers = (type === 'AMARILLA' || type === 'ROJA') && !groupPeople(currentEventContext.team, true, false).length;
  document.getElementById('btn-save-event').disabled = !(selectedPerson || isOwnGoal || noShot || goalWithoutPlayers || cardWithoutPlayers);
}

document.getElementById('btn-save-event').addEventListener('click', () => {
  if (currentEventContext.isGoal) currentEventContext.type = 'GOL';
  const { team, type, capturedSeconds, minuteLabel, selectedPerson, selectedPersonId, isOwnGoal } = currentEventContext;
  const opponentTeam = team === 'local' ? 'visitante' : 'local';

  let eventTeam = team;
  if (type === 'GOL' && isOwnGoal) {
    eventTeam = opponentTeam;
  }

  const scored = !currentEventContext.isMissed;
  let detail = '';
  if (type === 'PENALTI') {
    detail = `PENALTI ${scored ? 'MARCADO' : 'FALLADO'} por ${selectedPerson || rosters[team].name}`;
  } else if (type === 'GOL') {
    if (isOwnGoal) {
      detail = selectedPerson
        ? `GOL EN PROPIA PUERTA de ${selectedPerson} (${rosters[team].name})`
        : `GOL EN PROPIA PUERTA (${rosters[team].name})`;
    } else {
      detail = selectedPerson ? `GOL de ${selectedPerson}` : `GOL (${rosters[team].name})`;
    }
  } else if (type === 'AMARILLA') {
    const prevYellows = selectedPersonId ? getYellowCountForPerson(team, selectedPersonId) : 0;
    if (prevYellows >= 1 || currentEventContext.doubleYellow) {
      detail = selectedPerson ? `2ª AMARILLA Y EXPULSIÓN a ${selectedPerson}` : `2ª AMARILLA Y EXPULSIÓN (${rosters[team].name})`;
    } else {
      detail = selectedPerson ? `AMARILLA a ${selectedPerson}` : `AMARILLA (${rosters[team].name})`;
    }
  } else if (type === 'ROJA') {
    detail = selectedPerson ? `ROJA DIRECTA (EXPULSIÓN) a ${selectedPerson}` : `ROJA DIRECTA (${rosters[team].name})`;
  }

  const extra = getExtraData(team, type, selectedPerson, selectedPersonId, detail);
  detail = extra.detail;
  const goalType = type === 'GOL' || type === 'REMATE' ? currentEventContext.goalType : '';
  if (goalType) detail = setGoalType(detail, goalType);

  matchState.events.push({
    ...extra.fields,
    goalType,
    id: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    totalSeconds: capturedSeconds,
    minuteLabel,
    period: matchState.period,
    team: eventTeam,
    cardTeam: team,
    personId: selectedPersonId,
    type,
    scored: type === 'PENALTI' ? scored : undefined,
    detail
  });

  recalculateScoreAndGoalLabels();
  saveMatch();
  renderMainUI();
  closeModal('modal-event');
});

// --- CAMBIOS ---
function openSubModal(team) {
  if (matchState.period === 5) return alert('En la tanda de penaltis no hay cambios.');
  const capturedSeconds = getElapsedSeconds();
  const minuteLabel = formatMatchMinute(capturedSeconds, matchState.period);

  currentSubContext = {
    team,
    capturedSeconds,
    minuteLabel,
    inPlay: matchState.isRunning,
    outs: [],
    ins: []
  };

  document.getElementById('sub-modal-title').textContent = `Cambio - ${rosters[team].name}`;
  document.getElementById('sub-minute-display').textContent = minuteLabel;
  document.getElementById('sub-preview').classList.add('hidden');
  document.getElementById('btn-save-sub').disabled = true;

  const outList = document.getElementById('sub-out-list');
  const inList = document.getElementById('sub-in-list');
  outList.innerHTML = '';
  inList.innerHTML = '';

  const expelledIds = getExpelledIds(team);

  const onIds = getOnField(team);
  const used = getSubbedIds(team);
  const onField = rosterSorted(team).filter(
    p => onIds.has(p.id) && !expelledIds.has(p.id)
  );
  const bench = rosterSorted(team).filter(
    p => p.status === 'S' && !onIds.has(p.id) && !used.has(p.id) && !expelledIds.has(p.id)
  );

  onField.forEach(p => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'player-chip';
    btn.textContent = `#${p.dorsal || '-'} ${p.name}` + posTag(p) + cardMark(team, p.id);
    btn.onclick = () => toggleSubPlayer(btn, p, currentSubContext.outs);
    outList.appendChild(btn);
  });

  bench.forEach(p => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'player-chip';
    btn.textContent = `#${p.dorsal || '-'} ${p.name}` + posTag(p) + cardMark(team, p.id);
    btn.onclick = () => toggleSubPlayer(btn, p, currentSubContext.ins);
    inList.appendChild(btn);
  });

  // Sin titulares o sin suplentes en la plantilla se anota el cambio sin nombres
  const has = status => rosters[team].players.some(p => p.status === status);
  const anonymous = !has('T') || !has('S');
  document.getElementById('sub-named').hidden = anonymous;
  document.getElementById('sub-count-group').hidden = !anonymous;
  const countList = document.getElementById('sub-count-list');
  countList.innerHTML = '';
  if (anonymous) {
    currentSubContext.anonymous = true;
    for (let n = 1; n <= MAX_SUBS; n++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'player-chip';
      btn.textContent = n;
      btn.onclick = () => {
        currentSubContext.count = n;
        countList.querySelectorAll('button').forEach(x => x.classList.toggle('selected', x === btn));
        document.getElementById('btn-save-sub').disabled = false;
      };
      countList.appendChild(btn);
    }
  }

  document.getElementById('modal-sub').classList.remove('hidden');
}

const MAX_SUBS = 7;

// Ventanas usadas: solo cuentan los cambios con el reloj en marcha.
// Los guardados con menos de un minuto de diferencia son la misma ventana.
function countSubWindows(events, team) {
  let windows = 0;
  let last = null;
  events
    .filter(e => e.type === 'CAMBIO' && e.team === team && e.inPlay !== false)
    .sort((a, b) => (a.period - b.period) || (a.totalSeconds - b.totalSeconds))
    .forEach(e => {
      if (!last || e.period !== last.period || e.totalSeconds - last.totalSeconds >= 60) {
        windows++;
        last = e;
      }
    });
  return windows;
}
const getMaxWindows = () => (matchState.period >= 3 ? 4 : 3);

// El orden de selección se ve en cada botón y decide las parejas
function toggleSubPlayer(btn, player, list) {
  const i = list.findIndex(s => s.player === player);
  if (i >= 0) {
    list[i].btn.textContent = list[i].text;
    list[i].btn.classList.remove('selected');
    list.splice(i, 1);
  } else {
    if (list.length >= MAX_SUBS) return alert(`Máximo ${MAX_SUBS} cambios a la vez.`);
    list.push({ player, btn, text: btn.textContent });
    btn.classList.add('selected');
  }
  list.forEach((s, n) => { s.btn.textContent = `${n + 1}º · ${s.text}`; });
  updateSubPreview();
}

function updateSubPreview() {
  const { outs, ins } = currentSubContext;
  const preview = document.getElementById('sub-preview');
  const total = Math.max(outs.length, ins.length);
  const name = s => (s ? `<strong>#${esc(s.player.dorsal)} ${esc(s.player.name)}</strong>` : '<em>falta elegir</em>');
  preview.innerHTML = Array.from({ length: total }, (_, i) =>
    `${i + 1}º 🔴 ${name(outs[i])} ➔ 🟢 ${name(ins[i])}`).join('<br>');
  preview.classList.toggle('hidden', total === 0);
  // Solo se guarda si cada jugador que sale tiene su relevo
  document.getElementById('btn-save-sub').disabled = total === 0 || outs.length !== ins.length;
}
document.getElementById('btn-save-sub').addEventListener('click', () => {
  const { team, capturedSeconds, minuteLabel, inPlay, outs, ins, anonymous, count } = currentSubContext;

  // Aviso (sin bloquear) si este cambio abre una ventana de más
  const draft = { type: 'CAMBIO', team, period: matchState.period, totalSeconds: capturedSeconds, inPlay };
  const windows = countSubWindows([...matchState.events, draft], team);
  if (windows > getMaxWindows() && windows > countSubWindows(matchState.events, team) &&
      !confirm(`Sería la ventana ${windows} de ${getMaxWindows()}. ¿Guardar de todos modos?`)) return;

  // Sin nombres: un evento por jugador cambiado, todos en la misma ventana
  for (let i = 0; anonymous && i < count; i++) {
    matchState.events.push({
      id: `ev_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
      totalSeconds: capturedSeconds,
      minuteLabel,
      period: matchState.period,
      team,
      type: 'CAMBIO',
      inPlay,
      detail: `CAMBIO (${rosters[team].name})`
    });
  }

  // Un evento por pareja, para poder editar o borrar cada cambio por separado
  outs.forEach(({ player: playerOut }, i) => {
    const playerIn = ins[i].player;
    matchState.events.push({
      id: `ev_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
      totalSeconds: capturedSeconds,
      minuteLabel,
      period: matchState.period,
      team,
      type: 'CAMBIO',
      inPlay,
      playerOutId: playerOut.id,
      playerInId: playerIn.id,
      detail: `CAMBIO: Sale #${playerOut.dorsal} ${playerOut.name} ➔ Entra #${playerIn.dorsal} ${playerIn.name}`
    });
  });

  saveMatch();
  renderMainUI();
  closeModal('modal-sub');
});

// --- RESUMEN COMÚN + EDITAR / BORRAR ---
document.getElementById('btn-resumen-global').addEventListener('click', openSummaryModal);

// Filtro del resumen: equipo ('todo' = ambos, 'local' o 'visitante') y vista Todo / Acta
let summaryFilter = 'todo';
let actaOnly = false;
// El Acta recoge goles (incluida la tanda), tarjetas y cambios
const ACTA_TYPES = ['GOL', 'PENALTI', 'AMARILLA', 'ROJA', 'CAMBIO'];
const inView = (ev, acta) => !acta || ACTA_TYPES.includes(ev.type);
// Un gol en propia puerta aparece en los dos equipos: quien lo marca y quien lo recibe
const matchesFilter = (ev, filter) => filter === 'todo' || ev.team === filter || ev.cardTeam === filter;

document.querySelectorAll('#summary-filters button').forEach(btn => {
  btn.addEventListener('click', () => {
    const f = btn.dataset.filter;
    if (f === 'todo') actaOnly = !actaOnly;
    else summaryFilter = summaryFilter === f ? 'todo' : f; // segundo toque: ambos equipos
    renderSummaryTimeline();
  });
});

function openSummaryModal() {
  summaryFilter = 'todo';
  actaOnly = false;
  renderSummaryTimeline();
  document.getElementById('modal-summary').classList.remove('hidden');
}

function renderSummaryTimeline() {
  const localName = rosters.local.name || 'Local';
  const visitName = rosters.visitante.name || 'Visitante';
  const fechaInicio = matchState.startDateFormatted || new Date().toLocaleString('es-ES');
  const estadoTexto = matchState.isFinished
    ? `Finalizado: ${matchState.endDateFormatted}`
    : 'En curso';

  document.getElementById('summary-header-info').innerHTML = `
    <strong>${esc(localName)} ${scoreText('local')} - ${scoreText('visitante')} ${esc(visitName)}</strong><br>
    <span style="color:var(--text-muted);">Inicio: ${fechaInicio} · ${estadoTexto}</span>
  `;

  const container = document.getElementById('events-timeline-list');
  container.innerHTML = '';

  document.querySelectorAll('#summary-filters button').forEach(btn => {
    const f = btn.dataset.filter;
    btn.textContent = f === 'todo' ? (actaOnly ? 'Acta' : 'Todo') : f === 'local' ? localName : visitName;
    btn.classList.toggle('active', f === 'todo' || f === summaryFilter);
  });

  renderStats();
  const sorted = matchState.events
    .filter(ev => matchesFilter(ev, summaryFilter) && inView(ev, actaOnly))
    .sort((a, b) => (a.period - b.period) || (a.totalSeconds - b.totalSeconds));

  if (sorted.length === 0) {
    container.innerHTML = '<div class="empty-timeline">Sin incidencias registradas.</div>';
    return;
  }

  sorted.forEach(ev => {
    const teamLabel = ev.team === 'local' ? localName.toUpperCase() : visitName.toUpperCase();
    const card = document.createElement('div');
    card.className = 'event-card';
    card.innerHTML = `
      <div class="event-info">
        <div class="event-meta-line">${eventIcon(ev)} ${ev.minuteLabel} · [${esc(teamLabel)}]</div>
        <div class="event-detail-line">${esc(ev.detail)}</div>
      </div>
      <div class="event-btns">
        <button type="button" class="btn-icon-sm" title="Editar" onclick="openEditEventModal('${ev.id}')">✏️</button>
        <button type="button" class="btn-icon-sm btn-icon-del" title="Borrar" onclick="deleteEvent('${ev.id}')">🗑️</button>
      </div>
    `;
    container.appendChild(card);
  });
}

window.deleteEvent = (eventId) => {
  const ev = matchState.events.find(e => e.id === eventId);
  if (!ev) return;

  if (!confirm(`¿Borrar este evento?\n${ev.minuteLabel} - ${ev.detail}`)) {
    return;
  }

  matchState.events = matchState.events.filter(e => e.id !== eventId);
  recalculateScoreAndGoalLabels();
  saveMatch();
  renderMainUI();
  renderSummaryTimeline();
};

window.openEditEventModal = (eventId) => {
  const ev = matchState.events.find(e => e.id === eventId);
  if (!ev) return;

  editingEventId = eventId;
  const noPerson = EXT_TYPES.includes(ev.type);
  ['edit-person-label', 'edit-event-person'].forEach(id => {
    document.getElementById(id).style.display = noPerson ? 'none' : '';
  });
  const periodSelect = document.getElementById('edit-event-period');
  periodSelect.value = String(ev.period);
  periodSelect.disabled = ev.type === 'PENALTI';
  periodSelect.options[4].hidden = periodSelect.options[4].disabled = ev.type !== 'PENALTI';
  document.getElementById('edit-event-min').value = Math.floor(ev.totalSeconds / 60);
  document.getElementById('edit-event-sec').value = ev.totalSeconds % 60;
  document.getElementById('edit-event-detail').value = ev.detail;

  const isSub = ev.type === 'CAMBIO';
  const team = ev.cardTeam || ev.team;
  fillSelect('edit-event-person', groupPeople(team, true, ev.type === 'AMARILLA' || ev.type === 'ROJA'), isSub ? ev.playerOutId : ev.personId);
  if (isSub) fillSelect('edit-event-in', groupPeople(team, true, false), ev.playerInId);
  document.getElementById('edit-person-label').textContent = isSub ? 'Sale' : 'Jugador / técnico';
  document.getElementById('edit-in-group').hidden = !isSub;

  const typeSelect = document.getElementById('edit-goal-type');
  document.getElementById('edit-goal-group').hidden = ev.type !== 'GOL';
  typeSelect.innerHTML = '';
  typeSelect.add(new Option('— Sin indicar —', ''));
  GOAL_TYPES.forEach(name => typeSelect.add(new Option(name, name)));
  typeSelect.value = ev.goalType || '';
  typeSelect.onchange = () => {
    const input = document.getElementById('edit-event-detail');
    input.value = setGoalType(input.value, typeSelect.value);
  };

  const refresh = () => {
    const person = picked('edit-event-person');
    const input = document.getElementById('edit-event-detail');
    if (isSub) {
      const out = person || getPeople(team).find(p => p.id === ev.playerOutId);
      const inn = picked('edit-event-in') || getPeople(team).find(p => p.id === ev.playerInId);
      if (out && inn) input.value = `CAMBIO: Sale ${out.label} ➔ Entra ${inn.label}`;
    } else if (person) {
      input.value = buildDetail(ev, person.label);
      if (ev.type === 'GOL') input.value = setGoalType(input.value, typeSelect.value);
    }
  };
  document.getElementById('edit-event-person').onchange = refresh;
  document.getElementById('edit-event-in').onchange = refresh;

  document.getElementById('modal-edit-event').classList.remove('hidden');
};

document.getElementById('btn-save-edit-event').addEventListener('click', () => {
  const ev = matchState.events.find(e => e.id === editingEventId);
  if (!ev) return;

  const newPeriod = parseInt(document.getElementById('edit-event-period').value, 10) || 1;
  const mins = Math.max(0, parseInt(document.getElementById('edit-event-min').value, 10) || 0);
  const secs = Math.min(59, Math.max(0, parseInt(document.getElementById('edit-event-sec').value, 10) || 0));
  const newDetail = document.getElementById('edit-event-detail').value.trim();

  const person = picked('edit-event-person');
  if (ev.type === 'CAMBIO') {
    const changed = {
      ...ev,
      period: newPeriod,
      totalSeconds: mins * 60 + secs,
      playerOutId: person ? person.id : ev.playerOutId,
      playerInId: picked('edit-event-in')?.id ?? ev.playerInId
    };
    const events = matchState.events.map(e => e === ev ? changed : e);
    if (subsAreValid(matchState.events, ev.team) && !subsAreValid(events, ev.team)) {
      alert('Ese cambio no cuadra: el que sale debe estar en el campo y el que entra no puede haber jugado ya. Revisa también los cambios posteriores.');
      return;
    }
    ev.playerOutId = changed.playerOutId;
    ev.playerInId = changed.playerInId;
  } else if (person) {
    ev.personId = person.id;
  }

  ev.period = newPeriod;
  ev.totalSeconds = mins * 60 + secs;
  ev.minuteLabel = formatMatchMinute(ev.totalSeconds, newPeriod);
  if (newDetail) {
    ev.detail = newDetail;
  }

  if (ev.type === 'GOL') {
    ev.goalType = document.getElementById('edit-goal-type').value;
    ev.detail = setGoalType(ev.detail, ev.goalType);
  }
  recalculateScoreAndGoalLabels();
  saveMatch();
  renderMainUI();
  renderSummaryTimeline();
  closeModal('modal-edit-event');
});

function buildPlainSummaryText(filter = 'todo', acta = false) {
  const localName = rosters.local.name || 'Local';
  const visitName = rosters.visitante.name || 'Visitante';
  const fechaInicio = matchState.startDateFormatted || new Date().toLocaleString('es-ES');

  let lines = [
    `ACTA RESUMEN DE PARTIDO`,
    `Fecha y hora inicio: ${fechaInicio}`
  ];

  if (matchState.isFinished && matchState.endDateFormatted) {
    lines.push(`Fecha y hora final: ${matchState.endDateFormatted}`);
  }

  lines.push(
    `Encuentro: ${localName} ${scoreText('local')} - ${scoreText('visitante')} ${visitName}`,
    `--------------------------------------------------`,
    filter === 'todo' ? `CRONOLOGÍA:` : `CRONOLOGÍA DE ${(filter === 'local' ? localName : visitName).toUpperCase()}:`
  );

  const sorted = matchState.events
    .filter(ev => matchesFilter(ev, filter) && inView(ev, acta))
    .sort((a, b) => (a.period - b.period) || (a.totalSeconds - b.totalSeconds));

  if (sorted.length === 0) {
    lines.push('Sin incidencias registradas.');
  } else {
    sorted.forEach(ev => {
      const teamLabel = ev.team === 'local' ? localName.toUpperCase() : visitName.toUpperCase();
      lines.push(`${ev.minuteLabel} | [${teamLabel}] ${ev.detail}`);
    });
  }

  lines.push('', `ESTADÍSTICAS (${localName} / ${visitName}):`,
    ...getStats().map(([label, a, b]) => `${label}: ${a} / ${b}`));

  statTeams(filter).forEach(team => {
    const players = getPlayerStats(team);
    if (players.length) {
      lines.push('', `JUGADORES ${rosters[team].name.toUpperCase()}:`, ...players.map(p => `${p.name}: ${p.text}`));
    }
  });

  return lines.join('\n');
}

document.getElementById('btn-copy-summary').addEventListener('click', () => {
  const text = buildPlainSummaryText(summaryFilter, actaOnly);
  navigator.clipboard.writeText(text).then(() => alert('Resumen copiado al portapapeles'));
});

document.getElementById('btn-download-summary').addEventListener('click', () => {
  downloadMatchArchive(new Date());
});

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}

// --- PANTALLA ENCENDIDA ---
let wakeLock = null;
let wakePending = false;
async function syncWakeLock() {
  if (!('wakeLock' in navigator)) return;
  try {
    if (matchState.isRunning && document.visibilityState === 'visible') {
      if ((wakeLock && !wakeLock.released) || wakePending) return;
      wakePending = true;
      wakeLock = await navigator.wakeLock.request('screen');
      wakePending = false;
      if (!matchState.isRunning) await wakeLock.release();
    } else if (wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch {
    wakePending = false;
  }
}

document.addEventListener('visibilitychange', () => {
  syncWakeLock();
  if (matchState.isRunning) updateClockUI();
});

// --- AVISOS ---
const STORAGE_KEY_ALERTS = 'delegado_alerts_v1';
let audioCtx = null;
const getAlerts = () => {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY_ALERTS)) || []; } catch { return []; }
};

function unlockAudio() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  audioCtx = audioCtx || new Ctx();
  if (audioCtx.state !== 'running') audioCtx.resume();
}
document.addEventListener('click', unlockAudio);

function ring(text) {
  if (navigator.vibrate) navigator.vibrate([500, 200, 500, 200, 500]);
  if (audioCtx) {
    [0, 0.5, 1].forEach(t => {
      const osc = audioCtx.createOscillator();
      osc.type = 'square';
      osc.frequency.value = 1000;
      osc.connect(audioCtx.destination);
      osc.start(audioCtx.currentTime + t);
      osc.stop(audioCtx.currentTime + t + 0.3);
    });
  }
  document.getElementById('alert-text').textContent = text;
  document.getElementById('modal-alert').classList.remove('hidden');
}

function checkAlerts(total) {
  if (!matchState.isRunning) return;
  const periodStart = PHASES[matchState.period].start * 60;
  const fired = matchState.fired || (matchState.fired = []);
  getAlerts().forEach(min => {
    const key = `${matchState.period}-${min}`;
    if (min * 60 > periodStart && total >= min * 60 && !fired.includes(key)) {
      fired.push(key);
      saveMatch();
      ring(`Minuto ${min}`);
    }
  });
}

function renderAlerts() {
  const list = document.getElementById('alerts-list');
  list.innerHTML = '';
  getAlerts().forEach(min => {
    const row = document.createElement('div');
    row.className = 'row-item';
    row.innerHTML = `<span class="input-name">🔔 Minuto ${Number(min)}</span><button type="button" class="btn-del-row">✕</button>`;
    row.querySelector('button').onclick = () => saveAlerts(getAlerts().filter(m => m !== min));
    list.appendChild(row);
  });
}
function saveAlerts(alerts) {
  localStorage.setItem(STORAGE_KEY_ALERTS, JSON.stringify(alerts));
  renderAlerts();
}
document.getElementById('btn-alerts').addEventListener('click', () => {
  renderAlerts();
  document.getElementById('modal-alerts').classList.remove('hidden');
});
document.getElementById('btn-add-alert').addEventListener('click', () => {
  const input = document.getElementById('input-alert-min');
  const min = parseInt(input.value, 10);
  if (!(min >= 1 && min <= 130)) return alert('Escribe un minuto entre 1 y 130.');
  if (getElapsedSeconds() >= min * 60) (matchState.fired || (matchState.fired = [])).push(`${matchState.period}-${min}`);
  saveAlerts([...new Set([...getAlerts(), min])].sort((a, b) => a - b));
  saveMatch();
  input.value = '';
});
document.getElementById('btn-test-alert').addEventListener('click', () => ring('Prueba de aviso'));

// --- BLOQUEO DE PANTALLA (mantener pulsado 1 segundo) ---
const lockBtn = document.getElementById('btn-lock');
let lockTimer = null;

function toggleLock() {
  cancelLockPress();
  const locked = document.body.classList.toggle('locked');
  document.getElementById('lock-overlay').hidden = !locked;
  if (navigator.vibrate) navigator.vibrate(200);
}

function cancelLockPress() {
  clearTimeout(lockTimer);
  lockBtn.classList.remove('pressing');
}

lockBtn.addEventListener('pointerdown', () => {
  cancelLockPress();
  lockBtn.classList.add('pressing');
  lockTimer = setTimeout(toggleLock, 1000);
});
['pointerup', 'pointerleave', 'pointercancel'].forEach(type => lockBtn.addEventListener(type, cancelLockPress));
lockBtn.addEventListener('contextmenu', e => e.preventDefault());

// --- OCASIONES Y FALTAS ---
// CORNER: eventos de partidos anotados con una versión anterior
const EXT_TYPES = ['REMATE', 'CORNER', 'FALTA'];

// Segundo protagonista (quien asiste, saca o recibe la falta)
function updateExtraLabel() {
  const { type, goalType } = currentEventContext;
  document.getElementById('extra-label').textContent = type === 'FALTA' ? 'A quién'
    : goalType === 'Córner' || goalType === 'Falta' ? 'Quién sacó'
    : goalType === 'Penalti' ? 'Quién sacó (si no es el rematador)' : 'Asistencia';
}

function setupExtraFields(team, type) {
  const show = ['GOL', 'REMATE', 'FALTA'].includes(type);
  document.getElementById('extra-group').hidden = !show;
  const select = document.getElementById('extra-person');
  select.innerHTML = '';
  select.people = [];
  if (!show) return;
  updateExtraLabel();
  const other = type === 'FALTA' ? (team === 'local' ? 'visitante' : 'local') : team;
  select.add(new Option(type === 'FALTA' ? '— Sin indicar —' : '— Nadie —', ''));
  groupPeople(other, false, false).forEach(([, list]) => list.forEach(p => {
    select.add(new Option(p.name, select.people.length));
    select.people.push(p);
  }));
}

function getExtraData(team, type, person, personId, detail) {
  const fields = {};
  if (!['GOL', 'REMATE', 'FALTA'].includes(type)) return { detail, fields };
  const select = document.getElementById('extra-person');
  const second = select.value === '' ? null : select.people[select.value];
  const who = person || rosters[team].name;
  if (second) fields.assistId = second.id;

  if (type === 'FALTA') {
    fields.penalty = currentEventContext.isPenalty;
    detail = `FALTA${fields.penalty ? ' (PENALTI)' : ''} de ${who}` + (second ? ` a ${second.label}` : '');
  } else {
    if (type === 'REMATE') {
      fields.shot = !currentEventContext.noShot;
      fields.result = currentEventContext.result || '';
      const outcome = fields.shot && fields.result ? ` · ${RESULTS[fields.result]}` : '';
      detail = fields.shot ? `OCASIÓN de ${who}${outcome}` : `OCASIÓN sin remate (${person || rosters[team].name})`;
    }
    const setPiece = SET_PIECES.includes(currentEventContext.goalType);
    if (second) {
      fields.assistText = second.id === personId ? ' · Directo' : ` · ${setPiece ? 'Saca' : 'Asist'}: ${second.label}`;
    }
    detail += fields.assistText || '';
  }
  return { detail, fields };
}

function getStats() {
  const count = test => ['local', 'visitante'].map(team =>
    matchState.events.filter(e => e.period !== 5 && test(e, team)).length);
  const own = type => (e, team) => e.type === type && e.team === team;
  // CORNER: partidos anotados con la versión anterior
  const isCorner = (e, team) => e.team === team && (e.type === 'CORNER' ||
    (e.goalType === 'Córner' && (e.type === 'REMATE' || (e.type === 'GOL' && (e.cardTeam || e.team) === team))));
  const card = type => (e, team) => e.type === type && (e.cardTeam || e.team) === team;
  return [
    ['Goles', ...count(own('GOL'))],
    ['Ocasiones', ...count((e, team) => e.team === team &&
      (e.type === 'REMATE' || (e.type === 'GOL' && (e.cardTeam || e.team) === team)))],
    // Paradas: remates del rival detenidos por este equipo
    ['Paradas', ...count((e, team) => e.type === 'REMATE' && e.team !== team && e.result === 'parada')],
    ['Tiros fuera', ...count((e, team) => own('REMATE')(e, team) && e.result === 'fuera')],
    ['Sin remate', ...count((e, team) => own('REMATE')(e, team) && !e.shot)],
    ['Córners', ...count(isCorner)],
    ['Córners rematados', ...count((e, team) => isCorner(e, team) && (e.type === 'GOL' || e.shot))],
    ['Faltas cometidas', ...count(own('FALTA'))],
    ['Penaltis cometidos', ...count((e, team) => own('FALTA')(e, team) && e.penalty)],
    ['Amarillas', ...count(card('AMARILLA'))],
    ['Rojas directas', ...count(card('ROJA'))],
    ['Cambios', ...count(own('CAMBIO'))],
    ['Ventanas de cambios', ...['local', 'visitante'].map(team => countSubWindows(matchState.events, team))]
  ];
}

function renderStats() {
  const box = document.getElementById('summary-stats');
  const row = (cells, tag) => `<tr>${cells.map(c => `<${tag}>${esc(c)}</${tag}>`).join('')}</tr>`;
  box.innerHTML = '<table>' + row(['Estadísticas', rosters.local.name, rosters.visitante.name], 'th') +
    getStats().map(r => row(r, 'td')).join('') + '</table>';

  const playersBox = document.getElementById('summary-player-stats');
  const tables = statTeams(summaryFilter).map(team => {
      const players = getPlayerStats(team);
      return players.length ? `<h4>${esc(rosters[team].name)}</h4>` + playerTable(players) : '';
  }).join('');
  // Sin datos de jugadores no se muestra el cuadro
  playersBox.hidden = !tables;
  playersBox.innerHTML = tables ? '<strong>Estadísticas individuales</strong>' + tables : '';
}

// --- ESTADÍSTICAS POR JUGADOR ---
const statTeams = filter => (filter === 'local' || filter === 'visitante' ? [filter] : ['local', 'visitante']);

// Minutos en el campo: cuenta lo jugado en cada fase (con añadido), cambios y expulsiones
function getPlayedSeconds(team) {
  const total = {};
  const since = {};
  let offset = 0;
  const leave = (id, at) => {
    if (since[id] === undefined) return;
    total[id] = (total[id] || 0) + at - since[id];
    delete since[id];
  };
  rosters[team].players.filter(p => p.status === 'T').forEach(p => { since[p.id] = 0; });
  const yellows = {};
  [1, 2, 3, 4].forEach(period => {
    const start = PHASES[period].start * 60;
    const events = matchState.events.filter(e => e.period === period)
      .sort((a, b) => a.totalSeconds - b.totalSeconds);
    let end = period === matchState.period ? getElapsedSeconds() : (matchState.savedClock?.[period] ?? start);
    events.forEach(e => { end = Math.max(end, e.totalSeconds); });
    events.forEach(e => {
      if ((e.cardTeam || e.team) !== team) return;
      const at = offset + Math.max(0, e.totalSeconds - start);
      if (e.type === 'CAMBIO' && since[e.playerOutId] !== undefined) {
        leave(e.playerOutId, at);
        since[e.playerInId] = at;
      } else if (e.type === 'ROJA') {
        leave(e.personId, at);
      } else if (e.type === 'AMARILLA' && e.personId) {
        yellows[e.personId] = (yellows[e.personId] || 0) + 1;
        if (yellows[e.personId] === 2) leave(e.personId, at);
      }
    });
    offset += Math.max(0, end - start);
  });
  Object.keys(since).forEach(id => leave(id, offset));
  return id => Math.round((total[id] || 0) / 60);
}

// Portero (demarcación POR) que estaba en el campo cuando ocurrió el evento
function keeperAt(team, ev) {
  const on = new Set(rosters[team].players.filter(p => p.status === 'T').map(p => p.id));
  const yellows = {};
  matchState.events
    .filter(e => (e.cardTeam || e.team) === team &&
      (e.period - ev.period || e.totalSeconds - ev.totalSeconds) < 0)
    .sort((a, b) => (a.period - b.period) || (a.totalSeconds - b.totalSeconds))
    .forEach(e => {
      if (e.type === 'CAMBIO' && on.has(e.playerOutId)) {
        on.delete(e.playerOutId);
        on.add(e.playerInId);
      } else if (e.type === 'ROJA') {
        on.delete(e.personId);
      } else if (e.type === 'AMARILLA' && e.personId) {
        yellows[e.personId] = (yellows[e.personId] || 0) + 1;
        if (yellows[e.personId] === 2) on.delete(e.personId);
      }
    });
  return rosters[team].players.find(p => p.pos === 'POR' && on.has(p.id));
}

function getPlayerStats(team) {
  const minutes = getPlayedSeconds(team);
  return rosterSorted(team).map(p => {
    const id = p.id;
    const n = test => matchState.events.filter(test).length;
    const mine = e => e.personId === id && (e.cardTeam || e.team) === team;
    const gave = e => e.assistId === id && e.type !== 'FALTA' && (e.cardTeam || e.team) === team;
    const goal = e => e.type === 'GOL' && e.team === team;
    const shot = e => goal(e) || (e.type === 'REMATE' && e.shot);
    const foul = e => e.type === 'FALTA';
    const received = e => foul(e) && e.team !== team && e.assistId === id;
    const yellow = n(e => e.type === 'AMARILLA' && mine(e));
    const values = [
      ['Goles', n(e => goal(e) && mine(e))],
      // Pase en una jugada que acaba en ocasión o gol; un saque a balón parado no lo es
      ['Asistencias', n(e => (e.type === 'GOL' || e.type === 'REMATE') && gave(e) &&
        e.personId !== id && !SET_PIECES.includes(e.goalType))],
      ['Remates', n(e => shot(e) && mine(e))],
      ['Paradas', n(e => e.type === 'REMATE' && e.result === 'parada' && e.team !== team && keeperAt(team, e)?.id === id)],
      ['Parados', n(e => e.type === 'REMATE' && e.result === 'parada' && mine(e))],
      ['Fuera', n(e => e.type === 'REMATE' && e.result === 'fuera' && mine(e))],
      ['Córners sacados', n(e => (e.goalType === 'Córner' || e.type === 'CORNER') && gave(e))],
      ['Córners rematados', n(e => e.goalType === 'Córner' && shot(e) && mine(e))],
      ['Faltas sacadas', n(e => e.goalType === 'Falta' && gave(e))],
      ['Faltas rematadas', n(e => e.goalType === 'Falta' && shot(e) && mine(e))],
      ['Faltas hechas', n(e => foul(e) && mine(e))],
      ['Faltas recibidas', n(received)],
      ['Penaltis cometidos', n(e => foul(e) && e.penalty && mine(e))],
      ['Penaltis provocados', n(e => received(e) && e.penalty)],
      ['Propia puerta', n(e => e.type === 'GOL' && e.team !== team && mine(e))],
      ['Tanda marcados', n(e => e.type === 'PENALTI' && e.scored && mine(e))],
      ['Tanda fallados', n(e => e.type === 'PENALTI' && !e.scored && mine(e))],
      ['Amarillas', yellow],
      ['Rojas', n(e => e.type === 'ROJA' && mine(e)) + (yellow >= 2 ? 1 : 0)]
    ].filter(([, v]) => v);
    const min = minutes(id);
    if (!min && !values.length) return null;
    return { name: playerLabel(p), min, values: Object.fromEntries(values), text: [`${min}'`, ...values.map(([k, v]) => `${k} ${v}`)].join(' · ') };
  }).filter(Boolean);
}

// Columnas de la tabla: [dato, icono, abreviatura]
const SET_PIECES = ['Córner', 'Falta', 'Penalti'];
const STAT_COLS = [
  ['Goles', '⚽', 'Gol'], ['Asistencias', '🅰️', 'Asi'],
  ['Remates', '💥', 'Rem'], ['Paradas', '🧤', 'Pda'], ['Parados', '🛑', 'Par'], ['Fuera', '↗️', 'Fue'],
  ['Córners sacados', '🚩', 'Sac'], ['Córners rematados', '🚩', 'Rem'],
  ['Faltas sacadas', '👟', 'FSa'], ['Faltas rematadas', '👟', 'FRe'],
  ['Faltas hechas', '✋', 'Hec'], ['Faltas recibidas', '🤕', 'Rec'],
  ['Penaltis cometidos', '⚠️', 'PCo'], ['Penaltis provocados', '⚠️', 'PPr'],
  ['Propia puerta', '🥅', 'PP'], ['Tanda marcados', '🎯', 'Sí'], ['Tanda fallados', '🎯', 'No'],
  ['Amarillas', '🟨', ''], ['Rojas', '🟥', '']
];

// Solo se pintan las columnas con algún dato
function playerTable(players) {
  const cols = STAT_COLS.filter(([key]) => players.some(p => p.values[key]));
  const head = '<th>Jugador</th><th title="Minutos jugados">⏱️<small>Min</small></th>' +
    cols.map(([key, icon, short]) => `<th title="${key}">${icon}<small>${short}</small></th>`).join('');
  const rows = players.map(p => `<tr><td>${esc(p.name)}</td><td>${p.min}</td>` +
    cols.map(([key]) => `<td>${p.values[key] || ''}</td>`).join('') + '</tr>').join('');
  const legend = ['⏱️ Minutos jugados', ...cols.map(([key, icon, short]) => `${icon} ${short ? short + ': ' : ''}${key}`)];
  return `<div class="player-table"><table><tr>${head}</tr>${rows}</table></div><p class="legend">${legend.join(' · ')}</p>`;
}
