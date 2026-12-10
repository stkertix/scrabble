const $ = (selector) => document.querySelector(selector);
const homeView = $('#home-view');
const roomView = $('#room-view');
const lobbyView = $('#lobby-view');
const gameView = $('#game-view');
const state = { code: '', token: '', data: null, source: null, placements: [], selectedRack: null, selectedPlacement: null, exchangeMode: false, exchangeSelection: [], touchDrag: null, nativeDrag: null, suppressRackClick: false, serverOffset: 0, toastTimer: null };
const TILE_VALUE = { A:1,B:3,C:3,D:2,E:1,F:4,G:2,H:4,I:1,J:8,K:5,L:1,M:3,N:1,O:1,P:3,Q:10,R:1,S:1,T:1,U:1,V:4,W:4,X:8,Y:4,Z:10,'?':0 };
const PREMIUMS = new Map();
const addPremium = (kind, points, list) => list.forEach(([r,c]) => PREMIUMS.set(`${r},${c}`, {kind, points}));
addPremium('TW',3,[[0,0],[0,7],[0,14],[7,0],[7,14],[14,0],[14,7],[14,14]]);
addPremium('DW',2,[[1,1],[2,2],[3,3],[4,4],[7,7],[10,10],[11,11],[12,12],[13,13],[1,13],[2,12],[3,11],[4,10],[10,4],[11,3],[12,2],[13,1]]);
addPremium('TL',3,[[1,5],[1,9],[5,1],[5,5],[5,9],[5,13],[9,1],[9,5],[9,9],[9,13],[13,5],[13,9]]);
addPremium('DL',2,[[0,3],[0,11],[2,6],[2,8],[3,0],[3,7],[3,14],[6,2],[6,6],[6,8],[6,12],[7,3],[7,11],[8,2],[8,6],[8,8],[8,12],[11,0],[11,7],[11,14],[12,6],[12,8],[14,3],[14,11]]);

function startRackDrag(index, button, x, y) {
  if (!canAct() || state.exchangeMode) return;
  state.touchDrag = { source:'rack', rackIndex:index, startX:x, startY:y, started:false, button, target:null, ghost:null };
}

function startBoardDrag(index, button, x, y) {
  if (!canAct() || state.exchangeMode) return;
  state.touchDrag = { source:'board', placementIndex:index, startX:x, startY:y, started:false, button, target:null, ghost:null };
}

function moveRackDrag(event, x, y) {
  const drag = state.touchDrag;
  if (!drag) return;
  if (!drag.started && Math.hypot(x - drag.startX, y - drag.startY) > 7) {
    drag.started = true;
    drag.button.classList.add('dragging');
    drag.ghost = document.createElement('div');
    drag.ghost.className = 'tile-drag-ghost';
    const tile = drag.source === 'rack' ? state.data.rack[drag.rackIndex] : state.placements[drag.placementIndex];
    drag.ghost.textContent = drag.source === 'rack' && tile.blank ? '?' : tile.letter;
    const value = document.createElement('small');
    value.textContent = tile.value;
    drag.ghost.append(value);
    document.body.append(drag.ghost);
  }
  if (!drag.started) return;
  if (event?.cancelable) event.preventDefault();
  drag.ghost.style.left = `${x}px`;
  drag.ghost.style.top = `${y}px`;
  const target = document.elementFromPoint(x, y)?.closest('.cell:not(.occupied):not(:disabled)') || null;
  if (drag.target && drag.target !== target) drag.target.classList.remove('pointer-drop-target');
  if (target) target.classList.add('pointer-drop-target');
  drag.target = target;
}

function finishRackDrag(event, x, y) {
  const drag = state.touchDrag;
  if (!drag) return;
  state.touchDrag = null;
  drag.button.classList.remove('dragging');
  drag.ghost?.remove();
  drag.target?.classList.remove('pointer-drop-target');
  if (!drag.started) return;
  if (event?.cancelable) event.preventDefault();
  state.suppressRackClick = true;
  setTimeout(() => { state.suppressRackClick = false; }, 350);
  const target = document.elementFromPoint(x, y)?.closest('.cell:not(.occupied):not(:disabled)');
  if (!target) return;
  const index = Number(target.dataset.index);
  if (!Number.isInteger(index)) return;
  if (drag.source === 'board') moveStagedPlacement(drag.placementIndex, Math.floor(index / 15), index % 15);
  else placeSelectedTile(Math.floor(index / 15), index % 15, drag.rackIndex);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char]);
}

