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
    if (ev.team !== team || !ev.personId) return;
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
    ev => ev.team === team && ev.personId === personId && ev.type === 'AMARILLA'
  ).length;
}

// --- CRONÓMETRO ---
function getElapsedSeconds() {
  if (!matchState.isRunning || !matchState.lastStartTime) {
    return matchState.baseSeconds;
  }
  const diff = Math.floor((Date.now() - matchState.lastStartTime) / 1000);
  return matchState.baseSeconds + diff;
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

  if (period === 1 && mins >= 45) {
    return `45+${mins - 45}' (${clockStr})`;
  }
  if (period === 2 && mins >= 90) {
    return `90+${mins - 90}' (${clockStr})`;
  }
  return `${mins + 1}' (${clockStr})`;
}

function updateClockUI() {
  const totalSeconds = getElapsedSeconds();
  const clockEl = document.getElementById('clock-display');
  clockEl.textContent = formatClock(totalSeconds);

  const isOvertime =
    (matchState.period === 1 && totalSeconds >= 45 * 60) ||
    (matchState.period === 2 && totalSeconds >= 90 * 60);

  clockEl.classList.toggle('overtime', isOvertime);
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

  if (matchState.isRunning) {
    matchState.baseSeconds = getElapsedSeconds();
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

document.getElementById('btn-part-1').addEventListener('click', () => {
  matchState.isRunning = false;
  matchState.lastStartTime = null;
  matchState.period = 1;
  matchState.baseSeconds = 0;
  clearInterval(timerInterval);
  saveMatch();
  renderMainUI();
});

document.getElementById('btn-part-2').addEventListener('click', () => {
  matchState.isRunning = false;
  matchState.lastStartTime = null;
  matchState.period = 2;
  matchState.baseSeconds = 45 * 60;
  clearInterval(timerInterval);
  saveMatch();
  renderMainUI();
});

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

  const fileName = `Delegado-${yyyy}-${mm}-${dd}_${hh}-${min}.txt`;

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
  document.getElementById('score-local').textContent = matchState.score.local;
  document.getElementById('score-visitante').textContent = matchState.score.visitante;

  if (matchState.isFinished) {
    document.getElementById('info-inicio').textContent = `FINALIZADO (${matchState.endDateFormatted})`;
  } else if (matchState.startDateFormatted) {
    document.getElementById('info-inicio').textContent = `Inicio: ${matchState.startDateFormatted}`;
  } else {
    document.getElementById('info-inicio').textContent = 'Listo para iniciar';
  }

  const btnPlay = document.getElementById('btn-play-pause');
  if (matchState.isRunning) {
    btnPlay.textContent = '⏸';
    btnPlay.classList.add('paused');
  } else {
    btnPlay.textContent = '▶';
    btnPlay.classList.remove('paused');
  }

  document.getElementById('period-label').textContent = matchState.isFinished
    ? 'PARTIDO FINALIZADO'
    : `${matchState.period}ª PARTE`;
  document.getElementById('btn-part-1').classList.toggle('active', matchState.period === 1);
  document.getElementById('btn-part-2').classList.toggle('active', matchState.period === 2);

  updateClockUI();
}

function recalculateScoreAndGoalLabels() {
  let localGoals = 0;
  let visitGoals = 0;

  matchState.events.sort((a, b) => (a.period - b.period) || (a.totalSeconds - b.totalSeconds));

  matchState.events.forEach(ev => {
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
      <input type="text" class="input-name" placeholder="Nombre jugador" value="${p.name}"
        onchange="updatePlayerField(${idx}, 'name', this.value)" />
      <button type="button" class="role-btn ${p.status === 'T' ? 'active-t' : ''}"
        onclick="togglePlayerStatus(${idx}, 'T')">T</button>
      <button type="button" class="role-btn ${p.status === 'S' ? 'active-s' : ''}"
        onclick="togglePlayerStatus(${idx}, 'S')">S</button>
      <button type="button" class="btn-del-row" onclick="removePlayer(${idx})">✕</button>
    `;
    playersContainer.appendChild(row);
  });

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
      <input type="text" class="input-name" placeholder="Nombre técnico" value="${s.name}"
        onchange="updateStaffName(${idx}, this.value)" />
      ${roleButtons}
      <button type="button" class="btn-del-row" onclick="removeStaff(${idx})">✕</button>
    `;
    staffContainer.appendChild(row);
  });
}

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
  // Comprobación final de dorsales duplicados antes de guardar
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

// --- EVENTOS (GOL / AMARILLA / ROJA) ---
function openEventModal(team, type) {
  const capturedSeconds = getElapsedSeconds();
  const minuteLabel = formatMatchMinute(capturedSeconds, matchState.period);

  currentEventContext = {
    team,
    type,
    capturedSeconds,
    minuteLabel,
    selectedPerson: null,
    selectedPersonId: null,
    isOwnGoal: false
  };

  document.getElementById('event-modal-title').textContent =
    `${type} - ${rosters[team].name}`;
  document.getElementById('event-minute-display').textContent = minuteLabel;

  const listEl = document.getElementById('event-players-list');
  listEl.innerHTML = '';

  const existingOwnGoalBtn = document.getElementById('btn-own-goal-toggle');
  if (existingOwnGoalBtn) existingOwnGoalBtn.remove();

  // Filtrar jugadores en campo que NO estén expulsados (ni roja directa ni doble amarilla)
  const expelledIds = getExpelledIds(team);
  const onFieldPlayers = rosters[team].players.filter(
    p => p.status === 'T' && !expelledIds.has(p.id)
  );

  onFieldPlayers.forEach(p => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'player-chip';
    const label = `#${p.dorsal || '-'} ${p.name || 'Sin nombre'}`;
    btn.textContent = label;
    btn.onclick = () => selectEventPerson(btn, label, p.id);
    listEl.appendChild(btn);
  });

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

  if (type === 'AMARILLA' || type === 'ROJA') {
    const roleNames = { E: 'Entrenador', D: 'Delegado', S: '2º Entr.', F: 'Fisio' };
    rosters[team].staff
      .filter(s => !expelledIds.has(s.id))
      .forEach(s => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'player-chip';
        const label = `[${roleNames[s.role]}] ${s.name}`;
        btn.textContent = label;
        btn.onclick = () => selectEventPerson(btn, label, s.id);
        listEl.appendChild(btn);
      });
  }

  document.getElementById('btn-save-event').disabled = true;
  document.getElementById('modal-event').classList.remove('hidden');
}

