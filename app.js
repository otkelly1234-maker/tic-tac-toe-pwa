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

  const VALID_VARIANTS = ['classic', 'infinity', 'super'];
  const CELL_ORDER_3X3 = [4, 0, 2, 6, 8, 1, 3, 5, 7];
  const MINI_WEIGHTS = [1.2, 1.0, 1.2, 1.0, 1.45, 1.0, 1.2, 1.0, 1.2];
  const CELL_BONUS = [3, 1, 3, 1, 7, 1, 3, 1, 3];

  const STORAGE_KEY = 'ttt_pwa_state_v3';
  const LEGACY_V2_KEY = 'ttt_pwa_state_v2';
  const LEGACY_V1_KEY = 'ttt_pwa_state_v1';

  function createEmptyScores() {
    return {
      classic: { ai: { X: 0, O: 0, D: 0 }, pvp: { X: 0, O: 0, D: 0 } },
      infinity: { ai: { X: 0, O: 0, D: 0 }, pvp: { X: 0, O: 0, D: 0 } },
      super: { ai: { X: 0, O: 0, D: 0 }, pvp: { X: 0, O: 0, D: 0 } }
    };
  }

  function createEmptyStreaks() {
    return {
      classic: { ai: { owner: null, count: 0 }, pvp: { owner: null, count: 0 } },
      infinity: { ai: { owner: null, count: 0 }, pvp: { owner: null, count: 0 } },
      super: { ai: { owner: null, count: 0 }, pvp: { owner: null, count: 0 } }
    };
  }

  const state = {
    variant: 'classic', // 'classic' | 'infinity' | 'super'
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
    // Classic & Infinity 3x3
    board: Array(9).fill(null),
    moveQueues: { X: [], O: [] },
    lastMoveIndex: null,
    history: [],
    // Super 9x9
    superBoards: Array.from({ length: 9 }, () => Array(9).fill(null)),
    superMacro: Array(9).fill(null), // null | 'X' | 'O' | 'D'
    activeMiniBoard: null, // null = free choice, or 0..8
    lastSuperMove: null, // null | { b, c }
    superHistory: [],
    // Scores & Win Streaks
    scores: createEmptyScores(),
    streaks: createEmptyStreaks(),
    lastCompletedMeta: null
  };

  let deferredInstallPrompt = null;
  let aiTimerId = null;
  let audioCtx = null;
  let waitingWorker = null;
  let refreshingForUpdate = false;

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
  const streakBadge = document.getElementById('streak-badge');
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
  const helpBtn = document.getElementById('help-btn');
  const helpDialog = document.getElementById('help-dialog');
  const soundBtn = document.getElementById('sound-btn');
  const themeBtn = document.getElementById('theme-btn');
  const installBtn = document.getElementById('install-btn');
  const updateToast = document.getElementById('update-toast');
  const updateReloadBtn = document.getElementById('update-reload-btn');
  const variantButtons = Array.from(document.querySelectorAll('button[data-variant]'));
  const modeButtons = Array.from(document.querySelectorAll('button[data-mode]'));
  const diffButtons = Array.from(document.querySelectorAll('button[data-diff]'));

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

  function is3x3Variant() {
    return state.variant === 'classic' || state.variant === 'infinity';
  }

  function getScoreBucket() {
    return state.scores[state.variant][state.mode];
  }

  function getStreakBucket() {
    return state.streaks[state.variant][state.mode];
  }

  function sanitizeScoreEntry(entry) {
    return {
      X: Math.max(0, Number(entry?.X) || 0),
      O: Math.max(0, Number(entry?.O) || 0),
      D: Math.max(0, Number(entry?.D) || 0)
    };
  }

  function sanitizeStreakEntry(entry) {
    const owner = entry?.owner === 'X' || entry?.owner === 'O' ? entry.owner : null;
    const count = owner ? Math.max(0, Number(entry?.count) || 0) : 0;
    return { owner: count > 0 ? owner : null, count };
  }

  function loadPersistedState() {
    try {
      const raw =
        localStorage.getItem(STORAGE_KEY) ||
        localStorage.getItem(LEGACY_V2_KEY) ||
        localStorage.getItem(LEGACY_V1_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);

      if (VALID_VARIANTS.includes(saved.variant)) state.variant = saved.variant;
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

      if (saved.scores && typeof saved.scores === 'object') {
        if (saved.scores.classic || saved.scores.infinity || saved.scores.super) {
          for (const v of VALID_VARIANTS) {
            if (saved.scores[v]) {
              state.scores[v].ai = sanitizeScoreEntry(saved.scores[v].ai);
              state.scores[v].pvp = sanitizeScoreEntry(saved.scores[v].pvp);
            }
          }
        } else if (saved.scores.ai || saved.scores.pvp) {
          // Migrate v1 scores
          state.scores.classic.ai = sanitizeScoreEntry(saved.scores.ai);
          state.scores.classic.pvp = sanitizeScoreEntry(saved.scores.pvp);
        }
      }

      if (saved.streaks && typeof saved.streaks === 'object') {
        for (const v of VALID_VARIANTS) {
          if (saved.streaks[v]) {
            state.streaks[v].ai = sanitizeStreakEntry(saved.streaks[v].ai);
            state.streaks[v].pvp = sanitizeStreakEntry(saved.streaks[v].pvp);
          }
        }
      }
    } catch {
      // Ignore storage errors
    }
  }

  function applyVariantFromURL() {
    try {
      const params = new URLSearchParams(window.location.search);
      const urlVariant = params.get('variant');
      if (VALID_VARIANTS.includes(urlVariant)) {
        state.variant = urlVariant;
      }
    } catch {
      // Ignore URL parsing errors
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
          scores: state.scores,
          streaks: state.streaks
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
    const isDark = effective === 'dark';
    sunIcon.toggleAttribute('hidden', !isDark);
    moonIcon.toggleAttribute('hidden', isDark);
    themeBtn.setAttribute(
      'aria-label',
      isDark ? 'Switch to light theme' : 'Switch to dark theme'
    );
  }

  function applySoundUI() {
    const onIcon = soundBtn.querySelector('.icon-sound-on');
    const offIcon = soundBtn.querySelector('.icon-sound-off');
    onIcon.toggleAttribute('hidden', !state.soundEnabled);
    offIcon.toggleAttribute('hidden', state.soundEnabled);
    soundBtn.setAttribute('aria-pressed', String(state.soundEnabled));
    soundBtn.setAttribute(
      'aria-label',
      state.soundEnabled ? 'Mute sound effects' : 'Enable sound effects'
    );
    window.TTTFX?.setSoundEnabled?.(state.soundEnabled);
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

  function getPlayerColor(player) {
    const prop = player === 'X' ? '--x-color' : '--o-color';
    const val = getComputedStyle(document.documentElement).getPropertyValue(prop).trim();
    if (val) return val;
    return player === 'X' ? '#dc2626' : '#0d9488';
  }

  function fxPlayMove(player, el) {
    if (typeof window.TTTFX?.playMove === 'function') {
      window.TTTFX.playMove(player);
    } else {
      playTone(player === 'X' ? 480 : 380, 0.055, 'triangle', 0.05);
      vibrate(10);
    }
    if (el) {
      window.TTTFX?.sparkElement?.(el, getPlayerColor(player));
    }
  }

  function fxPlayVanish() {
    if (typeof window.TTTFX?.playVanish === 'function') {
      window.TTTFX.playVanish();
    } else {
      playTone(280, 0.07, 'sine', 0.035);
    }
  }

  function fxPlayMiniWin(player, miniEl) {
    if (typeof window.TTTFX?.playMiniWin === 'function') {
      window.TTTFX.playMiniWin(player);
    } else {
      playTone(player === 'X' ? 587 : 494, 0.09, 'triangle', 0.05);
      vibrate(16);
    }
    if (miniEl) {
      window.TTTFX?.sparkElement?.(miniEl, getPlayerColor(player));
    }
  }

  function fxPlayWin(winner) {
    if (typeof window.TTTFX?.playWin === 'function') {
      window.TTTFX.playWin();
    } else {
      playTone(523.25, 0.1, 'triangle', 0.06, 0);
      playTone(659.25, 0.1, 'triangle', 0.06, 0.09);
      playTone(783.99, 0.18, 'triangle', 0.06, 0.18);
      vibrate([15, 35, 25]);
    }
    window.TTTFX?.burstWin?.(getPlayerColor(winner));
  }

  function fxPlayLose() {
    if (typeof window.TTTFX?.playLose === 'function') {
      window.TTTFX.playLose();
    } else {
      playTone(260, 0.12, 'sawtooth', 0.035, 0);
      playTone(200, 0.18, 'sawtooth', 0.035, 0.1);
      vibrate([25, 40, 25]);
    }
  }

  function fxPlayDraw() {
    if (typeof window.TTTFX?.playDraw === 'function') {
      window.TTTFX.playDraw();
    } else {
      playTone(300, 0.12, 'sine', 0.04);
      vibrate([12, 30, 12]);
    }
  }

  function fxPlayAdmin() {
    if (typeof window.TTTFX?.playAdmin === 'function') {
      window.TTTFX.playAdmin();
    } else {
      playTone(660, 0.08, 'triangle', 0.05);
      vibrate([20, 40, 20]);
    }
  }

  function fxPlayTap() {
    if (typeof window.TTTFX?.playTap === 'function') {
      window.TTTFX.playTap();
    } else {
      playTone(540, 0.04, 'sine', 0.04);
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

  function checkWinner(board, allowDraw = true) {
    for (let i = 0; i < WIN_COMBOS.length; i++) {
      const [a, b, c] = WIN_COMBOS[i];
      if (board[a] && board[a] !== 'D' && board[a] === board[b] && board[a] === board[c]) {
        return { winner: board[a], comboIndex: i, combo: [a, b, c] };
      }
    }
    if (allowDraw && board.every((cell) => cell !== null)) {
      return { winner: 'D', comboIndex: -1, combo: [] };
    }
    return null;
  }

  function evalMiniStatus(mini) {
    for (let i = 0; i < 8; i++) {
      const c = WIN_COMBOS[i];
      const a = mini[c[0]];
      if (a && a !== 'D' && a === mini[c[1]] && a === mini[c[2]]) {
        return a;
      }
    }
    for (let i = 0; i < 9; i++) {
      if (mini[i] === null) return null;
    }
    return 'D';
  }

  function checkWinOnly(board) {
    for (let i = 0; i < 8; i++) {
      const c = WIN_COMBOS[i];
      const a = board[c[0]];
      if (a && a === board[c[1]] && a === board[c[2]]) {
        return a;
      }
    }
    return null;
  }

  function getFadingIndex() {
    if (state.variant !== 'infinity' || state.gameOver) return -1;
    const queue = state.moveQueues[state.currentPlayer];
    return queue.length >= 3 ? queue[0] : -1;
  }

  function updateCellAria(cell, index, value, isFading = false) {
    const row = Math.floor(index / 3) + 1;
    const col = (index % 3) + 1;
    let stateLabel = value ? `marked ${value}` : 'empty';
    if (value && isFading) {
      stateLabel += ', fading next';
    }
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

  function renderStreakBadge() {
    if (!streakBadge) return;
    const streak = getStreakBucket();
    streakBadge.classList.remove('is-x', 'is-o');
    if (streak.count >= 2 && streak.owner) {
      streakBadge.hidden = false;
      streakBadge.classList.add(streak.owner === 'X' ? 'is-x' : 'is-o');
      if (state.mode === 'ai') {
        streakBadge.textContent = `🔥 ${streak.count}`;
        streakBadge.setAttribute('aria-label', `${streak.count} win streak`);
        streakBadge.setAttribute('title', `${streak.count} win streak`);
      } else {
        const playerNum = streak.owner === 'X' ? '1' : '2';
        streakBadge.textContent = `🔥 ${streak.owner}·${streak.count}`;
        streakBadge.setAttribute('aria-label', `Player ${playerNum} ${streak.count} win streak`);
        streakBadge.setAttribute('title', `Player ${playerNum} ${streak.count} win streak`);
      }
    } else {
      streakBadge.hidden = true;
      streakBadge.textContent = '';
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

    classicBoardStage.hidden = !is3x3Variant();
    classicBoardStage.dataset.variant = state.variant;
    superBoardStage.hidden = state.variant !== 'super';

    adminScoreLabelX.textContent = state.mode === 'ai' ? 'You (X)' : 'Player 1 (X)';
    adminScoreLabelO.textContent = state.mode === 'ai' ? 'AI (O)' : 'Player 2 (O)';
    adminScoreValX.textContent = String(bucket.X);
    adminScoreValD.textContent = String(bucket.D);
    adminScoreValO.textContent = String(bucket.O);

    renderStreakBadge();
  }

  function syncAdminUI() {
    adminBtn.hidden = !state.adminUnlocked;
    cheatBlunderEl.checked = state.cheats.aiBlunder;
    cheatOverwriteEl.checked = state.cheats.overwrite;

    if (is3x3Variant()) {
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

  function renderClassicBoard({ forceResetMarks = false } = {}) {
    const fadingIdx = getFadingIndex();
    cells.forEach((cell, idx) => {
      const val = state.board[idx];
      const prevMark = cell.dataset.mark || '';
      const nextMark = val || '';

      if (forceResetMarks || prevMark !== nextMark) {
        cell.innerHTML = '';
        if (val) {
          cell.appendChild(createMarkSVG(val));
        }
        cell.dataset.mark = nextMark;
      }

      const isFading = idx === fadingIdx && val !== null;
      const isLastMove = idx === state.lastMoveIndex && val !== null;

      cell.classList.remove('is-win', 'is-win-x', 'is-win-o', 'is-dimmed');
      cell.classList.toggle('is-fading', isFading);
      cell.classList.toggle('is-last-move', isLastMove);
      cell.disabled = state.gameOver || (!state.cheats.overwrite && val !== null);
      updateCellAria(cell, idx, val, isFading);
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

      const prevOverlay = overlayEl.dataset.macro || '';
      const nextOverlay = macroVal || '';
      if (prevOverlay !== nextOverlay) {
        overlayEl.dataset.macro = nextOverlay;
        overlayEl.innerHTML = '';
        if (macroVal) {
          overlayEl.hidden = false;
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
        }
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
        const isLast = Boolean(
          state.lastSuperMove &&
            state.lastSuperMove.b === b &&
            state.lastSuperMove.c === c &&
            val !== null
        );
        cellBtn.classList.toggle('is-last-move', isLast);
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

  function updateStreakOnFinish(winner) {
    const streak = getStreakBucket();
    state.lastCompletedMeta = {
      variant: state.variant,
      mode: state.mode,
      winner,
      prevStreak: { owner: streak.owner, count: streak.count }
    };

    if (winner === 'D') {
      streak.owner = null;
      streak.count = 0;
      return;
    }

    if (state.mode === 'ai') {
      if (winner === 'X') {
        streak.owner = 'X';
        streak.count += 1;
      } else {
        streak.owner = null;
        streak.count = 0;
      }
    } else if (streak.owner === winner) {
      streak.count += 1;
    } else {
      streak.owner = winner;
      streak.count = 1;
    }
  }

  function finishGame(result) {
    state.gameOver = true;
    state.aiThinking = false;

    const bucket = getScoreBucket();
    updateStreakOnFinish(result.winner);

    if (result.winner === 'D') {
      bucket.D += 1;
      fxPlayDraw();
    } else {
      bucket[result.winner] += 1;
      if (state.mode === 'ai' && result.winner === 'O') {
        fxPlayLose();
      } else {
        fxPlayWin(result.winner);
      }
    }

    if (is3x3Variant()) {
      renderClassicBoard();
      if (result.winner !== 'D') {
        const winSet = new Set(result.combo);
        cells.forEach((cell, idx) => {
          cell.disabled = true;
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

  // --- Classic & Infinity 3x3 Move ---
  function removeFromQueue(queue, idx) {
    const pos = queue.indexOf(idx);
    if (pos !== -1) queue.splice(pos, 1);
  }

  function makeMove(index, player) {
    if (state.gameOver) return false;
    const existing = state.board[index];
    if (existing !== null && !state.cheats.overwrite) return false;

    state.history.push({
      board: state.board.slice(),
      moveQueues: {
        X: state.moveQueues.X.slice(),
        O: state.moveQueues.O.slice()
      },
      lastMoveIndex: state.lastMoveIndex,
      currentPlayer: state.currentPlayer
    });

    const opponent = player === 'X' ? 'O' : 'X';
    let vanished = false;

    if (existing === player) {
      // Overwrite cheat: tapping own mark clears it
      state.board[index] = null;
      removeFromQueue(state.moveQueues[player], index);
      state.lastMoveIndex = null;
      fxPlayTap();
    } else {
      if (existing === opponent) {
        // Overwrite cheat: steal opponent's mark
        removeFromQueue(state.moveQueues[opponent], index);
      }
      if (state.variant === 'infinity' && state.moveQueues[player].length >= 3) {
        const vanishedIdx = state.moveQueues[player].shift();
        state.board[vanishedIdx] = null;
        vanished = true;
      }
      state.board[index] = player;
      state.moveQueues[player].push(index);
      state.lastMoveIndex = index;

      fxPlayMove(player, cells[index]);
      if (vanished) fxPlayVanish();
    }

    const result = checkWinner(state.board, state.variant !== 'infinity');
    if (result) {
      finishGame(result);
      return true;
    }

    state.currentPlayer = opponent;
    renderClassicBoard();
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

  // --- Classic 3x3 AI ---
  function minimax(board, depth, isMaximizing, alpha, beta) {
    const result = checkWinner(board, true);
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

  // --- Infinity 3x3 Decay-Aware AI ---
  function findInfinityWinningMove(board, queue, player) {
    const fading = queue.length >= 3 ? queue[0] : -1;
    for (let i = 0; i < 9; i++) {
      if (board[i] !== null) continue;
      if (fading !== -1) board[fading] = null;
      board[i] = player;
      const won = checkWinOnly(board) === player;
      board[i] = null;
      if (fading !== -1) board[fading] = player;
      if (won) return i;
    }
    return -1;
  }

  function evaluateInfinityPosition(board, qX, qO, turn) {
    const fadingO = qO.length >= 3 ? qO[0] : -1;
    const fadingX = qX.length >= 3 ? qX[0] : -1;
    let score = 0;

    for (let i = 0; i < 8; i++) {
      const [a, b, c] = WIN_COMBOS[i];
      let oCount = 0;
      let xCount = 0;
      let oHasFading = false;
      let xHasFading = false;

      if (board[a] === 'O') { oCount++; if (a === fadingO) oHasFading = true; }
      else if (board[a] === 'X') { xCount++; if (a === fadingX) xHasFading = true; }

      if (board[b] === 'O') { oCount++; if (b === fadingO) oHasFading = true; }
      else if (board[b] === 'X') { xCount++; if (b === fadingX) xHasFading = true; }

      if (board[c] === 'O') { oCount++; if (c === fadingO) oHasFading = true; }
      else if (board[c] === 'X') { xCount++; if (c === fadingX) xHasFading = true; }

      if (oCount === 2 && xCount === 0 && !oHasFading) {
        score += turn === 'O' ? 45 : 22;
      } else if (xCount === 2 && oCount === 0 && !xHasFading) {
        score -= turn === 'X' ? 45 : 22;
      } else if (oCount === 1 && xCount === 0 && !oHasFading) {
        score += 4;
      } else if (xCount === 1 && oCount === 0 && !xHasFading) {
        score -= 4;
      }
    }

    // Weight newer marks slightly higher than expiring ones
    for (let i = 0; i < qO.length; i++) {
      const idx = qO[i];
      const ageFactor = i + 1;
      score += (idx === 4 ? 4 : CELL_BONUS[idx]) * ageFactor;
    }
    for (let i = 0; i < qX.length; i++) {
      const idx = qX[i];
      const ageFactor = i + 1;
      score -= (idx === 4 ? 4 : CELL_BONUS[idx]) * ageFactor;
    }

    return score;
  }

  function searchInfinityBestMove(maxDepth, timeBudgetMs, pickWorst = false) {
    const board = state.board.slice();
    const qX = state.moveQueues.X.slice();
    const qO = state.moveQueues.O.slice();
    const empty = CELL_ORDER_3X3.filter((i) => board[i] === null);
    if (empty.length === 0) return -1;

    // Immediate win check (unless blunder mode)
    if (!pickWorst) {
      const immediateWin = findInfinityWinningMove(board, qO, 'O');
      if (immediateWin !== -1) return immediateWin;
    }

    const deadline = performance.now() + timeBudgetMs;
    let nodes = 0;
    let timedOut = false;
    const pathSet = new Set();

    function alphaBeta(depth, isMax, alpha, beta) {
      if ((++nodes & 127) === 0 && performance.now() >= deadline) {
        timedOut = true;
        return 0;
      }

      const winner = checkWinOnly(board);
      if (winner === 'O') return 1000 + depth;
      if (winner === 'X') return -1000 - depth;
      if (depth <= 0) {
        return evaluateInfinityPosition(board, qX, qO, isMax ? 'O' : 'X');
      }

      const key = `${qX.join('')}|${qO.join('')}|${isMax ? 'O' : 'X'}`;
      if (pathSet.has(key)) return 0;
      pathSet.add(key);

      const player = isMax ? 'O' : 'X';
      const queue = isMax ? qO : qX;
      let best = isMax ? -Infinity : Infinity;

      for (let m = 0; m < 9; m++) {
        const idx = CELL_ORDER_3X3[m];
        if (board[idx] !== null) continue;

        let removed = -1;
        if (queue.length >= 3) {
          removed = queue.shift();
          board[removed] = null;
        }
        board[idx] = player;
        queue.push(idx);

        const score = alphaBeta(depth - 1, !isMax, alpha, beta);

        queue.pop();
        board[idx] = null;
        if (removed !== -1) {
          queue.unshift(removed);
          board[removed] = player;
        }

        if (timedOut) break;

        if (isMax) {
          if (score > best) best = score;
          if (best > alpha) alpha = best;
        } else {
          if (score < best) best = score;
          if (best < beta) beta = best;
        }
        if (beta <= alpha) break;
      }

      pathSet.delete(key);
      return best;
    }

    let bestMove = empty[0];
    const startDepth = pickWorst ? Math.min(3, maxDepth) : 2;
    const endDepth = pickWorst ? Math.min(3, maxDepth) : maxDepth;

    for (let d = startDepth; d <= endDepth; d++) {
      timedOut = false;
      let iterBestScore = pickWorst ? Infinity : -Infinity;
      let iterBestMoves = [];

      // Try previous best move first for tighter alpha-beta cutoffs
      const ordered = empty.slice();
      const prevIdx = ordered.indexOf(bestMove);
      if (prevIdx > 0) {
        ordered.splice(prevIdx, 1);
        ordered.unshift(bestMove);
      }

      for (const idx of ordered) {
        let removed = -1;
        if (qO.length >= 3) {
          removed = qO.shift();
          board[removed] = null;
        }
        board[idx] = 'O';
        qO.push(idx);

        const score = alphaBeta(d - 1, false, -Infinity, Infinity);

        qO.pop();
        board[idx] = null;
        if (removed !== -1) {
          qO.unshift(removed);
          board[removed] = 'O';
        }

        if (timedOut) break;

        if (pickWorst) {
          if (score < iterBestScore) {
            iterBestScore = score;
            iterBestMoves = [idx];
          } else if (score === iterBestScore) {
            iterBestMoves.push(idx);
          }
        } else {
          if (score > iterBestScore) {
            iterBestScore = score;
            iterBestMoves = [idx];
          } else if (score === iterBestScore) {
            iterBestMoves.push(idx);
          }
        }
      }

      if (!timedOut && iterBestMoves.length > 0) {
        bestMove = iterBestMoves[Math.floor(Math.random() * iterBestMoves.length)];
        if (!pickWorst && iterBestScore >= 900) break;
      } else {
        break;
      }
    }

    return bestMove;
  }

  function chooseBestInfinityAIMove() {
    const empty = getEmptyIndices(state.board);
    if (empty.length === 0) return -1;

    if (state.cheats.aiBlunder) {
      return searchInfinityBestMove(3, 18, true);
    }

    if (state.difficulty === 'casual') {
      if (Math.random() < 0.35) {
        const win = findInfinityWinningMove(state.board.slice(), state.moveQueues.O.slice(), 'O');
        if (win !== -1) return win;
        const block = findInfinityWinningMove(state.board.slice(), state.moveQueues.X.slice(), 'X');
        if (block !== -1) return block;
      }
      return empty[Math.floor(Math.random() * empty.length)];
    }

    if (state.difficulty === 'smart') {
      const win = findInfinityWinningMove(state.board.slice(), state.moveQueues.O.slice(), 'O');
      if (win !== -1) return win;
      const block = findInfinityWinningMove(state.board.slice(), state.moveQueues.X.slice(), 'X');
      if (block !== -1) return block;
      if (empty.length === 9) {
        const openings = [4, 0, 2, 6, 8];
        return openings[Math.floor(Math.random() * openings.length)];
      }
      return searchInfinityBestMove(2, 12, false);
    }

    // Unbeatable: decay-aware iterative-deepening alpha-beta (up to 7 ply, 25ms cap)
    if (empty.length === 9) {
      const openings = [4, 4, 0, 2, 6, 8];
      return openings[Math.floor(Math.random() * openings.length)];
    }
    return searchInfinityBestMove(7, 25, false);
  }

  // --- Super 9x9 Move & AI ---
  function getLegalSuperMoves(boards = state.superBoards, macro = state.superMacro, activeMini = state.activeMiniBoard) {
    const moves = [];
    const useSingle = activeMini !== null && macro[activeMini] === null;
    if (useSingle) {
      const mini = boards[activeMini];
      for (let c = 0; c < 9; c++) {
        if (mini[c] === null) moves.push({ b: activeMini, c });
      }
      return moves;
    }

    for (let b = 0; b < 9; b++) {
      if (macro[b] !== null) continue;
      const mini = boards[b];
      for (let c = 0; c < 9; c++) {
        if (mini[c] === null) moves.push({ b, c });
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
      lastSuperMove: state.lastSuperMove ? { ...state.lastSuperMove } : null,
      currentPlayer: state.currentPlayer
    });

    const prevMacroVal = state.superMacro[b];
    const nextMark = existing === player ? null : player;
    state.superBoards[b][c] = nextMark;
    state.lastSuperMove = nextMark ? { b, c } : null;

    // Recompute mini-board status
    const miniRes = checkWinner(state.superBoards[b], true);
    state.superMacro[b] = miniRes ? miniRes.winner : null;
    const justWonMini =
      prevMacroVal !== state.superMacro[b] &&
      (state.superMacro[b] === 'X' || state.superMacro[b] === 'O');

    if (nextMark) {
      fxPlayMove(player, superCellEls[b]?.[c]);
    } else {
      fxPlayTap();
    }

    const macroRes = checkWinner(state.superMacro, true);
    if (macroRes) {
      finishGame(macroRes);
      return true;
    }

    if (justWonMini) {
      fxPlayMiniWin(state.superMacro[b], superMiniEls[b]);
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
    const miniRes = checkWinner(mini, true);
    if (miniRes && miniRes.winner === 'O') {
      macro[b] = 'O';
      score += 120;
      const macroRes = checkWinner(macro, true);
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

  function evaluateSuperPosition(boards, macro, activeMini, isOMove) {
    const macroStatus = evalMiniStatus(macro);
    if (macroStatus === 'O') return 100000;
    if (macroStatus === 'X') return -100000;
    if (macroStatus === 'D') return 0;

    let score = 0;

    // Macro tile ownership
    for (let b = 0; b < 9; b++) {
      if (macro[b] === 'O') score += 150 * MINI_WEIGHTS[b];
      else if (macro[b] === 'X') score -= 150 * MINI_WEIGHTS[b];
    }

    // Macro line threats
    for (let i = 0; i < 8; i++) {
      const c = WIN_COMBOS[i];
      let oCnt = 0;
      let xCnt = 0;
      let dCnt = 0;
      for (let k = 0; k < 3; k++) {
        const v = macro[c[k]];
        if (v === 'O') oCnt++;
        else if (v === 'X') xCnt++;
        else if (v === 'D') dCnt++;
      }
      if (dCnt === 0) {
        if (oCnt === 2 && xCnt === 0) score += 280;
        else if (xCnt === 2 && oCnt === 0) score -= 280;
        else if (oCnt === 1 && xCnt === 0) score += 36;
        else if (xCnt === 1 && oCnt === 0) score -= 36;
      }
    }

    // Micro board evaluation on open mini-boards
    for (let b = 0; b < 9; b++) {
      if (macro[b] !== null) continue;
      const mini = boards[b];
      const w = MINI_WEIGHTS[b];

      for (let i = 0; i < 8; i++) {
        const comb = WIN_COMBOS[i];
        let oCnt = 0;
        let xCnt = 0;
        for (let k = 0; k < 3; k++) {
          const v = mini[comb[k]];
          if (v === 'O') oCnt++;
          else if (v === 'X') xCnt++;
        }
        if (oCnt === 2 && xCnt === 0) score += 24 * w;
        else if (xCnt === 2 && oCnt === 0) score -= 24 * w;
        else if (oCnt === 1 && xCnt === 0) score += 3 * w;
        else if (xCnt === 1 && oCnt === 0) score -= 3 * w;
      }

      for (let c = 0; c < 9; c++) {
        if (mini[c] === 'O') score += CELL_BONUS[c] * w;
        else if (mini[c] === 'X') score -= CELL_BONUS[c] * w;
      }
    }

    // Tempo & free-choice bonus
    if (activeMini === null) {
      score += isOMove ? 50 : -50;
    } else if (macro[activeMini] === null) {
      const side = isOMove ? 'O' : 'X';
      if (findWinningMove(boards[activeMini], side) !== -1) {
        score += isOMove ? 55 : -55;
      }
    }

    return score;
  }

  function getOrderedSuperMoves(boards, macro, activeMini, player, maxCount = 0) {
    const opp = player === 'O' ? 'X' : 'O';
    const raw = getLegalSuperMoves(boards, macro, activeMini);
    if (raw.length <= 1) return raw;

    const scored = new Array(raw.length);
    for (let i = 0; i < raw.length; i++) {
      const m = raw[i];
      const mini = boards[m.b];
      let p = CELL_BONUS[m.c] + MINI_WEIGHTS[m.b] * 4;

      // Quick win/block check on mini-board
      mini[m.c] = player;
      const wonMini = checkWinOnly(mini) === player;
      mini[m.c] = opp;
      const blockedMini = checkWinOnly(mini) === opp;
      mini[m.c] = null;

      if (wonMini) p += 130 * MINI_WEIGHTS[m.b];
      if (blockedMini) p += 75 * MINI_WEIGHTS[m.b];

      // Avoid granting opponent free choice
      const sendsToFinished = macro[m.c] !== null || (wonMini && m.c === m.b);
      if (sendsToFinished) p -= 45;

      scored[i] = { b: m.b, c: m.c, p };
    }

    scored.sort((a, b) => b.p - a.p);
    if (maxCount > 0 && scored.length > maxCount) {
      scored.length = maxCount;
    }
    return scored;
  }

  function searchBestSuperAIMove(timeBudgetMs = 36) {
    const boards = state.superBoards.map((arr) => arr.slice());
    const macro = state.superMacro.slice();
    const rootActive = state.activeMiniBoard;

    const rootMoves = getOrderedSuperMoves(boards, macro, rootActive, 'O', 0);
    if (rootMoves.length === 0) return null;
    if (rootMoves.length === 1) return { b: rootMoves[0].b, c: rootMoves[0].c };

    // Fast opening on completely empty board
    let totalMarks = 0;
    for (let b = 0; b < 9 && totalMarks === 0; b++) {
      for (let c = 0; c < 9; c++) {
        if (boards[b][c] !== null) {
          totalMarks = 1;
          break;
        }
      }
    }
    if (totalMarks === 0) return { b: 4, c: 4 };

    // Immediate macro-winning move check
    for (const m of rootMoves) {
      const prevMacro = macro[m.b];
      boards[m.b][m.c] = 'O';
      macro[m.b] = evalMiniStatus(boards[m.b]);
      const macroWin = evalMiniStatus(macro) === 'O';
      boards[m.b][m.c] = null;
      macro[m.b] = prevMacro;
      if (macroWin) return { b: m.b, c: m.c };
    }

    const deadline = performance.now() + timeBudgetMs;
    let nodes = 0;
    let timedOut = false;

    function alphaBeta(depth, activeMini, isMax, alpha, beta) {
      if ((++nodes & 127) === 0 && performance.now() >= deadline) {
        timedOut = true;
        return 0;
      }

      const macroStatus = evalMiniStatus(macro);
      if (macroStatus === 'O') return 100000 + depth * 100;
      if (macroStatus === 'X') return -100000 - depth * 100;
      if (macroStatus === 'D') return 0;

      if (depth <= 0) {
        return evaluateSuperPosition(boards, macro, activeMini, isMax);
      }

      const player = isMax ? 'O' : 'X';
      const moveLimit = activeMini === null ? 16 : 0;
      const moves = getOrderedSuperMoves(boards, macro, activeMini, player, moveLimit);
      if (moves.length === 0) return 0;

      let best = isMax ? -Infinity : Infinity;
      for (let i = 0; i < moves.length; i++) {
        const m = moves[i];
        const prevMacro = macro[m.b];
        boards[m.b][m.c] = player;
        macro[m.b] = evalMiniStatus(boards[m.b]);
        const nextActive = macro[m.c] === null ? m.c : null;

        const score = alphaBeta(depth - 1, nextActive, !isMax, alpha, beta);

        boards[m.b][m.c] = null;
        macro[m.b] = prevMacro;

        if (timedOut) break;

        if (isMax) {
          if (score > best) best = score;
          if (best > alpha) alpha = best;
        } else {
          if (score < best) best = score;
          if (best < beta) beta = best;
        }
        if (beta <= alpha) break;
      }

      return best;
    }

    let bestMove = { b: rootMoves[0].b, c: rootMoves[0].c };

    for (let targetDepth = 2; targetDepth <= 5; targetDepth++) {
      timedOut = false;
      let iterBestScore = -Infinity;
      let iterBestMove = null;
      let alpha = -Infinity;
      const beta = Infinity;

      // Put previous iteration's PV move first
      const ordered = rootMoves.slice();
      const pvIdx = ordered.findIndex((m) => m.b === bestMove.b && m.c === bestMove.c);
      if (pvIdx > 0) {
        const [pv] = ordered.splice(pvIdx, 1);
        ordered.unshift(pv);
      }

      for (let i = 0; i < ordered.length; i++) {
        const m = ordered[i];
        const prevMacro = macro[m.b];
        boards[m.b][m.c] = 'O';
        macro[m.b] = evalMiniStatus(boards[m.b]);
        const nextActive = macro[m.c] === null ? m.c : null;

        const score = alphaBeta(targetDepth - 1, nextActive, false, alpha, beta);

        boards[m.b][m.c] = null;
        macro[m.b] = prevMacro;

        if (timedOut) break;

        if (score > iterBestScore) {
          iterBestScore = score;
          iterBestMove = { b: m.b, c: m.c };
        }
        if (score > alpha) alpha = score;
      }

      if (!timedOut && iterBestMove) {
        bestMove = iterBestMove;
        if (iterBestScore >= 90000) break;
      } else {
        break;
      }
    }

    return bestMove;
  }

  function chooseBestSuperAIMove() {
    const moves = getLegalSuperMoves();
    if (moves.length === 0) return null;

    if (state.cheats.aiBlunder) {
      const scored = moves.map((m) => ({
        move: m,
        score: scoreSuperMove(m.b, m.c) + Math.random() * 2
      }));
      scored.sort((a, b) => a.score - b.score);
      return scored[0].move;
    }

    if (state.difficulty === 'casual') {
      if (Math.random() < 0.25) {
        for (const m of moves) {
          if (findWinningMove(state.superBoards[m.b], 'O') === m.c) {
            return m;
          }
        }
      }
      return moves[Math.floor(Math.random() * moves.length)];
    }

    if (state.difficulty === 'smart') {
      const scored = moves.map((m) => ({
        move: m,
        score: scoreSuperMove(m.b, m.c) + Math.random() * 6
      }));
      scored.sort((a, b) => b.score - a.score);
      return scored[0].move;
    }

    // Unbeatable: depth-limited iterative-deepening Alpha-Beta (~36ms cap)
    return searchBestSuperAIMove(36);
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
      } else if (state.variant === 'infinity') {
        const move = chooseBestInfinityAIMove();
        if (move !== -1) makeMove(move, 'O');
      } else {
        const move = chooseBestSuperAIMove();
        if (move) makeSuperMove(move.b, move.c, 'O');
      }
    }, state.variant === 'super' ? 280 : 260);
  }

  function startNewRound({ alternateStarter = true } = {}) {
    clearTimeout(aiTimerId);
    state.aiThinking = false;
    state.gameOver = false;
    state.lastCompletedMeta = null;

    if (alternateStarter) {
      state.startingPlayer = state.startingPlayer === 'X' ? 'O' : 'X';
    } else {
      state.startingPlayer = 'X';
    }
    state.currentPlayer = state.startingPlayer;

    hideWinLines();

    if (is3x3Variant()) {
      state.board = Array(9).fill(null);
      state.moveQueues = { X: [], O: [] };
      state.lastMoveIndex = null;
      state.history = [];
      renderClassicBoard({ forceResetMarks: true });
    } else {
      state.superBoards = Array.from({ length: 9 }, () => Array(9).fill(null));
      state.superMacro = Array(9).fill(null);
      state.activeMiniBoard = null;
      state.lastSuperMove = null;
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
    const opponent = winner === 'X' ? 'O' : 'X';

    const targetBoard = is3x3Variant() ? state.board : state.superMacro;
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

    if (is3x3Variant()) {
      state.history.push({
        board: state.board.slice(),
        moveQueues: {
          X: state.moveQueues.X.slice(),
          O: state.moveQueues.O.slice()
        },
        lastMoveIndex: state.lastMoveIndex,
        currentPlayer: state.currentPlayer
      });

      if (state.variant === 'infinity') {
        // Keep Infinity invariant: winner holds exactly the 3 winning marks
        for (let i = 0; i < 9; i++) {
          if (state.board[i] === winner && !bestCombo.includes(i)) {
            state.board[i] = null;
          }
        }
        bestCombo.forEach((idx) => {
          if (state.board[idx] === opponent) {
            removeFromQueue(state.moveQueues[opponent], idx);
          }
          state.board[idx] = winner;
        });
        state.moveQueues[winner] = bestCombo.slice();
      } else {
        bestCombo.forEach((idx) => {
          state.board[idx] = winner;
        });
      }
      state.lastMoveIndex = bestCombo[2];
    } else {
      state.superHistory.push({
        boards: state.superBoards.map((arr) => arr.slice()),
        macro: state.superMacro.slice(),
        activeMiniBoard: state.activeMiniBoard,
        lastSuperMove: state.lastSuperMove ? { ...state.lastSuperMove } : null,
        currentPlayer: state.currentPlayer
      });
      bestCombo.forEach((b) => {
        state.superMacro[b] = winner;
        state.superBoards[b] = state.superBoards[b].map((v) => v || winner);
      });
    }

    finishGame({ winner, comboIndex: bestComboIdx, combo: bestCombo });
  }

  function revertCompletedGameMeta(fallbackWinner) {
    const bucket = getScoreBucket();
    const meta = state.lastCompletedMeta;
    const winner =
      meta && meta.variant === state.variant && meta.mode === state.mode
        ? meta.winner
        : fallbackWinner;

    if (winner && bucket[winner] > 0) {
      bucket[winner] -= 1;
    }
    if (meta && meta.variant === state.variant && meta.mode === state.mode && meta.prevStreak) {
      state.streaks[state.variant][state.mode] = { ...meta.prevStreak };
    }
    state.lastCompletedMeta = null;
    state.gameOver = false;
    saveState();
    renderScoresAndLabels();
  }

  function undoLastMove() {
    clearTimeout(aiTimerId);
    state.aiThinking = false;

    if (is3x3Variant()) {
      if (state.history.length === 0) return;
      if (state.gameOver) {
        const prev = checkWinner(state.board, state.variant !== 'infinity');
        revertCompletedGameMeta(prev?.winner || null);
      }
      let snap = state.history.pop();
      if (state.mode === 'ai' && snap.currentPlayer === 'O' && state.history.length > 0) {
        snap = state.history.pop();
      }
      state.board = snap.board;
      state.moveQueues = snap.moveQueues || { X: [], O: [] };
      state.lastMoveIndex = snap.lastMoveIndex ?? null;
      state.currentPlayer = snap.currentPlayer;
      hideWinLines();
      renderClassicBoard();
      updateStatusUI();
    } else {
      if (state.superHistory.length === 0) return;
      if (state.gameOver) {
        const prev = checkWinner(state.superMacro, true);
        revertCompletedGameMeta(prev?.winner || null);
      }
      let snap = state.superHistory.pop();
      if (state.mode === 'ai' && snap.currentPlayer === 'O' && state.superHistory.length > 0) {
        snap = state.superHistory.pop();
      }
      state.superBoards = snap.boards;
      state.superMacro = snap.macro;
      state.activeMiniBoard = snap.activeMiniBoard;
      state.lastSuperMove = snap.lastSuperMove ?? null;
      state.currentPlayer = snap.currentPlayer;
      hideWinLines();
      renderSuperBoard();
      updateStatusUI();
    }
    fxPlayTap();
  }

  function unlockAdmin() {
    state.adminUnlocked = true;
    saveState();
    syncAdminUI();
    fxPlayAdmin();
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

  if (helpBtn && helpDialog) {
    helpBtn.addEventListener('click', () => {
      fxPlayTap();
      helpDialog.showModal();
    });
  }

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

  // Fallback light-dismiss for browsers without <dialog closedby="any">
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = outside(e, dialog);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && outside(e, dialog)) {
          dialog.close();
        }
      });
    }
  }

  // 3x3 Board Events (Classic & Infinity)
  cells.forEach((cell) => {
    cell.addEventListener('click', () => {
      if (!is3x3Variant() || state.aiThinking || state.gameOver) return;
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
      if (nextVar === state.variant || !VALID_VARIANTS.includes(nextVar)) return;
      state.variant = nextVar;
      fxPlayTap();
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
      fxPlayTap();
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
      fxPlayTap();
      saveState();
      renderScoresAndLabels();
      startNewRound({ alternateStarter: false });
    });
  });

  newRoundBtn.addEventListener('click', () => {
    fxPlayTap();
    startNewRound({ alternateStarter: true });
  });

  resetScoresBtn.addEventListener('click', () => {
    fxPlayTap();
    state.scores[state.variant][state.mode] = { X: 0, O: 0, D: 0 };
    state.streaks[state.variant][state.mode] = { owner: null, count: 0 };
    saveState();
    renderScoresAndLabels();
    startNewRound({ alternateStarter: false });
  });

  soundBtn.addEventListener('click', () => {
    state.soundEnabled = !state.soundEnabled;
    saveState();
    applySoundUI();
    if (state.soundEnabled) fxPlayTap();
  });

  themeBtn.addEventListener('click', () => {
    const currentEffective = getEffectiveTheme();
    state.theme = currentEffective === 'dark' ? 'light' : 'dark';
    fxPlayTap();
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

  // Service Worker Registration & Update Toast
  function showUpdateToast(worker) {
    waitingWorker = worker;
    if (updateToast) updateToast.hidden = false;
  }

  if (updateReloadBtn) {
    updateReloadBtn.addEventListener('click', () => {
      if (waitingWorker) {
        waitingWorker.postMessage({ type: 'SKIP_WAITING' });
      } else {
        window.location.reload();
      }
    });
  }

  if ('serviceWorker' in navigator) {
    let hasController = Boolean(navigator.serviceWorker.controller);

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hasController) {
        hasController = true;
        return;
      }
      if (refreshingForUpdate) return;
      refreshingForUpdate = true;
      window.location.reload();
    });

    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('./sw.js')
        .then((reg) => {
          if (reg.waiting && navigator.serviceWorker.controller) {
            showUpdateToast(reg.waiting);
          }
          reg.addEventListener('updatefound', () => {
            const newWorker = reg.installing;
            if (!newWorker) return;
            newWorker.addEventListener('statechange', () => {
              if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                showUpdateToast(newWorker);
              }
            });
          });
        })
        .catch(() => {});
    });
  }

  // Init
  loadPersistedState();
  applyVariantFromURL();
  applyTheme();
  applySoundUI();
  renderScoresAndLabels();
  syncAdminUI();
  startNewRound({ alternateStarter: false });
})();