function showToast(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => toast.classList.remove('visible'), 2800);
}

function setHomeError(message = '') { $('#home-error').textContent = message; }
function setMoveError(message = '') { $('#move-error').textContent = message; }

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { 'content-type':'application/json', ...(state.token ? { 'x-session-token':state.token } : {}), ...(options.headers || {}) },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Request failed.');
  return data;
}

function saveSession() {
  if (state.code && state.token) localStorage.setItem('rakitkata-session', JSON.stringify({ code:state.code, token:state.token }));
}

function openRoom(code, token) {
  state.code = code.toUpperCase();
  state.token = token;
  state.placements = [];
  state.selectedRack = null;
  state.selectedPlacement = null;
  state.exchangeMode = false;
  state.exchangeSelection = [];
  saveSession();
  homeView.classList.add('hidden');
  roomView.classList.remove('hidden');
  document.body.classList.add('room-active');
  $('#room-code-display').textContent = state.code;
  $('#invite-code').textContent = state.code;
  state.source?.close();
  state.source = new EventSource(`/events?code=${encodeURIComponent(state.code)}&token=${encodeURIComponent(state.token)}`);
  state.source.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.type === 'state') updateState(message.state);
    if (message.type === 'room_closed') {
      showToast('The host closed this room.');
      setTimeout(() => leaveRoom(), 700);
    }
  };
  state.source.onerror = () => {
    const status = $('#turn-status');
    if (state.data?.status === 'playing') status.innerHTML = '<span class="presence"></span> Reconnecting…';
  };
  api(`/api/rooms/${state.code}`, { method:'GET' }).then(updateState).catch((error) => {
    sessionStorage.removeItem('rakitkata-session');
    localStorage.removeItem('rakitkata-session');
    leaveRoom(false);
    setHomeError(error.message);
  });
}

function leaveRoom(clear = true) {
  state.source?.close();
  state.source = null;
  if (clear) localStorage.removeItem('rakitkata-session');
  state.code = '';
  state.token = '';
  state.data = null;
  state.placements = [];
  state.selectedRack = null;
  state.selectedPlacement = null;
  homeView.classList.remove('hidden');
  roomView.classList.add('hidden');
  lobbyView.classList.remove('hidden');
  gameView.classList.add('hidden');
  document.body.classList.remove('room-active');
  setHomeError('');
}

function updateState(data) {
  if (data.serverNow) state.serverOffset = data.serverNow - Date.now();
  if (data.status !== 'playing' || data.currentPlayerId !== data.selfId) {
    state.placements = [];
    state.selectedRack = null;
    state.selectedPlacement = null;
    state.exchangeMode = false;
    state.exchangeSelection = [];
  }
  state.data = data;
  $('#room-code-display').textContent = data.code;
  $('#invite-code').textContent = data.code;
  $('#player-count').textContent = `${data.players.length} / 4`;
  $('#close-room').classList.toggle('hidden', data.selfId !== data.hostId);
  const playing = data.status !== 'lobby';
  lobbyView.classList.toggle('hidden', playing);
  gameView.classList.toggle('hidden', !playing);
  renderLobby(data);
  if (playing) renderGame(data);
}