function selectEventPerson(btnEl, label, personId) {
  document.querySelectorAll('#event-players-list .player-chip').forEach(b => b.classList.remove('selected'));
  btnEl.classList.add('selected');
  currentEventContext.selectedPerson = label;
  currentEventContext.selectedPersonId = personId;
  updateSaveEventButtonState();
}

function updateSaveEventButtonState() {
  const { selectedPerson, isOwnGoal } = currentEventContext;
  document.getElementById('btn-save-event').disabled = !(selectedPerson || isOwnGoal);
}

document.getElementById('btn-save-event').addEventListener('click', () => {
  const { team, type, capturedSeconds, minuteLabel, selectedPerson, selectedPersonId, isOwnGoal } = currentEventContext;
  const opponentTeam = team === 'local' ? 'visitante' : 'local';

  let eventTeam = team;
  if (type === 'GOL' && isOwnGoal) {
    eventTeam = opponentTeam;
  }

  let detail = '';
  if (type === 'GOL') {
    if (isOwnGoal) {
      detail = selectedPerson
        ? `GOL EN PROPIA PUERTA de ${selectedPerson} (${rosters[team].name})`
        : `GOL EN PROPIA PUERTA (${rosters[team].name})`;
    } else {
      detail = `GOL de ${selectedPerson}`;
    }
  } else if (type === 'AMARILLA') {
    const prevYellows = selectedPersonId ? getYellowCountForPerson(team, selectedPersonId) : 0;
    if (prevYellows >= 1) {
      detail = `2ª AMARILLA Y EXPULSIÓN a ${selectedPerson}`;
    } else {
      detail = `AMARILLA a ${selectedPerson}`;
    }
  } else if (type === 'ROJA') {
    detail = `ROJA DIRECTA (EXPULSIÓN) a ${selectedPerson}`;
  }

  // Guardamos siempre `team` original para el seguimiento de tarjetas/expulsiones del jugador,
  // y `scoreTeam` para acreditar el gol al marcador correcto en caso de propia puerta.
  matchState.events.push({
    id: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    totalSeconds: capturedSeconds,
    minuteLabel,
    period: matchState.period,
    team: eventTeam,
    cardTeam: team,
    personId: selectedPersonId,
    type,
    detail
  });

  recalculateScoreAndGoalLabels();
  saveMatch();
  renderMainUI();
  closeModal('modal-event');
});

// --- CAMBIOS ---
function openSubModal(team) {
  const capturedSeconds = getElapsedSeconds();
  const minuteLabel = formatMatchMinute(capturedSeconds, matchState.period);

  currentSubContext = {
    team,
    capturedSeconds,
    minuteLabel,
    playerOut: null,
    playerIn: null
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

  // Un jugador expulsado tampoco puede salir sustituido ni entrar
  const onField = rosters[team].players.filter(
    p => p.status === 'T' && !expelledIds.has(p.id)
  );
  const bench = rosters[team].players.filter(
    p => p.status === 'S' && !expelledIds.has(p.id)
  );

  onField.forEach(p => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'player-chip';
    btn.textContent = `#${p.dorsal || '-'} ${p.name}`;
    btn.onclick = () => {
      document.querySelectorAll('#sub-out-list .player-chip').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      currentSubContext.playerOut = p;
      updateSubPreview();
    };
    outList.appendChild(btn);
  });

  bench.forEach(p => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'player-chip';
    btn.textContent = `#${p.dorsal || '-'} ${p.name}`;
    btn.onclick = () => {
      document.querySelectorAll('#sub-in-list .player-chip').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      currentSubContext.playerIn = p;
      updateSubPreview();
    };
    inList.appendChild(btn);
  });

  document.getElementById('modal-sub').classList.remove('hidden');
}

