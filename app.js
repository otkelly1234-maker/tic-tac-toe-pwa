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

  // Center coordinates in 300x300 viewBox (each cell center is 50, 150, 250)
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

  const STORAGE_KEY = 'ttt_pwa_state_v1';

  const state = {
    board: Array(9).fill(null),
    mode: 'ai', // 'ai' | 'pvp'
    difficulty: 'smart', // 'casual' | 'smart' | 'unbeatable'
    startingPlayer: 'X',
    currentPlayer: 'X',
    gameOver: false,
    aiThinking: false,
    soundEnabled: true,
    theme: 'system', // 'system' | 'light' | 'dark'
    scores: {
      ai: { X: 0, O: 0, D: 0 },
      pvp: { X: 0, O: 0, D: 0 }
    }
  };

  let deferredInstallPrompt = null;
  let aiTimerId = null;
  let audioCtx = null;

  // DOM refs
  const cells = Array.from(document.querySelectorAll('.cell'));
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
  const winLine = document.getElementById('win-line');
  const newRoundBtn = document.getElementById('new-round-btn');
  const resetScoresBtn = document.getElementById('reset-scores-btn');
  const soundBtn = document.getElementById('sound-btn');
  const themeBtn = document.getElementById('theme-btn');
  const installBtn = document.getElementById('install-btn');
  const modeButtons = Array.from(document.querySelectorAll('[data-mode]'));
  const diffButtons = Array.from(document.querySelectorAll('[data-diff]'));

  const colorSchemeMedia = window.matchMedia('(prefers-color-scheme: dark)');

  function loadPersistedState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved.mode === 'ai' || saved.mode === 'pvp') state.mode = saved.mode;
      if (['casual', 'smart', 'unbeatable'].includes(saved.difficulty)) {
        state.difficulty = saved.difficulty;
      }
      if (typeof saved.soundEnabled === 'boolean') state.soundEnabled = saved.soundEnabled;
      if (['system', 'light', 'dark'].includes(saved.theme)) state.theme = saved.theme;
      if (saved.scores?.ai && saved.scores?.pvp) {
        state.scores = saved.scores;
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
          mode: state.mode,
          difficulty: state.difficulty,
          soundEnabled: state.soundEnabled,
          theme: state.theme,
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
      if (board[a] && board[a] === board[b] && board[a] === board[c]) {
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

  function renderScoresAndLabels() {
    const bucket = state.scores[state.mode];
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

    if (state.currentPlayer === 'X') {
      scoreCardX.classList.add('is-turn');
      statusText.textContent = state.mode === 'ai' ? 'Your turn (X)' : 'Player 1 turn (X)';
    } else {
      scoreCardO.classList.add('is-turn');
      statusText.textContent = state.mode === 'ai' ? 'AI is thinking…' : 'Player 2 turn (O)';
    }
  }

  function showWinLine(comboIndex, winner) {
    if (comboIndex < 0) return;
    const [x1, y1, x2, y2] = WIN_COORDS[comboIndex];
    winLine.setAttribute('x1', String(x1));
    winLine.setAttribute('y1', String(y1));
    winLine.setAttribute('x2', String(x2));
    winLine.setAttribute('y2', String(y2));
    winLine.classList.remove('is-x', 'is-o');
    winLine.classList.add(winner === 'X' ? 'is-x' : 'is-o');
    // Force reflow so transition replays cleanly
    void winLine.getBoundingClientRect();
    winLine.classList.add('is-visible');
  }

  function hideWinLine() {
    winLine.classList.remove('is-visible', 'is-x', 'is-o');
  }

  function makeMove(index, player) {
    if (state.gameOver || state.board[index] !== null) return false;

    state.board[index] = player;
    const cell = cells[index];
    cell.innerHTML = '';
    cell.appendChild(createMarkSVG(player));
    cell.disabled = true;
    updateCellAria(cell, index, player);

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

  function finishGame(result) {
    state.gameOver = true;
    state.aiThinking = false;

    cells.forEach((cell) => {
      cell.disabled = true;
    });

    if (result.winner === 'D') {
      state.scores[state.mode].D += 1;
      playTone(300, 0.12, 'sine', 0.04);
      vibrate([12, 30, 12]);
    } else {
      state.scores[state.mode][result.winner] += 1;
      const winSet = new Set(result.combo);
      cells.forEach((cell, idx) => {
        if (winSet.has(idx)) {
          cell.classList.add('is-win', result.winner === 'X' ? 'is-win-x' : 'is-win-o');
        } else {
          cell.classList.add('is-dimmed');
        }
      });
      showWinLine(result.comboIndex, result.winner);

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

    saveState();
    renderScoresAndLabels();
    updateStatusUI(result);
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

  function chooseBestAIMove() {
    const empty = getEmptyIndices(state.board);
    if (empty.length === 0) return -1;

    if (state.difficulty === 'casual') {
      // 35% chance to take an immediate win/block, otherwise random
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

    // Unbeatable: Minimax with randomized tie-breaking so games feel varied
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

  function triggerAIMove() {
    state.aiThinking = true;
    clearTimeout(aiTimerId);
    aiTimerId = setTimeout(() => {
      state.aiThinking = false;
      if (state.gameOver || state.mode !== 'ai' || state.currentPlayer !== 'O') return;
      const move = chooseBestAIMove();
      if (move !== -1) {
        makeMove(move, 'O');
      }
    }, 280);
  }

  function startNewRound({ alternateStarter = true } = {}) {
    clearTimeout(aiTimerId);
    state.aiThinking = false;
    state.gameOver = false;
    state.board = Array(9).fill(null);

    if (alternateStarter) {
      state.startingPlayer = state.startingPlayer === 'X' ? 'O' : 'X';
    } else {
      state.startingPlayer = 'X';
    }
    state.currentPlayer = state.startingPlayer;

    hideWinLine();
    cells.forEach((cell, idx) => {
      cell.innerHTML = '';
      cell.disabled = false;
      cell.classList.remove('is-win', 'is-win-x', 'is-win-o', 'is-dimmed');
      updateCellAria(cell, idx, null);
    });

    updateStatusUI();

    if (state.mode === 'ai' && state.currentPlayer === 'O') {
      triggerAIMove();
    }
  }

  // Event Listeners
  cells.forEach((cell) => {
    cell.addEventListener('click', () => {
      if (state.aiThinking || state.gameOver) return;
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
    state.scores[state.mode] = { X: 0, O: 0, D: 0 };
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
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Ignore registration errors in unsupported contexts
      });
    });
  }

  // Init
  loadPersistedState();
  applyTheme();
  applySoundUI();
  renderScoresAndLabels();
  startNewRound({ alternateStarter: false });
})();