function renderLobby(data) {
  $('#lobby-players').innerHTML = data.players.map((player, index) => `
    <div class="lobby-player"><div class="avatar">${escapeHtml(player.name.slice(0,1).toUpperCase())}</div><div class="player-meta"><strong>${escapeHtml(player.name)}${player.id === data.selfId ? ' <span>(you)</span>' : ''}</strong><span>${player.connected ? 'Connected' : 'Waiting for connection'}</span></div>${player.id === data.hostId ? '<span class="host-pill">HOST</span>' : ''}<i class="presence ${player.connected ? 'online' : ''}"></i></div>`).join('');
  const start = $('#start-game');
  const isHost = data.selfId === data.hostId;
  start.disabled = !isHost || data.players.length < 2;
  start.querySelector('span:first-child').textContent = isHost ? (data.players.length < 2 ? 'Waiting for players' : 'Start game') : 'Waiting for the host';
  $('#lobby-note').textContent = isHost ? (data.players.length < 2 ? 'Share the room code so your friends can join.' : 'Ready? The host can start the game.') : 'You have joined. Wait for the host to start.';
}

function isMyTurn(data = state.data) { return data && data.status === 'playing' && data.currentPlayerId === data.selfId; }
function canAct(data = state.data) { return isMyTurn(data) && Number(data.turnDeadline || 0) > Date.now() + state.serverOffset; }

function renderGame(data) {
  renderBoard(data);
  renderRack(data);
  renderScores(data);
  $('#bag-count').textContent = data.bagCount;
  $('#last-move').textContent = data.lastMove?.message || 'The game has started.';
  const current = data.players.find((player) => player.id === data.currentPlayerId);
  const turn = $('#turn-status');
  if (data.status === 'finished') {
    turn.innerHTML = '<span class="presence online"></span> Game over';
  } else if (isMyTurn(data) && !canAct(data)) {
    turn.innerHTML = '<span class="presence"></span> Time is up — waiting for next turn';
  } else if (isMyTurn(data)) {
    turn.innerHTML = '<span class="presence online"></span> <strong>Your turn</strong> <span class="turn-extra">— make your move</span>';
  } else {
    turn.innerHTML = `<span class="presence"></span> <strong>${escapeHtml(current?.name || 'Player')}'s turn</strong>`;
  }
  $('#play-move').disabled = !canAct(data) || state.placements.length === 0;
  $('#pass-button').disabled = !canAct(data) || state.placements.length > 0;
  $('#exchange-button').disabled = !canAct(data) || data.bagCount < 7 || state.placements.length > 0;
  $('#exchange-button').textContent = state.exchangeMode ? `Exchange ${selectedIndices().length} tiles` : '⇄ Exchange tiles';
  $('#cancel-move').disabled = state.placements.length === 0;
  updatePreview(data);
  updateTimerUI();
  if (data.status === 'finished') {
    const winner = data.players.find((player) => player.id === data.winnerId);
    $('#winner-name').textContent = winner ? `${winner.name} wins!` : 'Game over';
    $('#final-scores').textContent = data.players.map((player) => `${player.name}: ${player.score}`).join(' · ');
    $('#game-over').classList.remove('hidden');
  } else {
    $('#game-over').classList.add('hidden');
  }
}