function updateSubPreview() {
  const { playerOut, playerIn } = currentSubContext;
  if (playerOut && playerIn) {
    const preview = document.getElementById('sub-preview');
    preview.innerHTML = `🔴 Sale: <strong>#${playerOut.dorsal} ${playerOut.name}</strong><br>🟢 Entra: <strong>#${playerIn.dorsal} ${playerIn.name}</strong>`;
    preview.classList.remove('hidden');
    document.getElementById('btn-save-sub').disabled = false;
  }
}

document.getElementById('btn-save-sub').addEventListener('click', () => {
  const { team, capturedSeconds, minuteLabel, playerOut, playerIn } = currentSubContext;

  const pOutObj = rosters[team].players.find(p => p.id === playerOut.id);
  const pInObj = rosters[team].players.find(p => p.id === playerIn.id);
  if (pOutObj) pOutObj.status = 'D';
  if (pInObj) pInObj.status = 'T';
  saveRosters();

  matchState.events.push({
    id: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    totalSeconds: capturedSeconds,
    minuteLabel,
    period: matchState.period,
    team,
    type: 'CAMBIO',
    playerOutId: playerOut.id,
    playerInId: playerIn.id,
    detail: `CAMBIO: Sale #${playerOut.dorsal} ${playerOut.name} ➔ Entra #${playerIn.dorsal} ${playerIn.name}`
  });

  saveMatch();
  closeModal('modal-sub');
});

// --- RESUMEN COMÚN + EDITAR / BORRAR ---
document.getElementById('btn-resumen-global').addEventListener('click', openSummaryModal);

function openSummaryModal() {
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
    <strong>${localName} ${matchState.score.local} - ${matchState.score.visitante} ${visitName}</strong><br>
    <span style="color:var(--text-muted);">Inicio: ${fechaInicio} · ${estadoTexto}</span>
  `;

  const container = document.getElementById('events-timeline-list');
  container.innerHTML = '';

  const sorted = [...matchState.events]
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
        <div class="event-meta-line">${ev.minuteLabel} · [${teamLabel}]</div>
        <div class="event-detail-line">${ev.detail}</div>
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

  if (ev.type === 'CAMBIO' && ev.playerOutId && ev.playerInId) {
    const pOut = rosters[ev.team].players.find(p => p.id === ev.playerOutId);
    const pIn = rosters[ev.team].players.find(p => p.id === ev.playerInId);
    if (pOut && pIn) {
      pOut.status = 'T';
      pIn.status = 'S';
      saveRosters();
    }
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
  document.getElementById('edit-event-period').value = String(ev.period);
  document.getElementById('edit-event-min').value = Math.floor(ev.totalSeconds / 60);
  document.getElementById('edit-event-sec').value = ev.totalSeconds % 60;
  document.getElementById('edit-event-detail').value = ev.detail;

  document.getElementById('modal-edit-event').classList.remove('hidden');
};

document.getElementById('btn-save-edit-event').addEventListener('click', () => {
  const ev = matchState.events.find(e => e.id === editingEventId);
  if (!ev) return;

  const newPeriod = parseInt(document.getElementById('edit-event-period').value, 10) || 1;
  const mins = Math.max(0, parseInt(document.getElementById('edit-event-min').value, 10) || 0);
  const secs = Math.min(59, Math.max(0, parseInt(document.getElementById('edit-event-sec').value, 10) || 0));
  const newDetail = document.getElementById('edit-event-detail').value.trim();

  ev.period = newPeriod;
  ev.totalSeconds = mins * 60 + secs;
  ev.minuteLabel = formatMatchMinute(ev.totalSeconds, newPeriod);
  if (newDetail) {
    ev.detail = newDetail;
  }

  recalculateScoreAndGoalLabels();
  saveMatch();
  renderMainUI();
  renderSummaryTimeline();
  closeModal('modal-edit-event');
});

function buildPlainSummaryText() {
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
    `Encuentro: ${localName} ${matchState.score.local} - ${matchState.score.visitante} ${visitName}`,
    `--------------------------------------------------`,
    `CRONOLOGÍA:`
  );

  const sorted = [...matchState.events]
    .sort((a, b) => (a.period - b.period) || (a.totalSeconds - b.totalSeconds));

  if (sorted.length === 0) {
    lines.push('Sin incidencias registradas.');
  } else {
    sorted.forEach(ev => {
      const teamLabel = ev.team === 'local' ? localName.toUpperCase() : visitName.toUpperCase();
      lines.push(`${ev.minuteLabel} | [${teamLabel}] ${ev.detail}`);
    });
  }

  return lines.join('\n');
}

document.getElementById('btn-copy-summary').addEventListener('click', () => {
  const text = buildPlainSummaryText();
  navigator.clipboard.writeText(text).then(() => alert('Resumen copiado al portapapeles'));
});

document.getElementById('btn-download-summary').addEventListener('click', () => {
  downloadMatchArchive(new Date());
});

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}
