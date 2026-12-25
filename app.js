(() => {
  'use strict';

  const WIN_COMBOS = [
    [0, 1, 2],
    [3, 4, 5],
    [6, 7, 8],
    [0, 3, 6],
    [1, 4, 7],
    [2, 5, 8],
    [0, 4, 8],
    [2, 4, 6]
  ];

  // Center coordinates in 300x300 viewBox (each cell/board center is 50, 150, 250)
  const WIN_COORDS = [
    [32, 50, 268, 50],
    [32, 150, 268, 150],
    [32, 250, 268, 250],
    [50, 32, 50, 268],
    [150, 32, 150, 268],
    [250, 32, 250, 268],
    [34, 34, 266, 266],
    [266, 34, 34, 266]
  ];

  const STORAGE_KEY = 'ttt_pwa_state_v2';
  const LEGACY_STORAGE_KEY = 'ttt_pwa_state_v1';

  const state = {
    variant: 'classic', // 'classic' | 'super'
    mode: 'ai', // 'ai' | 'pvp'
    difficulty: 'smart', // 'casual' | 'smart' | 'unbeatable'
    startingPlayer: 'X',
    currentPlayer: 'X',
    gameOver: false,
    aiThinking: false,
    soundEnabled: true,
    theme: 'system', // 'system' | 'light' | 'dark'
    adminUnlocked: false,
    cheats: {
      aiBlunder: false,
      overwrite: false
    },
    // Classic 3x3
    board: Array(9).fill(null),
    history: [],
    // Super 9x9
    superBoards: Array.from({ length: 9 }, () => Array(9).fill(null)),
    superMacro: Array(9).fill(null), // null | 'X' | 'O' | 'D'
    activeMiniBoard: null, // null = free choice, or 0..8
    superHistory: [],
    // Scores
    scores: {
      classic: {
        ai: { X: 0, O: 0, D: 0 },
        pvp: { X: 0, O: 0, D: 0 }
      },
      super: {
        ai: { X: 0, O: 0, D: 0 },
        pvp: { X: 0, O: 0, D: 0 }
      }
    }
  };

  let deferredInstallPrompt = null;
  let aiTimerId = null;
  let audioCtx = null;

  // DOM refs
  const appTitle = document.getElementById('app-title');
  const cells = Array.from(document.querySelectorAll('#board .cell'));
  const classicBoardStage = document.getElementById('classic-board-stage');
  const superBoardStage = document.getElementById('super-board-stage');
  const superBoardEl = document.getElementById('super-board');
  const winLine = document.getElementById('win-line');
  const superWinLine = document.getElementById('super-win-line');
  const statusBanner = document.getElementById('status-banner');
  const statusText = document.getElementById('status-text');
  const scoreXEl = document.getElementById('score-x');
  const scoreOEl = document.getElementById('score-o');
  const scoreDrawEl = document.getElementById('score-draw');
  const labelXEl = document.getElementById('label-x');
  const labelOEl = document.getElementById('label-o');
  const scoreCardX = document.getElementById('score-card-x');
  const scoreCardO = document.getElementById('score-card-o');
  const difficultyGroup = document.getElementById('difficulty-group');
  const newRoundBtn = document.getElementById('new-round-btn');
  const resetScoresBtn = document.getElementById('reset-scores-btn');
  const soundBtn = document.getElementById('sound-btn');
  const themeBtn = document.getElementById('theme-btn');
  const installBtn = document.getElementById('install-btn');
  const variantButtons = Array.from(document.querySelectorAll('[data-variant]'));
  const modeButtons = Array.from(document.querySelectorAll('[data-mode]'));
  const diffButtons = Array.from(document.querySelectorAll('[data-diff]'));

  // Admin DOM refs
  const adminBtn = document.getElementById('admin-btn');
  const adminDialog = document.getElementById('admin-dialog');
  const cheatBlunderEl = document.getElementById('cheat-blunder');
  const cheatOverwriteEl = document.getElementById('cheat-overwrite');
  const cheatWinBtn = document.getElementById('cheat-win-btn');
  const cheatUndoBtn = document.getElementById('cheat-undo-btn');
  const cheatLockBtn = document.getElementById('cheat-lock-btn');
  const adminScoreLabelX = document.getElementById('admin-score-label-x');
  const adminScoreLabelO = document.getElementById('admin-score-label-o');
  const adminScoreValX = document.getElementById('admin-score-val-x');
  const adminScoreValD = document.getElementById('admin-score-val-d');
  const adminScoreValO = document.getElementById('admin-score-val-o');
  const stepperButtons = Array.from(document.querySelectorAll('[data-score-target]'));

  const superMiniEls = [];
  const superCellEls = Array.from({ length: 9 }, () => []);
  const superOverlayEls = [];

  const colorSchemeMedia = window.matchMedia('(prefers-color-scheme: dark)');

  function getScoreBucket() {
    return state.scores[state.variant][state.mode];
  }

  function loadPersistedState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);

      if (saved.variant === 'classic' || saved.variant === 'super') state.variant = saved.variant;
      if (saved.mode === 'ai' || saved.mode === 'pvp') state.mode = saved.mode;
      if (['casual', 'smart', 'unbeatable'].includes(saved.difficulty)) {
        state.difficulty = saved.difficulty;
      }
      if (typeof saved.soundEnabled === 'boolean') state.soundEnabled = saved.soundEnabled;
      if (['system', 'light', 'dark'].includes(saved.theme)) state.theme = saved.theme;
      if (typeof saved.adminUnlocked === 'boolean') state.adminUnlocked = saved.adminUnlocked;
      if (saved.cheats && typeof saved.cheats === 'object') {
        state.cheats.aiBlunder = Boolean(saved.cheats.aiBlunder);
        state.cheats.overwrite = Boolean(saved.cheats.overwrite);
      }

      if (saved.scores?.classic && saved.scores?.super) {
        state.scores = saved.scores;
      } else if (saved.scores?.ai && saved.scores?.pvp) {
        // Migrate v1 scores
        state.scores.classic = saved.scores;
      }
    } catch {
      // Ignore storage errors
    }
  }

  function saveState() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          variant: state.variant,
          mode: state.mode,
          difficulty: state.difficulty,
          soundEnabled: state.soundEnabled,
          theme: state.theme,
          adminUnlocked: state.adminUnlocked,
          cheats: state.cheats,
          scores: state.scores
        })
      );
    } catch {
      // Ignore storage errors
    }
  }

  function getEffectiveTheme() {
    if (state.theme === 'system') {
      return colorSchemeMedia.matches ? 'dark' : 'light';
    }
    return state.theme;
  }

  function applyTheme() {
    const root = document.documentElement;
    if (state.theme === 'system') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', state.theme);
    }

    const effective = getEffectiveTheme();
    const sunIcon = themeBtn.querySelector('.icon-sun');
    const moonIcon = themeBtn.querySelector('.icon-moon');
    if (effective === 'dark') {
      sunIcon.hidden = false;
      moonIcon.hidden = true;
      themeBtn.setAttribute('aria-label', 'Switch to light theme');
    } else {
      sunIcon.hidden = true;
      moonIcon.hidden = false;
      themeBtn.setAttribute('aria-label', 'Switch to dark theme');
    }
  }

  function applySoundUI() {
    const onIcon = soundBtn.querySelector('.icon-sound-on');
    const offIcon = soundBtn.querySelector('.icon-sound-off');
    onIcon.hidden = !state.soundEnabled;
    offIcon.hidden = state.soundEnabled;
    soundBtn.setAttribute('aria-pressed', String(state.soundEnabled));
    soundBtn.setAttribute(
      'aria-label',
      state.soundEnabled ? 'Mute sound effects' : 'Enable sound effects'
    );
  }

  function playTone(freq, duration = 0.06, type = 'sine', gainVal = 0.06, delay = 0) {
    if (!state.soundEnabled) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtx) audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended') audioCtx.resume();

      const now = audioCtx.currentTime + delay;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(gainVal, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.01);
    } catch {
      // Ignore audio errors
    }
  }

  function vibrate(pattern) {
    if (typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  }

  function createMarkSVG(player) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('aria-hidden', 'true');

    if (player === 'X') {
      svg.classList.add('mark-svg', 'mark-svg-x');
      const l1 = document.createElementNS(ns, 'line');
      l1.setAttribute('x1', '22');
      l1.setAttribute('y1', '22');
      l1.setAttribute('x2', '78');
      l1.setAttribute('y2', '78');
      l1.classList.add('x-line-1');

      const l2 = document.createElementNS(ns, 'line');
      l2.setAttribute('x1', '78');
      l2.setAttribute('y1', '22');
      l2.setAttribute('x2', '22');
      l2.setAttribute('y2', '78');
      l2.classList.add('x-line-2');

      svg.append(l1, l2);
    } else {
      svg.classList.add('mark-svg', 'mark-svg-o');
      const c = document.createElementNS(ns, 'circle');
      c.setAttribute('cx', '50');
      c.setAttribute('cy', '50');
      c.setAttribute('r', '30');
      svg.append(c);
    }

    return svg;
  }

  function checkWinner(board) {
    for (let i = 0; i < WIN_COMBOS.length; i++) {
      const [a, b, c] = WIN_COMBOS[i];
      if (board[a] && board[a] !== 'D' && board[a] === board[b] && board[a] === board[c]) {
        return { winner: board[a], comboIndex: i, combo: [a, b, c] };
      }
    }
    if (board.every((cell) => cell !== null)) {
      return { winner: 'D', comboIndex: -1, combo: [] };
    }
    return null;
  }

  function updateCellAria(cell, index, value) {
    const row = Math.floor(index / 3) + 1;
    const col = (index % 3) + 1;
    const stateLabel = value ? `marked ${value}` : 'empty';
    cell.setAttribute('aria-label', `Row ${row}, Column ${col}, ${stateLabel}`);
  }

  function buildSuperBoardDOM() {
    if (superMiniEls.length > 0) return;
    for (let b = 0; b < 9; b++) {
      const mini = document.createElement('div');
      mini.className = 'mini-board';
      mini.dataset.board = String(b);
      mini.setAttribute('role', 'group');
      mini.setAttribute('aria-label', `Mini-board ${b + 1}`);

      for (let c = 0; c < 9; c++) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mini-cell';
        btn.dataset.board = String(b);
        btn.dataset.cell = String(c);
        btn.setAttribute('aria-label', `Board ${b + 1}, cell ${c + 1}, empty`);
        btn.addEventListener('click', () => {
          if (state.variant !== 'super' || state.aiThinking || state.gameOver) return;
          makeSuperMove(b, c, state.currentPlayer);
        });
        mini.appendChild(btn);
        superCellEls[b].push(btn);
      }

      const overlay = document.createElement('div');
      overlay.className = 'mini-overlay';
      overlay.hidden = true;
      mini.appendChild(overlay);

      superMiniEls.push(mini);
      superOverlayEls.push(overlay);
      superBoardEl.appendChild(mini);
    }
  }

  function renderScoresAndLabels() {
    const bucket = getScoreBucket();
    scoreXEl.textContent = String(bucket.X);
    scoreOEl.textContent = String(bucket.O);
    scoreDrawEl.textContent = String(bucket.D);

    if (state.mode === 'ai') {
      labelXEl.textContent = 'You';
      labelOEl.textContent = 'AI';
      difficultyGroup.hidden = false;
    } else {
      labelXEl.textContent = 'P1';
      labelOEl.textContent = 'P2';
      difficultyGroup.hidden = true;
    }

    variantButtons.forEach((btn) => {
      const active = btn.dataset.variant === state.variant;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    modeButtons.forEach((btn) => {
      const active = btn.dataset.mode === state.mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    diffButtons.forEach((btn) => {
      const active = btn.dataset.diff === state.difficulty;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    classicBoardStage.hidden = state.variant !== 'classic';
    superBoardStage.hidden = state.variant !== 'super';

    adminScoreLabelX.textContent = state.mode === 'ai' ? 'You (X)' : 'Player 1 (X)';
    adminScoreLabelO.textContent = state.mode === 'ai' ? 'AI (O)' : 'Player 2 (O)';
    adminScoreValX.textContent = String(bucket.X);
    adminScoreValD.textContent = String(bucket.D);
    adminScoreValO.textContent = String(bucket.O);
  }

  function syncAdminUI() {
    adminBtn.hidden = !state.adminUnlocked;
    cheatBlunderEl.checked = state.cheats.aiBlunder;
    cheatOverwriteEl.checked = state.cheats.overwrite;

    if (state.variant === 'classic') {
      cells.forEach((cell, idx) => {
        if (!state.gameOver) {
          cell.disabled = !state.cheats.overwrite && state.board[idx] !== null;
        }
      });
    } else {
      renderSuperBoard();
    }
  }

  function updateStatusUI(result = null) {
    statusBanner.classList.remove('is-win-x', 'is-win-o');
    scoreCardX.classList.remove('is-turn');
    scoreCardO.classList.remove('is-turn');

    if (result) {
      if (result.winner === 'D') {
        statusText.textContent = "It's a draw!";
      } else if (state.mode === 'ai') {
        statusText.textContent = result.winner === 'X' ? 'You win!' : 'AI wins!';
        statusBanner.classList.add(result.winner === 'X' ? 'is-win-x' : 'is-win-o');
      } else {
        statusText.textContent = `Player ${result.winner === 'X' ? '1' : '2'} (${result.winner}) wins!`;
        statusBanner.classList.add(result.winner === 'X' ? 'is-win-x' : 'is-win-o');
      }
      return;
    }

    const freeNote =
      state.variant === 'super' && state.activeMiniBoard === null ? ' · Any board' : '';

    if (state.currentPlayer === 'X') {
      scoreCardX.classList.add('is-turn');
      statusText.textContent =
        (state.mode === 'ai' ? 'Your turn (X)' : 'Player 1 turn (X)') + freeNote;
    } else {
      scoreCardO.classList.add('is-turn');
      statusText.textContent =
        state.mode === 'ai' ? 'AI is thinking…' : `Player 2 turn (O)${freeNote}`;
    }
  }

  function showWinLine(lineEl, comboIndex, winner) {
    if (comboIndex < 0) return;
    const [x1, y1, x2, y2] = WIN_COORDS[comboIndex];
    lineEl.setAttribute('x1', String(x1));
    lineEl.setAttribute('y1', String(y1));
    lineEl.setAttribute('x2', String(x2));
    lineEl.setAttribute('y2', String(y2));
    lineEl.classList.remove('is-x', 'is-o');
    lineEl.classList.add(winner === 'X' ? 'is-x' : 'is-o');
    void lineEl.getBoundingClientRect();
    lineEl.classList.add('is-visible');
  }

  function hideWinLines() {
    winLine.classList.remove('is-visible', 'is-x', 'is-o');
    superWinLine.classList.remove('is-visible', 'is-x', 'is-o');
  }

  function renderClassicBoard() {
    cells.forEach((cell, idx) => {
      const val = state.board[idx];
      cell.innerHTML = '';
      if (val) {
        cell.appendChild(createMarkSVG(val));
      }
      cell.classList.remove('is-win', 'is-win-x', 'is-win-o', 'is-dimmed');
      cell.disabled = state.gameOver || (!state.cheats.overwrite && val !== null);
      updateCellAria(cell, idx, val);
    });
  }

  function renderSuperBoard() {
    buildSuperBoardDOM();
    for (let b = 0; b < 9; b++) {
      const miniEl = superMiniEls[b];
      const overlayEl = superOverlayEls[b];
      const macroVal = state.superMacro[b];
      const isPlayableBoard =
        !state.gameOver &&
        (state.cheats.overwrite ||
          (macroVal === null && (state.activeMiniBoard === null || state.activeMiniBoard === b)));

      miniEl.classList.remove(
        'is-active-target',
        'is-turn-o',
        'is-inactive',
        'is-won-x',
        'is-won-o',
        'is-won-d'
      );

      if (macroVal === 'X') miniEl.classList.add('is-won-x');
      else if (macroVal === 'O') miniEl.classList.add('is-won-o');
      else if (macroVal === 'D') miniEl.classList.add('is-won-d');

      if (!state.gameOver) {
        if (isPlayableBoard && macroVal === null) {
          miniEl.classList.add('is-active-target');
          if (state.currentPlayer === 'O') miniEl.classList.add('is-turn-o');
        } else if (!isPlayableBoard) {
          miniEl.classList.add('is-inactive');
        }
      }

      if (macroVal) {
        overlayEl.hidden = false;
        overlayEl.innerHTML = '';
        if (macroVal === 'D') {
          const span = document.createElement('span');
          span.className = 'mini-overlay-draw';
          span.textContent = '=';
          overlayEl.appendChild(span);
        } else {
          overlayEl.appendChild(createMarkSVG(macroVal));
        }
      } else {
        overlayEl.hidden = true;
        overlayEl.innerHTML = '';
      }

      for (let c = 0; c < 9; c++) {
        const val = state.superBoards[b][c];
        const cellBtn = superCellEls[b][c];
        const currentMark = cellBtn.dataset.mark || '';
        if (currentMark !== (val || '')) {
          cellBtn.innerHTML = '';
          if (val) cellBtn.appendChild(createMarkSVG(val));
          cellBtn.dataset.mark = val || '';
        }
        cellBtn.disabled =
          state.gameOver ||
          !isPlayableBoard ||
          (!state.cheats.overwrite && val !== null);
        cellBtn.setAttribute(
          'aria-label',
          `Board ${b + 1}, cell ${c + 1}, ${val ? `marked ${val}` : 'empty'}`
        );
      }
    }
  }

  function finishGame(result) {
    state.gameOver = true;
    state.aiThinking = false;

    const bucket = getScoreBucket();
    if (result.winner === 'D') {
      bucket.D += 1;
      playTone(300, 0.12, 'sine', 0.04);
      vibrate([12, 30, 12]);
    } else {
      bucket[result.winner] += 1;
      if (state.mode === 'ai' && result.winner === 'O') {
        playTone(260, 0.12, 'sawtooth', 0.035, 0);
        playTone(200, 0.18, 'sawtooth', 0.035, 0.1);
        vibrate([25, 40, 25]);
      } else {
        playTone(523.25, 0.1, 'triangle', 0.06, 0);
        playTone(659.25, 0.1, 'triangle', 0.06, 0.09);
        playTone(783.99, 0.18, 'triangle', 0.06, 0.18);
        vibrate([15, 35, 25]);
      }
    }

    if (state.variant === 'classic') {
      cells.forEach((cell) => {
        cell.disabled = true;
      });
      if (result.winner !== 'D') {
        const winSet = new Set(result.combo);
        cells.forEach((cell, idx) => {
          if (winSet.has(idx)) {
            cell.classList.add('is-win', result.winner === 'X' ? 'is-win-x' : 'is-win-o');
          } else {
            cell.classList.add('is-dimmed');
          }
        });
        showWinLine(winLine, result.comboIndex, result.winner);
      }
    } else {
      renderSuperBoard();
      if (result.winner !== 'D') {
        showWinLine(superWinLine, result.comboIndex, result.winner);
      }
    }

    saveState();
    renderScoresAndLabels();
    updateStatusUI(result);
  }

  // --- Classic Move & AI ---
  function makeMove(index, player) {
    if (state.gameOver) return false;
    const existing = state.board[index];
    if (existing !== null && !state.cheats.overwrite) return false;

    state.history.push({
      board: state.board.slice(),
      currentPlayer: state.currentPlayer
    });

    const nextMark = existing === player ? null : player;
    state.board[index] = nextMark;
    const cell = cells[index];
    cell.innerHTML = '';
    if (nextMark) cell.appendChild(createMarkSVG(nextMark));
    cell.disabled = !state.cheats.overwrite && nextMark !== null;
    updateCellAria(cell, index, nextMark);

    playTone(player === 'X' ? 480 : 380, 0.055, 'triangle', 0.05);
    vibrate(10);

    const result = checkWinner(state.board);
    if (result) {
      finishGame(result);
      return true;
    }

    state.currentPlayer = player === 'X' ? 'O' : 'X';
    updateStatusUI();

    if (state.mode === 'ai' && state.currentPlayer === 'O') {
      triggerAIMove();
    }
    return true;
  }

  function getEmptyIndices(board) {
    const empty = [];
    for (let i = 0; i < 9; i++) {
      if (board[i] === null) empty.push(i);
    }
    return empty;
  }

  function findWinningMove(board, player) {
    for (const [a, b, c] of WIN_COMBOS) {
      const vals = [board[a], board[b], board[c]];
      const countPlayer = vals.filter((v) => v === player).length;
      const countNull = vals.filter((v) => v === null).length;
      if (countPlayer === 2 && countNull === 1) {
        if (board[a] === null) return a;
        if (board[b] === null) return b;
        return c;
      }
    }
    return -1;
  }

  function minimax(board, depth, isMaximizing, alpha, beta) {
    const result = checkWinner(board);
    if (result) {
      if (result.winner === 'O') return 10 - depth;
      if (result.winner === 'X') return depth - 10;
      return 0;
    }

    if (isMaximizing) {
      let best = -Infinity;
      for (let i = 0; i < 9; i++) {
        if (board[i] === null) {
          board[i] = 'O';
          const score = minimax(board, depth + 1, false, alpha, beta);
          board[i] = null;
          best = Math.max(best, score);
          alpha = Math.max(alpha, best);
          if (beta <= alpha) break;
        }
      }
      return best;
    } else {
      let best = Infinity;
      for (let i = 0; i < 9; i++) {
        if (board[i] === null) {
          board[i] = 'X';
          const score = minimax(board, depth + 1, true, alpha, beta);
          board[i] = null;
          best = Math.min(best, score);
          beta = Math.min(beta, best);
          if (beta <= alpha) break;
        }
      }
      return best;
    }
  }

  function chooseBestClassicAIMove() {
    const empty = getEmptyIndices(state.board);
    if (empty.length === 0) return -1;

    if (state.cheats.aiBlunder) {
      let worstScore = Infinity;
      let worstMoves = [];
      const copy = state.board.slice();
      for (const idx of empty) {
        copy[idx] = 'O';
        const score = minimax(copy, 0, false, -Infinity, Infinity);
        copy[idx] = null;
        if (score < worstScore) {
          worstScore = score;
          worstMoves = [idx];
        } else if (score === worstScore) {
          worstMoves.push(idx);
        }
      }
      return worstMoves[Math.floor(Math.random() * worstMoves.length)];
    }

    if (state.difficulty === 'casual') {
      if (Math.random() < 0.35) {
        const win = findWinningMove(state.board, 'O');
        if (win !== -1) return win;
        const block = findWinningMove(state.board, 'X');
        if (block !== -1) return block;
      }
      return empty[Math.floor(Math.random() * empty.length)];
    }

    if (state.difficulty === 'smart') {
      const win = findWinningMove(state.board, 'O');
      if (win !== -1) return win;
      const block = findWinningMove(state.board, 'X');
      if (block !== -1) return block;
      if (state.board[4] === null && Math.random() < 0.75) return 4;
      const corners = [0, 2, 6, 8].filter((i) => state.board[i] === null);
      if (corners.length > 0 && Math.random() < 0.7) {
        return corners[Math.floor(Math.random() * corners.length)];
      }
      return empty[Math.floor(Math.random() * empty.length)];
    }

    if (empty.length === 9) {
      const openings = [0, 2, 4, 6, 8];
      return openings[Math.floor(Math.random() * openings.length)];
    }

    let bestScore = -Infinity;
    let bestMoves = [];
    const copy = state.board.slice();
    for (const idx of empty) {
      copy[idx] = 'O';
      const score = minimax(copy, 0, false, -Infinity, Infinity);
      copy[idx] = null;
      if (score > bestScore) {
        bestScore = score;
        bestMoves = [idx];
      } else if (score === bestScore) {
        bestMoves.push(idx);
      }
    }
    return bestMoves[Math.floor(Math.random() * bestMoves.length)];
  }

  // --- Super 9x9 Move & AI ---
  function getLegalSuperMoves() {
    const moves = [];
    const allowedBoards =
      state.activeMiniBoard !== null && state.superMacro[state.activeMiniBoard] === null
        ? [state.activeMiniBoard]
        : [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((b) => state.superMacro[b] === null);

    for (const b of allowedBoards) {
      for (let c = 0; c < 9; c++) {
        if (state.superBoards[b][c] === null) moves.push({ b, c });
      }
    }
    return moves;
  }

  function makeSuperMove(b, c, player) {
    if (state.gameOver) return false;
    const macroVal = state.superMacro[b];
    const existing = state.superBoards[b][c];

    if (!state.cheats.overwrite) {
      if (macroVal !== null) return false;
      if (state.activeMiniBoard !== null && state.activeMiniBoard !== b) return false;
      if (existing !== null) return false;
    }

    state.superHistory.push({
      boards: state.superBoards.map((arr) => arr.slice()),
      macro: state.superMacro.slice(),
      activeMiniBoard: state.activeMiniBoard,
      currentPlayer: state.currentPlayer
    });

    const nextMark = existing === player ? null : player;
    state.superBoards[b][c] = nextMark;

    // Recompute mini-board status
    const miniRes = checkWinner(state.superBoards[b]);
    state.superMacro[b] = miniRes ? miniRes.winner : null;

    playTone(player === 'X' ? 480 : 380, 0.05, 'triangle', 0.045);
    vibrate(10);

    const macroRes = checkWinner(state.superMacro);
    if (macroRes) {
      finishGame(macroRes);
      return true;
    }

    state.activeMiniBoard = state.superMacro[c] === null ? c : null;
    state.currentPlayer = player === 'X' ? 'O' : 'X';
    renderSuperBoard();
    updateStatusUI();

    if (state.mode === 'ai' && state.currentPlayer === 'O') {
      triggerAIMove();
    }
    return true;
  }

  function scoreSuperMove(b, c) {
    const mini = state.superBoards[b].slice();
    const macro = state.superMacro.slice();
    mini[c] = 'O';

    let score = 0;
    const miniRes = checkWinner(mini);
    if (miniRes && miniRes.winner === 'O') {
      macro[b] = 'O';
      score += 120;
      const macroRes = checkWinner(macro);
      if (macroRes && macroRes.winner === 'O') score += 5000;
      if (b === 4) score += 25;
      else if ([0, 2, 6, 8].includes(b)) score += 12;
    } else if (miniRes && miniRes.winner === 'D') {
      macro[b] = 'D';
      score += 5;
    }

    // Blocking opponent mini-board win
    const origMini = state.superBoards[b];
    if (findWinningMove(origMini, 'X') === c) {
      score += 75;
    }

    // Mini-board positional value
    if (c === 4) score += 12;
    else if ([0, 2, 6, 8].includes(c)) score += 6;

    // Penalty for sending opponent to free choice or a board they can win immediately
    if (macro[c] !== null) {
      score -= 35;
    } else if (findWinningMove(state.superBoards[c], 'X') !== -1) {
      score -= 60;
    }

    // Macro 2-in-a-row threat bonus
    for (const [x, y, z] of WIN_COMBOS) {
      const vals = [macro[x], macro[y], macro[z]];
      if (vals.filter((v) => v === 'O').length === 2 && vals.filter((v) => v === null).length === 1) {
        score += 45;
      }
      if (vals.filter((v) => v === 'X').length === 2 && vals.filter((v) => v === null).length === 1) {
        score -= 20;
      }
    }

    return score;
  }

  function chooseBestSuperAIMove() {
    const moves = getLegalSuperMoves();
    if (moves.length === 0) return null;

    if (state.difficulty === 'casual' && !state.cheats.aiBlunder) {
      return moves[Math.floor(Math.random() * moves.length)];
    }

    const scored = moves.map((m) => ({
      move: m,
      score: scoreSuperMove(m.b, m.c) + Math.random() * 2
    }));

    if (state.cheats.aiBlunder) {
      scored.sort((a, b) => a.score - b.score);
      return scored[0].move;
    }

    scored.sort((a, b) => b.score - a.score);
    return scored[0].move;
  }

  function triggerAIMove() {
    state.aiThinking = true;
    clearTimeout(aiTimerId);
    aiTimerId = setTimeout(() => {
      state.aiThinking = false;
      if (state.gameOver || state.mode !== 'ai' || state.currentPlayer !== 'O') return;
      if (state.variant === 'classic') {
        const move = chooseBestClassicAIMove();
        if (move !== -1) makeMove(move, 'O');
      } else {
        const move = chooseBestSuperAIMove();
        if (move) makeSuperMove(move.b, move.c, 'O');
      }
    }, state.variant === 'super' ? 320 : 280);
  }

  function startNewRound({ alternateStarter = true } = {}) {
    clearTimeout(aiTimerId);
    state.aiThinking = false;
    state.gameOver = false;

    if (alternateStarter) {
      state.startingPlayer = state.startingPlayer === 'X' ? 'O' : 'X';
    } else {
      state.startingPlayer = 'X';
    }
    state.currentPlayer = state.startingPlayer;

    hideWinLines();

    if (state.variant === 'classic') {
      state.board = Array(9).fill(null);
      state.history = [];
      renderClassicBoard();
    } else {
      state.superBoards = Array.from({ length: 9 }, () => Array(9).fill(null));
      state.superMacro = Array(9).fill(null);
      state.activeMiniBoard = null;
      state.superHistory = [];
      renderSuperBoard();
    }

    updateStatusUI();

    if (state.mode === 'ai' && state.currentPlayer === 'O') {
      triggerAIMove();
    }
  }

  // --- Admin Cheats ---
  function triggerInstantWin() {
    if (state.gameOver) return;
    clearTimeout(aiTimerId);
    state.aiThinking = false;
    const winner = state.mode === 'ai' ? 'X' : state.currentPlayer;

    const targetBoard = state.variant === 'classic' ? state.board : state.superMacro;
    let bestCombo = WIN_COMBOS[0];
    let bestComboIdx = 0;
    let bestScore = -999;

    WIN_COMBOS.forEach((combo, idx) => {
      const own = combo.filter((i) => targetBoard[i] === winner).length;
      const opp = combo.filter((i) => targetBoard[i] && targetBoard[i] !== winner).length;
      const score = own * 3 - opp;
      if (score > bestScore) {
        bestScore = score;
        bestCombo = combo;
        bestComboIdx = idx;
      }
    });

    if (state.variant === 'classic') {
      state.history.push({ board: state.board.slice(), currentPlayer: state.currentPlayer });
      bestCombo.forEach((idx) => {
        state.board[idx] = winner;
        const cell = cells[idx];
        cell.innerHTML = '';
        cell.appendChild(createMarkSVG(winner));
        updateCellAria(cell, idx, winner);
      });
    } else {
      state.superHistory.push({
        boards: state.superBoards.map((arr) => arr.slice()),
        macro: state.superMacro.slice(),
        activeMiniBoard: state.activeMiniBoard,
        currentPlayer: state.currentPlayer
      });
      bestCombo.forEach((b) => {
        state.superMacro[b] = winner;
        state.superBoards[b] = state.superBoards[b].map((v) => v || winner);
      });
    }

    finishGame({ winner, comboIndex: bestComboIdx, combo: bestCombo });
  }

  function undoLastMove() {
    clearTimeout(aiTimerId);
    state.aiThinking = false;

    if (state.variant === 'classic') {
      if (state.history.length === 0) return;
      if (state.gameOver) {
        const prev = checkWinner(state.board);
        const bucket = getScoreBucket();
        if (prev && bucket[prev.winner] > 0) bucket[prev.winner] -= 1;
        state.gameOver = false;
        saveState();
        renderScoresAndLabels();
      }
      let snap = state.history.pop();
      if (state.mode === 'ai' && snap.currentPlayer === 'O' && state.history.length > 0) {
        snap = state.history.pop();
      }
      state.board = snap.board;
      state.currentPlayer = snap.currentPlayer;
      hideWinLines();
      renderClassicBoard();
      updateStatusUI();
    } else {
      if (state.superHistory.length === 0) return;
      if (state.gameOver) {
        const prev = checkWinner(state.superMacro);
        const bucket = getScoreBucket();
        if (prev && bucket[prev.winner] > 0) bucket[prev.winner] -= 1;
        state.gameOver = false;
        saveState();
        renderScoresAndLabels();
      }
      let snap = state.superHistory.pop();
      if (state.mode === 'ai' && snap.currentPlayer === 'O' && state.superHistory.length > 0) {
        snap = state.superHistory.pop();
      }
      state.superBoards = snap.boards;
      state.superMacro = snap.macro;
      state.activeMiniBoard = snap.activeMiniBoard;
      state.currentPlayer = snap.currentPlayer;
      hideWinLines();
      renderSuperBoard();
      updateStatusUI();
    }
  }

  function unlockAdmin() {
    state.adminUnlocked = true;
    saveState();
    syncAdminUI();
    vibrate([20, 40, 20]);
    playTone(660, 0.08, 'triangle', 0.05);
    if (!adminDialog.open) {
      renderScoresAndLabels();
      adminDialog.showModal();
    }
  }

  // Secret Admin Unlock: 5 taps or 600ms long-press on title
  let titleTapCount = 0;
  let titleTapTimer = null;
  let titleHoldTimer = null;

  appTitle.addEventListener('click', () => {
    titleTapCount += 1;
    clearTimeout(titleTapTimer);
    titleTapTimer = setTimeout(() => {
      titleTapCount = 0;
    }, 1800);
    if (titleTapCount >= 5) {
      titleTapCount = 0;
      unlockAdmin();
    }
  });

  appTitle.addEventListener('pointerdown', () => {
    clearTimeout(titleHoldTimer);
    titleHoldTimer = setTimeout(() => {
      unlockAdmin();
    }, 600);
  });

  ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => {
    appTitle.addEventListener(ev, () => clearTimeout(titleHoldTimer));
  });

  adminBtn.addEventListener('click', () => {
    renderScoresAndLabels();
    syncAdminUI();
    adminDialog.showModal();
  });

  cheatBlunderEl.addEventListener('change', () => {
    state.cheats.aiBlunder = cheatBlunderEl.checked;
    saveState();
  });

  cheatOverwriteEl.addEventListener('change', () => {
    state.cheats.overwrite = cheatOverwriteEl.checked;
    saveState();
    syncAdminUI();
  });

  cheatWinBtn.addEventListener('click', () => {
    adminDialog.close();
    triggerInstantWin();
  });

  cheatUndoBtn.addEventListener('click', () => {
    undoLastMove();
  });

  stepperButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.scoreTarget;
      const delta = Number(btn.dataset.scoreDelta);
      const bucket = getScoreBucket();
      bucket[target] = Math.max(0, bucket[target] + delta);
      saveState();
      renderScoresAndLabels();
    });
  });

  cheatLockBtn.addEventListener('click', () => {
    state.adminUnlocked = false;
    state.cheats.aiBlunder = false;
    state.cheats.overwrite = false;
    saveState();
    syncAdminUI();
    adminDialog.close();
  });

  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    adminDialog.addEventListener('pointerdown', (e) => {
      pressedOutside = outside(e, adminDialog);
    });
    adminDialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && outside(e, adminDialog)) {
        adminDialog.close();
      }
    });
  }

  // Classic Board Events
  cells.forEach((cell) => {
    cell.addEventListener('click', () => {
      if (state.variant !== 'classic' || state.aiThinking || state.gameOver) return;
      const idx = Number(cell.dataset.index);
      makeMove(idx, state.currentPlayer);
    });

    cell.addEventListener('keydown', (e) => {
      const idx = Number(cell.dataset.index);
      const row = Math.floor(idx / 3);
      const col = idx % 3;
      let nextIdx = -1;
      if (e.key === 'ArrowRight') nextIdx = row * 3 + ((col + 1) % 3);
      else if (e.key === 'ArrowLeft') nextIdx = row * 3 + ((col + 2) % 3);
      else if (e.key === 'ArrowDown') nextIdx = ((row + 1) % 3) * 3 + col;
      else if (e.key === 'ArrowUp') nextIdx = ((row + 2) % 3) * 3 + col;
      if (nextIdx !== -1) {
        e.preventDefault();
        cells[nextIdx].focus();
      }
    });
  });

  variantButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextVar = btn.dataset.variant;
      if (nextVar === state.variant) return;
      state.variant = nextVar;
      saveState();
      renderScoresAndLabels();
      startNewRound({ alternateStarter: false });
    });
  });

  modeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextMode = btn.dataset.mode;
      if (nextMode === state.mode) return;
      state.mode = nextMode;
      saveState();
      renderScoresAndLabels();
      startNewRound({ alternateStarter: false });
    });
  });

  diffButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextDiff = btn.dataset.diff;
      if (nextDiff === state.difficulty) return;
      state.difficulty = nextDiff;
      saveState();
      renderScoresAndLabels();
      startNewRound({ alternateStarter: false });
    });
  });

  newRoundBtn.addEventListener('click', () => {
    playTone(540, 0.04, 'sine', 0.04);
    startNewRound({ alternateStarter: true });
  });

  resetScoresBtn.addEventListener('click', () => {
    state.scores[state.variant][state.mode] = { X: 0, O: 0, D: 0 };
    saveState();
    renderScoresAndLabels();
    startNewRound({ alternateStarter: false });
  });

  soundBtn.addEventListener('click', () => {
    state.soundEnabled = !state.soundEnabled;
    saveState();
    applySoundUI();
    if (state.soundEnabled) playTone(520, 0.05, 'sine', 0.05);
  });

  themeBtn.addEventListener('click', () => {
    const currentEffective = getEffectiveTheme();
    state.theme = currentEffective === 'dark' ? 'light' : 'dark';
    saveState();
    applyTheme();
  });

  colorSchemeMedia.addEventListener('change', () => {
    if (state.theme === 'system') applyTheme();
  });

  // PWA Install Prompt
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    installBtn.hidden = false;
  });

  installBtn.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    installBtn.hidden = true;
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    installBtn.hidden = true;
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  // Init
  loadPersistedState();
  applyTheme();
  applySoundUI();
  renderScoresAndLabels();
  syncAdminUI();
  startNewRound({ alternateStarter: false });
})();