function renderBoard(data) {
  const board = $('#board');
  board.innerHTML = '';
  const stagedByCell = new Map(state.placements.map((placement, index) => [`${placement.row},${placement.col}`, { placement, index }]));
  for (let row = 0; row < 15; row++) {
    for (let col = 0; col < 15; col++) {
      const cell = document.createElement('button');
      cell.dataset.index = String(row * 15 + col);
      const tile = data.board[row][col];
      const stagedEntry = stagedByCell.get(`${row},${col}`);
      const staged = stagedEntry?.placement;
      const premium = PREMIUMS.get(`${row},${col}`);
      cell.className = 'cell';
      cell.setAttribute('role', 'gridcell');
      if (premium) cell.classList.add(`premium-${premium.kind.toLowerCase()}`);
      if (row === 7 && col === 7 && !tile && !staged) cell.classList.add('center');
      if (tile || staged) {
        cell.classList.add('occupied');
        cell.disabled = staged ? !canAct(data) : true;
        const chosen = staged || tile;
        if (staged) {
          cell.classList.add('staged');
          if (state.selectedPlacement === stagedEntry.index) cell.classList.add('selected-placement');
          cell.draggable = canAct(data) && !state.exchangeMode;
          cell.addEventListener('click', () => selectStagedPlacement(stagedEntry.index));
          cell.addEventListener('mousedown', (event) => {
            if (event.button === 0) startBoardDrag(stagedEntry.index, cell, event.clientX, event.clientY);
          });
          cell.addEventListener('touchstart', (event) => {
            const touch = event.changedTouches[0];
            if (touch) startBoardDrag(stagedEntry.index, cell, touch.clientX, touch.clientY);
          }, { passive:true });
          cell.addEventListener('dragstart', (event) => {
            if (!cell.draggable) { event.preventDefault(); return; }
            state.touchDrag?.button.classList.remove('dragging');
            state.touchDrag?.ghost?.remove();
            state.touchDrag?.target?.classList.remove('pointer-drop-target');
            state.touchDrag = null;
            state.nativeDrag = { source:'board', placementIndex:stagedEntry.index };
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('application/x-tile-source', 'board');
            event.dataTransfer.setData('text/plain', chosen.letter);
            cell.classList.add('dragging');
          });
          cell.addEventListener('dragend', () => {
            state.nativeDrag = null;
            cell.classList.remove('dragging');
            document.querySelectorAll('.cell.drag-over').forEach((target) => target.classList.remove('drag-over'));
          });
        }
        cell.innerHTML = `<span class="tile ${chosen.blank ? 'blank-tile' : ''}">${escapeHtml(chosen.letter)}<small class="tile-value">${chosen.blank ? '0' : TILE_VALUE[chosen.letter] ?? 0}</small></span>`;
        cell.setAttribute('aria-label', `${chosen.letter}, row ${row + 1}, column ${col + 1}`);
      } else {
        const label = row === 7 && col === 7 ? '<span class="star">✳</span>' : premium ? `<span class="cell-label">${premium.kind === 'TW' ? 'WORD ×3' : premium.kind === 'DW' ? 'WORD ×2' : premium.kind === 'TL' ? 'LETTER ×3' : 'LETTER ×2'}</span>` : '';
        cell.innerHTML = label;
        cell.disabled = !canAct(data);
        cell.setAttribute('aria-label', premium ? `${premium.kind}, row ${row + 1}, column ${col + 1}` : `Empty, row ${row + 1}, column ${col + 1}`);
        cell.addEventListener('click', () => {
          if (state.selectedPlacement !== null) moveStagedPlacement(state.selectedPlacement, row, col);
          else placeSelectedTile(row, col);
        });
        cell.addEventListener('dragover', (event) => {
          if (state.nativeDrag === null || !canAct(data) || state.exchangeMode) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          cell.classList.add('drag-over');
        });
        cell.addEventListener('dragleave', () => cell.classList.remove('drag-over'));
        cell.addEventListener('drop', (event) => {
          if (state.nativeDrag === null) return;
          event.preventDefault();
          cell.classList.remove('drag-over');
          const source = state.nativeDrag;
          state.nativeDrag = null;
          if (source.source === 'board') moveStagedPlacement(source.placementIndex, row, col);
          else placeSelectedTile(row, col, source.rackIndex);
        });
      }
      board.append(cell);
    }
  }
}

