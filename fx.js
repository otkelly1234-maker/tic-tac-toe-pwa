(() => {
  'use strict';

  if (typeof window === 'undefined') return;

  const MAX_PARTICLES = 150;
  const particles = [];

  let canvas = null;
  let ctx = null;
  let viewportWidth = 0;
  let viewportHeight = 0;
  let dpr = 1;
  let rafId = null;
  let lastFrameTime = 0;

  let soundEnabled = true;
  let audioCtx = null;

  const reducedMotionMedia =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;

  const darkSchemeMedia =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;

  function prefersReducedMotion() {
    return Boolean(reducedMotionMedia && reducedMotionMedia.matches);
  }

  function isDarkTheme() {
    const root = document.documentElement;
    const explicit = root ? root.getAttribute('data-theme') : null;
    if (explicit === 'dark') return true;
    if (explicit === 'light') return false;
    return Boolean(darkSchemeMedia && darkSchemeMedia.matches);
  }

  function splitTopLevelArgs(str) {
    const parts = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === '(') depth += 1;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      else if (ch === ',' && depth === 0) {
        parts.push(str.slice(start, i).trim());
        start = i + 1;
      }
    }
    parts.push(str.slice(start).trim());
    return parts;
  }

  function resolveCssColorExpr(expr, depth = 0) {
    if (!expr || depth > 4) return '';
    const trimmed = String(expr).trim();
    if (!trimmed) return '';

    if (trimmed.startsWith('light-dark(') && trimmed.endsWith(')')) {
      const inner = trimmed.slice('light-dark('.length, -1);
      const args = splitTopLevelArgs(inner);
      if (args.length >= 2) {
        const picked = isDarkTheme() ? args[1] : args[0];
        return resolveCssColorExpr(picked, depth + 1);
      }
    }

    if (trimmed.startsWith('var(') && trimmed.endsWith(')')) {
      const inner = trimmed.slice('var('.length, -1);
      const args = splitTopLevelArgs(inner);
      const varName = args[0];
      if (varName && typeof getComputedStyle === 'function' && document.documentElement) {
        const val = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
        if (val) return resolveCssColorExpr(val, depth + 1);
      }
      if (args[1]) return resolveCssColorExpr(args[1], depth + 1);
      return '';
    }

    return trimmed;
  }

  function getDefaultPlayerColor(player) {
    const isO = String(player || '').toUpperCase() === 'O';
    const prop = isO ? '--o-color' : '--x-color';
    if (typeof getComputedStyle === 'function' && document.documentElement) {
      const raw = getComputedStyle(document.documentElement).getPropertyValue(prop).trim();
      const resolved = resolveCssColorExpr(raw);
      if (resolved) return resolved;
    }
    if (isO) return isDarkTheme() ? '#2dd4bf' : '#0d9488';
    return isDarkTheme() ? '#ff6369' : '#dc2626';
  }

  function resolveColor(color, fallbackPlayer = 'X') {
    if (!color || typeof color !== 'string') {
      return getDefaultPlayerColor(fallbackPlayer);
    }
    const trimmed = color.trim();
    if (!trimmed) return getDefaultPlayerColor(fallbackPlayer);
    if (trimmed === 'X' || trimmed === 'x' || trimmed === 'O' || trimmed === 'o') {
      return getDefaultPlayerColor(trimmed);
    }
    const resolved = resolveCssColorExpr(trimmed);
    return resolved || getDefaultPlayerColor(fallbackPlayer);
  }

  function resizeCanvas() {
    if (!canvas || !ctx) return;
    const width = Math.max(1, Math.round(window.innerWidth || 0));
    const height = Math.max(1, Math.round(window.innerHeight || 0));
    const nextDpr = Math.min(window.devicePixelRatio || 1, 3);

    if (width === viewportWidth && height === viewportHeight && nextDpr === dpr) {
      return;
    }

    viewportWidth = width;
    viewportHeight = height;
    dpr = nextDpr;

    canvas.width = Math.round(viewportWidth * dpr);
    canvas.height = Math.round(viewportHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function ensureCanvas() {
    if (typeof document === 'undefined') return false;
    if (!canvas || !canvas.isConnected) {
      const el = document.getElementById('fx-canvas');
      if (!el || typeof el.getContext !== 'function') return false;
      canvas = el;
      ctx = canvas.getContext('2d', { alpha: true });
      viewportWidth = 0;
      viewportHeight = 0;
    }
    if (!ctx) return false;
    resizeCanvas();
    return true;
  }

  function clearParticles() {
    particles.length = 0;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (ctx && viewportWidth > 0 && viewportHeight > 0) {
      ctx.clearRect(0, 0, viewportWidth, viewportHeight);
    }
  }

  function pushParticle(p) {
    if (particles.length >= MAX_PARTICLES) {
      particles.shift();
    }
    particles.push(p);
  }

  function step(now) {
    if (prefersReducedMotion() || !ctx || particles.length === 0) {
      clearParticles();
      return;
    }

    const dt = Math.min(Math.max((now - lastFrameTime) / 1000, 0.001), 0.05);
    lastFrameTime = now;

    ctx.clearRect(0, 0, viewportWidth, viewportHeight);

    const frameScale = dt * 60;

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        particles.splice(i, 1);
        continue;
      }

      const dragFactor = Math.pow(p.drag, frameScale);
      p.vx *= dragFactor;
      p.vy = p.vy * dragFactor + p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;

      const t = p.age / p.life;
      const alpha =
        t < 0.12
          ? t / 0.12
          : Math.pow(Math.max(0, 1 - (t - 0.12) / 0.88), 1.45);

      if (alpha <= 0.01) continue;

      ctx.save();
      ctx.globalAlpha = alpha * p.opacity;
      ctx.fillStyle = p.color;
      ctx.translate(p.x, p.y);

      if (p.shape === 'ribbon') {
        ctx.rotate(p.rot);
        const flutter = 0.35 + 0.65 * Math.abs(Math.cos(p.age * p.flutter + p.phase));
        const w = p.size;
        const h = p.size * 0.52 * flutter;
        ctx.fillRect(-w * 0.5, -h * 0.5, w, Math.max(1.2, h));
      } else if (p.shape === 'spark') {
        const angle = Math.atan2(p.vy, p.vx);
        ctx.rotate(angle);
        const len = p.size * (1.8 - t * 0.8);
        const thick = Math.max(1.2, p.size * 0.45 * (1 - t * 0.4));
        ctx.beginPath();
        ctx.ellipse(0, 0, len, thick, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const r = Math.max(0.8, p.size * (1 - t * 0.35));
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }

    if (particles.length > 0) {
      rafId = requestAnimationFrame(step);
    } else {
      ctx.clearRect(0, 0, viewportWidth, viewportHeight);
      rafId = null;
    }
  }

  function startLoop() {
    if (rafId !== null || particles.length === 0 || prefersReducedMotion()) return;
    lastFrameTime = performance.now();
    rafId = requestAnimationFrame(step);
  }

  function sparkElement(el, color) {
    try {
      if (prefersReducedMotion()) return;
      if (!el || typeof el.getBoundingClientRect !== 'function') return;
      if (!ensureCanvas()) return;

      const rect = el.getBoundingClientRect();
      if (!rect || (rect.width === 0 && rect.height === 0)) return;

      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const primary = resolveColor(color);
      const accent = isDarkTheme() ? '#f8fafc' : '#f59e0b';
      const count = 10;
      const baseAngle = Math.random() * Math.PI * 2;
      const scale = Math.min(1.15, Math.max(0.65, Math.min(rect.width, rect.height) / 72));

      for (let i = 0; i < count; i++) {
        const angle = baseAngle + (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.42;
        const speed = (68 + Math.random() * 78) * scale;
        const isHighlight = i % 4 === 0;
        pushParticle({
          x: cx + Math.cos(angle) * (4 * scale),
          y: cy + Math.sin(angle) * (4 * scale),
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          gravity: 48,
          drag: 0.9,
          size: (isHighlight ? 2.1 : 2.6 + Math.random() * 1.4) * scale,
          color: isHighlight ? accent : primary,
          opacity: isHighlight ? 0.8 : 0.92,
          shape: i % 2 === 0 ? 'spark' : 'dot',
          rot: angle,
          vrot: 0,
          flutter: 0,
          phase: 0,
          age: 0,
          life: 0.34 + Math.random() * 0.18
        });
      }

      startLoop();
    } catch {
      // Never disrupt gameplay if FX fails
    }
  }

  function findBurstOrigin() {
    if (typeof document !== 'undefined') {
      const stages = document.querySelectorAll('.board-stage:not([hidden])');
      for (const stage of stages) {
        const rect = stage.getBoundingClientRect();
        if (rect && rect.width > 0 && rect.height > 0) {
          return {
            x: rect.left + rect.width * 0.5,
            y: Math.max(48, rect.top + rect.height * 0.24),
            spreadX: Math.min(rect.width * 0.36, 120)
          };
        }
      }
    }
    return {
      x: viewportWidth * 0.5,
      y: viewportHeight * 0.28,
      spreadX: Math.min(viewportWidth * 0.28, 110)
    };
  }

  function burstWin(color) {
    try {
      if (prefersReducedMotion()) return;
      if (!ensureCanvas()) return;

      const primary = resolveColor(color);
      const dark = isDarkTheme();
      const palette = dark
        ? [primary, primary, primary, '#fbbf24', '#f8fafc', '#38bdf8']
        : [primary, primary, primary, '#d97706', '#0f766e', '#e11d48'];

      const origin = findBurstOrigin();

      // Crisp confetti ribbons fanning upward and outward
      const ribbonCount = 34;
      for (let i = 0; i < ribbonCount; i++) {
        const spreadAngle = -Math.PI * 0.5 + (Math.random() - 0.5) * 1.95;
        const speed = 150 + Math.random() * 230;
        const offsetX = (Math.random() - 0.5) * origin.spreadX * 0.7;
        pushParticle({
          x: origin.x + offsetX,
          y: origin.y + (Math.random() - 0.5) * 20,
          vx: Math.cos(spreadAngle) * speed,
          vy: Math.sin(spreadAngle) * speed - 40,
          gravity: 340 + Math.random() * 120,
          drag: 0.975,
          size: 5.5 + Math.random() * 3.8,
          color: palette[i % palette.length],
          opacity: 0.95,
          shape: 'ribbon',
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 9,
          flutter: 8 + Math.random() * 7,
          phase: Math.random() * Math.PI * 2,
          age: 0,
          life: 1.05 + Math.random() * 0.55
        });
      }

      // Fast micro-sparks for instant crisp pop
      const sparkCount = 16;
      for (let i = 0; i < sparkCount; i++) {
        const angle = (i / sparkCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
        const speed = 110 + Math.random() * 165;
        pushParticle({
          x: origin.x + (Math.random() - 0.5) * 28,
          y: origin.y + (Math.random() - 0.5) * 16,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 30,
          gravity: 210,
          drag: 0.94,
          size: 2.4 + Math.random() * 1.8,
          color: i % 3 === 0 ? (dark ? '#fde68a' : '#f59e0b') : primary,
          opacity: 0.92,
          shape: 'spark',
          rot: angle,
          vrot: 0,
          flutter: 0,
          phase: 0,
          age: 0,
          life: 0.52 + Math.random() * 0.32
        });
      }

      startLoop();
    } catch {
      // Never disrupt gameplay if FX fails
    }
  }

  // --- Web Audio & Haptics ---
  function vibrate(pattern) {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern);
      }
    } catch {
      // Ignore vibration errors
    }
  }

  function getAudioContext() {
    if (!soundEnabled) return null;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!audioCtx) audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended') {
        const res = audioCtx.resume();
        if (res && typeof res.catch === 'function') res.catch(() => {});
      }
      return audioCtx;
    } catch {
      return null;
    }
  }

  function scheduleTone(ctxAudio, {
    freq,
    freqEnd = null,
    delay = 0,
    duration = 0.08,
    type = 'triangle',
    gain = 0.055,
    attack = 0.005,
    filterFreq = 2600
  }) {
    const start = ctxAudio.currentTime + delay;
    const end = start + duration;

    const osc = ctxAudio.createOscillator();
    const filter = ctxAudio.createBiquadFilter();
    const gainNode = ctxAudio.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (freqEnd !== null && freqEnd > 0) {
      osc.frequency.exponentialRampToValueAtTime(freqEnd, end);
    }

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterFreq, start);
    filter.Q.setValueAtTime(0.7, start);

    gainNode.gain.setValueAtTime(0.0001, start);
    gainNode.gain.linearRampToValueAtTime(gain, start + Math.min(attack, duration * 0.4));
    gainNode.gain.exponentialRampToValueAtTime(0.0001, end);

    osc.connect(filter);
    filter.connect(gainNode);
    gainNode.connect(ctxAudio.destination);

    osc.start(start);
    osc.stop(end + 0.015);
  }

  function withAudio(fn) {
    if (!soundEnabled) return;
    try {
      const ctxAudio = getAudioContext();
      if (!ctxAudio) return;
      fn(ctxAudio);
    } catch {
      // Ignore audio errors
    }
  }

  function setSoundEnabled(enabled) {
    soundEnabled = Boolean(enabled);
    return soundEnabled;
  }

  function playMove(player) {
    vibrate(10);
    const isX = String(player || 'X').toUpperCase() === 'X';
    withAudio((ctxAudio) => {
      if (isX) {
        // Warm woody marimba D5
        scheduleTone(ctxAudio, {
          freq: 602,
          freqEnd: 587.33,
          duration: 0.075,
          type: 'triangle',
          gain: 0.058,
          filterFreq: 2400
        });
        scheduleTone(ctxAudio, {
          freq: 1174.66,
          duration: 0.042,
          type: 'sine',
          gain: 0.018,
          filterFreq: 3000
        });
      } else {
        // Mellow rounded marimba A4
        scheduleTone(ctxAudio, {
          freq: 452,
          freqEnd: 440,
          duration: 0.08,
          type: 'triangle',
          gain: 0.056,
          filterFreq: 2000
        });
        scheduleTone(ctxAudio, {
          freq: 880,
          duration: 0.045,
          type: 'sine',
          gain: 0.016,
          filterFreq: 2400
        });
      }
    });
  }

  function playVanish() {
    vibrate([6, 20, 6]);
    withAudio((ctxAudio) => {
      // Soft dissolving downward glide
      scheduleTone(ctxAudio, {
        freq: 520,
        freqEnd: 260,
        duration: 0.115,
        type: 'sine',
        gain: 0.042,
        attack: 0.008,
        filterFreq: 1400
      });
      scheduleTone(ctxAudio, {
        freq: 780,
        freqEnd: 390,
        delay: 0.012,
        duration: 0.09,
        type: 'sine',
        gain: 0.016,
        attack: 0.008,
        filterFreq: 1800
      });
    });
  }

  function playMiniWin(player) {
    vibrate([12, 26, 16]);
    const isX = String(player || 'X').toUpperCase() === 'X';
    const root = isX ? 659.25 : 587.33; // E5 or D5
    const fifth = isX ? 987.77 : 880.0; // B5 or A5
    withAudio((ctxAudio) => {
      scheduleTone(ctxAudio, {
        freq: root,
        duration: 0.09,
        type: 'triangle',
        gain: 0.052,
        filterFreq: 2600
      });
      scheduleTone(ctxAudio, {
        freq: fifth,
        delay: 0.065,
        duration: 0.16,
        type: 'triangle',
        gain: 0.058,
        filterFreq: 2800
      });
      scheduleTone(ctxAudio, {
        freq: fifth * 2,
        delay: 0.065,
        duration: 0.11,
        type: 'sine',
        gain: 0.015,
        filterFreq: 3400
      });
    });
  }

  function playWin() {
    vibrate([14, 28, 18, 28, 30]);
    withAudio((ctxAudio) => {
      // Warm celebratory C-major arpeggio (C5 - E5 - G5 - C6)
      const notes = [
        { freq: 523.25, delay: 0, duration: 0.12, gain: 0.055 },
        { freq: 659.25, delay: 0.075, duration: 0.13, gain: 0.058 },
        { freq: 783.99, delay: 0.15, duration: 0.15, gain: 0.06 },
        { freq: 1046.5, delay: 0.225, duration: 0.3, gain: 0.062 }
      ];
      for (const n of notes) {
        scheduleTone(ctxAudio, {
          freq: n.freq,
          delay: n.delay,
          duration: n.duration,
          type: 'triangle',
          gain: n.gain,
          filterFreq: 2900
        });
      }
      // Subtle harmonic shimmer on final root
      scheduleTone(ctxAudio, {
        freq: 523.25,
        delay: 0.225,
        duration: 0.32,
        type: 'sine',
        gain: 0.028,
        filterFreq: 2200
      });
    });
  }

  function playLose() {
    vibrate([22, 42, 26]);
    withAudio((ctxAudio) => {
      // Gentle warm descending minor triad (G4 - Eb4 - C4)
      const notes = [
        { freq: 392.0, delay: 0, duration: 0.12, gain: 0.046 },
        { freq: 311.13, delay: 0.095, duration: 0.14, gain: 0.044 },
        { freq: 261.63, delay: 0.2, duration: 0.24, gain: 0.042 }
      ];
      for (const n of notes) {
        scheduleTone(ctxAudio, {
          freq: n.freq,
          delay: n.delay,
          duration: n.duration,
          type: 'triangle',
          gain: n.gain,
          attack: 0.008,
          filterFreq: 1200
        });
      }
    });
  }

  function playDraw() {
    vibrate([12, 32, 12]);
    withAudio((ctxAudio) => {
      // Neutral balanced two-tone cadence (A4 -> G4)
      scheduleTone(ctxAudio, {
        freq: 440.0,
        delay: 0,
        duration: 0.1,
        type: 'sine',
        gain: 0.044,
        attack: 0.006,
        filterFreq: 1800
      });
      scheduleTone(ctxAudio, {
        freq: 392.0,
        delay: 0.09,
        duration: 0.16,
        type: 'sine',
        gain: 0.04,
        attack: 0.006,
        filterFreq: 1600
      });
    });
  }

  function playAdmin() {
    vibrate([16, 26, 16, 26, 24]);
    withAudio((ctxAudio) => {
      // Crisp secret-unlock triad (A5 - C#6 - E6)
      const notes = [880.0, 1108.73, 1318.51];
      notes.forEach((freq, idx) => {
        scheduleTone(ctxAudio, {
          freq,
          delay: idx * 0.055,
          duration: idx === 2 ? 0.2 : 0.095,
          type: 'sine',
          gain: 0.044,
          filterFreq: 3200
        });
      });
    });
  }

  function playTap() {
    vibrate(6);
    withAudio((ctxAudio) => {
      scheduleTone(ctxAudio, {
        freq: 620,
        freqEnd: 510,
        duration: 0.036,
        type: 'sine',
        gain: 0.03,
        attack: 0.003,
        filterFreq: 1800
      });
    });
  }

  // Lifecycle listeners
  window.addEventListener('resize', resizeCanvas, { passive: true });
  window.addEventListener('orientationchange', resizeCanvas, { passive: true });
  if (window.visualViewport && typeof window.visualViewport.addEventListener === 'function') {
    window.visualViewport.addEventListener('resize', resizeCanvas, { passive: true });
  }
  if (reducedMotionMedia && typeof reducedMotionMedia.addEventListener === 'function') {
    reducedMotionMedia.addEventListener('change', () => {
      if (prefersReducedMotion()) clearParticles();
    });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => ensureCanvas(), { once: true });
    } else {
      ensureCanvas();
    }
  }

  window.TTTFX = Object.freeze({
    sparkElement,
    burstWin,
    clear: clearParticles,
    setSoundEnabled,
    playMove,
    playVanish,
    playMiniWin,
    playWin,
    playLose,
    playDraw,
    playAdmin,
    playTap
  });
})();