function renderRack(data) {
  const rack = $('#rack');
  rack.innerHTML = '';
  const used = new Set(state.placements.map((placement) => placement.rackIndex));
  data.rack.forEach((tile, index) => {
    if (used.has(index)) {
      const placeholder = document.createElement('span');
      placeholder.className = 'rack-tile';
      placeholder.style.opacity = '.24';
      placeholder.style.pointerEvents = 'none';
      placeholder.textContent = '·';
      rack.append(placeholder);
      return;
    }
    const button = document.createElement('button');
    button.className = `rack-tile${state.selectedRack === index || (state.exchangeMode && selectedIndices().includes(index)) ? ' selected' : ''}`;
    button.innerHTML = `${escapeHtml(tile.blank ? '?' : tile.letter)}<small>${tile.value}</small>`;
    button.setAttribute('aria-label', `${tile.blank ? 'Blank tile' : tile.letter}, value ${tile.value}`);
    button.disabled = !canAct(data);
    button.draggable = canAct(data) && !state.exchangeMode;
    button.addEventListener('dragstart', (event) => {
      if (!button.draggable) { event.preventDefault(); return; }
      state.touchDrag?.button.classList.remove('dragging');
      state.touchDrag?.ghost?.remove();
      state.touchDrag?.target?.classList.remove('pointer-drop-target');
      state.touchDrag = null;
      state.nativeDrag = { source:'rack', rackIndex:index };
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('application/x-rack-index', String(index));
      event.dataTransfer.setData('text/plain', tile.blank ? '?' : tile.letter);
      button.classList.add('dragging');
    });
    button.addEventListener('dragend', () => {
      state.nativeDrag = null;
      button.classList.remove('dragging');
      document.querySelectorAll('.cell.drag-over').forEach((cell) => cell.classList.remove('drag-over'));
    });
    button.addEventListener('mousedown', (event) => {
      if (event.button === 0) startRackDrag(index, button, event.clientX, event.clientY);
    });
    button.addEventListener('touchstart', (event) => {
      const touch = event.changedTouches[0];
      if (touch) startRackDrag(index, button, touch.clientX, touch.clientY);
    }, { passive:true });
    button.addEventListener('click', (event) => {
      if (state.suppressRackClick) { event.preventDefault(); state.suppressRackClick = false; return; }
      selectRackTile(index);
    });
    rack.append(button);
  });
  $('#rack-count').textContent = `${data.rack.length} / 7`;
}

function renderScores(data) {
  $('#score-players').innerHTML = data.players.map((player) => `<div class="score-player ${player.id === data.currentPlayerId ? 'active' : ''}"><div class="avatar">${escapeHtml(player.name.slice(0,1).toUpperCase())}</div><div class="player-meta"><strong>${escapeHtml(player.name)}${player.id === data.selfId ? ' <span>(you)</span>' : ''}</strong><span>${player.connected ? 'Connected' : 'Disconnected'} · ${player.rackCount} tiles</span></div><strong class="score-value">${player.score}</strong></div>`).join('');
}

function selectRackTile(index) {
  state.selectedPlacement = null;
  if (state.exchangeMode) {
    const selected = new Set(selectedIndices());
    if (selected.has(index)) selected.delete(index); else selected.add(index);
    state.exchangeSelection = [...selected];
  } else {
    state.selectedRack = state.selectedRack === index ? null : index;
  }
  if (state.data) renderGame(state.data);
}

function selectStagedPlacement(index) {
  if (!canAct()) return;
  state.selectedRack = null;
  state.selectedPlacement = state.selectedPlacement === index ? null : index;
  if (state.data) renderGame(state.data);
}

function moveStagedPlacement(index, row, col) {
  if (!canAct() || !state.placements[index]) return;
  if (state.data.board[row]?.[col]) return;
  if (state.placements.some((placement, placementIndex) => placementIndex !== index && placement.row === row && placement.col === col)) return;
  state.placements[index] = { ...state.placements[index], row, col };
  state.selectedPlacement = null;
  state.selectedRack = null;
  setMoveError('');
  renderGame(state.data);
}

function selectedIndices() { return state.exchangeSelection || []; }

function placeSelectedTile(row, col, rackIndex = state.selectedRack) {
  if (!canAct() || state.exchangeMode || rackIndex === null || rackIndex === undefined) return;
  if (!Number.isInteger(rackIndex) || rackIndex < 0 || rackIndex >= state.data.rack.length) return;
  if (state.placements.some((placement) => placement.rackIndex === rackIndex)) return;
  const tile = state.data.rack[rackIndex];
  let letter = tile.letter;
  if (tile.blank) {
    letter = prompt('Blank tile: choose a letter (A–Z).', 'E')?.trim().toUpperCase() || '';
    if (!/^[A-Z]$/.test(letter)) return;
  }
  state.placements.push({ row, col, rackIndex, letter, blank:Boolean(tile.blank), value:tile.value });
  state.selectedRack = null;
  state.selectedPlacement = null;
  setMoveError('');
  renderGame(state.data);
}

function formedWords(board, placements) {
  const next = board.map((row) => row.slice());
  for (const placement of placements) next[placement.row][placement.col] = { letter:placement.letter, value:placement.blank ? 0 : TILE_VALUE[placement.letter] || 0 };
  const words = new Map();
  for (const { row, col } of placements) {
    for (const [dr, dc, axis] of [[0,1,'h'],[1,0,'v']]) {
      let r = row; let c = col;
      while (r-dr >= 0 && r-dr < 15 && c-dc >= 0 && c-dc < 15 && next[r-dr][c-dc]) { r -= dr; c -= dc; }
      const cells = [];
      while (r >= 0 && r < 15 && c >= 0 && c < 15 && next[r][c]) { cells.push({row:r,col:c,tile:next[r][c]}); r += dr; c += dc; }
      if (cells.length > 1) words.set(`${cells[0].row},${cells[0].col},${axis}`, cells);
    }
  }
  return [...words.values()];
}

function updatePreview(data) {
  if (!state.placements.length) {
    $('#preview-word').textContent = '—';
    $('#preview-score').textContent = '0';
    return;
  }
  const words = formedWords(data.board, state.placements);
  $('#preview-word').textContent = words.map((cells) => cells.map(({tile}) => tile.letter).join('')).join(' · ') || '—';
  const fresh = new Set(state.placements.map(({row,col}) => `${row},${col}`));
  let total = 0;
  for (const cells of words) {
    let wordScore = 0; let wordMultiplier = 1;
    for (const {row,col,tile} of cells) {
      const premium = fresh.has(`${row},${col}`) ? PREMIUMS.get(`${row},${col}`) : null;
      wordScore += tile.value * (premium?.kind === 'DL' ? 2 : premium?.kind === 'TL' ? 3 : 1);
      if (premium?.kind === 'DW') wordMultiplier *= 2;
      if (premium?.kind === 'TW') wordMultiplier *= 3;
    }
    total += wordScore * wordMultiplier;
  }
  if (state.placements.length === 7) total += 50;
  $('#preview-score').textContent = total;
}

async function postAction(type, extra = {}) {
  setMoveError('');
  const actionId = crypto.randomUUID();
  try {
    await api(`/api/rooms/${state.code}/action`, { method:'POST', body:{ type, actionId, ...extra } });
    state.placements = [];
    state.selectedRack = null;
    state.selectedPlacement = null;
    state.exchangeSelection = [];
    state.exchangeMode = false;
    if (state.data) renderGame(state.data);
  } catch (error) {
    setMoveError(error.message);
  }
}

$('#create-room').addEventListener('click', async () => {
  setHomeError('');
  const name = $('#player-name').value.trim();
  if (!name) { setHomeError('Enter your name to continue.'); $('#player-name').focus(); return; }
  try { const result = await api('/api/rooms', { method:'POST', body:{name} }); openRoom(result.code, result.token); }
  catch (error) { setHomeError(error.message); }
});

$('#join-room').addEventListener('click', async () => {
  setHomeError('');
  const name = $('#player-name').value.trim();
  const code = $('#room-code').value.trim().toUpperCase();
  if (!name) { setHomeError('Enter your name to continue.'); $('#player-name').focus(); return; }
  if (!/^[A-F0-9]{6}$/.test(code)) { setHomeError('Room codes must be 6 characters.'); $('#room-code').focus(); return; }
  try { const result = await api(`/api/rooms/${code}/join`, { method:'POST', body:{name} }); openRoom(result.code, result.token); }
  catch (error) { setHomeError(error.message); }
});

$('#room-code').addEventListener('input', (event) => { event.target.value = event.target.value.toUpperCase().replace(/[^A-F0-9]/g, ''); });
$('#player-name').addEventListener('keydown', (event) => { if (event.key === 'Enter') $('#create-room').click(); });
$('#room-code').addEventListener('keydown', (event) => { if (event.key === 'Enter') $('#join-room').click(); });
$('#start-game').addEventListener('click', async () => {
  try { await api(`/api/rooms/${state.code}/start`, { method:'POST', body:{} }); }
  catch (error) { showToast(error.message); }
});
$('#leave-room').addEventListener('click', () => leaveRoom());
$('#new-game').addEventListener('click', () => leaveRoom());
$('#close-room').addEventListener('click', async () => {
  if (!confirm('Close this room for everyone? The game and invite code will be deleted.')) return;
  try { await api(`/api/rooms/${state.code}/close`, { method:'POST', body:{} }); leaveRoom(); }
  catch (error) { showToast(error.message); }
});
$('#copy-code').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(state.code); showToast('Room code copied. Send it to your friends!'); }
  catch { showToast(`Share this room code: ${state.code}`); }
});
$('#play-move').addEventListener('click', () => postAction('move', { placements:state.placements }));
$('#pass-button').addEventListener('click', () => postAction('pass'));
$('#exchange-button').addEventListener('click', () => {
  if (!state.exchangeMode) { state.exchangeMode = true; state.exchangeSelection = []; state.selectedRack = null; state.selectedPlacement = null; renderGame(state.data); showToast('Select tiles in your rack, then press Exchange tiles.'); return; }
  const indices = selectedIndices();
  if (!indices.length) { state.exchangeMode = false; renderGame(state.data); return; }
  postAction('exchange', { indices });
});
$('#cancel-move').addEventListener('click', () => { state.placements = []; state.selectedRack = null; state.selectedPlacement = null; setMoveError(''); renderGame(state.data); });
$('#help-button').addEventListener('click', () => $('#help-dialog').showModal());
$('#help-dialog').addEventListener('click', (event) => { if (event.target === $('#help-dialog')) $('#help-dialog').close(); });

async function resumeSession() {
  const raw = localStorage.getItem('rakitkata-session');
  if (!raw) return;
  try {
    const session = JSON.parse(raw);
    const data = await api(`/api/rooms/${session.code}`, { headers:{ 'x-session-token':session.token } });
    openRoom(session.code, session.token);
    updateState(data);
  } catch { localStorage.removeItem('rakitkata-session'); }
}
resumeSession();

document.addEventListener('mousemove', (event) => moveRackDrag(event, event.clientX, event.clientY));
document.addEventListener('mouseup', (event) => finishRackDrag(event, event.clientX, event.clientY));
document.addEventListener('touchmove', (event) => {
  const touch = event.changedTouches[0];
  if (touch) moveRackDrag(event, touch.clientX, touch.clientY);
}, { passive:false });
document.addEventListener('touchend', (event) => {
  const touch = event.changedTouches[0];
  if (touch) finishRackDrag(event, touch.clientX, touch.clientY);
}, { passive:false });
document.addEventListener('touchcancel', () => {
  const drag = state.touchDrag;
  if (!drag) return;
  drag.button.classList.remove('dragging');
  drag.ghost?.remove();
  drag.target?.classList.remove('pointer-drop-target');
  state.touchDrag = null;
});

function updateTimerUI() {
  const timer = $('#turn-timer');
  if (!timer) return;
  const data = state.data;
  if (!data || data.status !== 'playing' || !data.turnDeadline) {
    timer.classList.remove('urgent');
    $('#timer-value').textContent = '02:00';
    return;
  }
  const remaining = Math.max(0, Math.ceil((data.turnDeadline - (Date.now() + state.serverOffset)) / 1000));
  const minutes = String(Math.floor(remaining / 60)).padStart(2, '0');
  const seconds = String(remaining % 60).padStart(2, '0');
  $('#timer-value').textContent = `${minutes}:${seconds}`;
  timer.classList.toggle('urgent', remaining <= 15);
  if (remaining === 0 && isMyTurn(data)) {
    $('#play-move').disabled = true;
    $('#pass-button').disabled = true;
    $('#exchange-button').disabled = true;
    document.querySelectorAll('#board .cell:not(.occupied), #rack .rack-tile:not([style*="pointer-events"])').forEach((control) => { control.disabled = true; });
  }
}
setInterval(updateTimerUI, 250);
