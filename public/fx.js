/* TrioWeb - sons (Web Audio, sintetizados) e efeitos visuais */
(() => {
  'use strict';
  let ctx = null;
  let master = null;
  let muted = localStorage.getItem('trioweb.muted') === '1';
  let volume = Number(localStorage.getItem('trioweb.volume') || 0.7);

  function ac() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      const comp = ctx.createDynamicsCompressor();
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 5200;
      master.connect(lp).connect(comp).connect(ctx.destination);
      applyVolume();
      // eco suave para dar "aconchego"
      const delay = ctx.createDelay(0.5);
      delay.delayTime.value = 0.18;
      const fb = ctx.createGain();
      fb.gain.value = 0.22;
      const wet = ctx.createGain();
      wet.gain.value = 0.18;
      master.connect(delay);
      delay.connect(fb).connect(delay);
      delay.connect(wet).connect(lp);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  function applyVolume() {
    if (master) master.gain.value = muted ? 0 : volume * 0.55;
  }
  // desbloqueia o áudio no primeiro gesto
  ['pointerdown', 'keydown'].forEach((ev) => window.addEventListener(ev, () => ac(), { once: true, capture: true }));

  // escala pentatônica (dó maior) para as cartas: sempre soa bonito
  const PENTA = [0, 2, 4, 7, 9];
  function noteFreq(step, base = 392) { // sol4
    const oct = Math.floor(step / 5);
    const semi = PENTA[((step % 5) + 5) % 5] + 12 * oct;
    return base * Math.pow(2, semi / 12);
  }

  // timbre de marimba/kalimba: seno + parcial agudo curtinho
  function pluck(freq, t0 = 0, { dur = 0.5, gain = 0.5, type = 'sine', bright = 0.18 } = {}) {
    const c = ac(); if (!c || muted) return;
    const t = c.currentTime + t0;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t); o.stop(t + dur + 0.05);
    if (bright > 0) {
      const o2 = c.createOscillator();
      const g2 = c.createGain();
      o2.type = 'sine';
      o2.frequency.setValueAtTime(freq * 4.01, t);
      g2.gain.setValueAtTime(0.0001, t);
      g2.gain.exponentialRampToValueAtTime(gain * bright, t + 0.004);
      g2.gain.exponentialRampToValueAtTime(0.0001, t + Math.min(0.12, dur));
      o2.connect(g2).connect(master);
      o2.start(t); o2.stop(t + 0.2);
    }
  }

  function noise(t0, dur, { gain = 0.15, from = 1800, to = 600, q = 0.8 } = {}) {
    const c = ac(); if (!c || muted) return;
    const t = c.currentTime + t0;
    const len = Math.ceil(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource();
    src.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = 'bandpass'; f.Q.value = q;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.2);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(master);
    src.start(t); src.stop(t + dur);
  }

  const sfx = {
    flip(v = 6, n = 1) {
      noise(0, 0.09, { gain: 0.12, from: 3200, to: 1200 });
      // A face aparece aos 150 ms. O toque grave marca a queda no feltro.
      pluck(noteFreq((v - 1) % 10, 330), 0.15, { dur: 0.36, gain: 0.23 + 0.035 * n });
      pluck(116, 0.31, { dur: 0.11, gain: 0.18, bright: 0.03 });
    },
    match(v = 6) { // segunda carta igual: dois toques subindo
      pluck(noteFreq(v + 2), 0.05, { dur: 0.5, gain: 0.3 });
      pluck(noteFreq(v + 4), 0.14, { dur: 0.6, gain: 0.3 });
    },
    miss() {
      pluck(noteFreq(4, 196), 0, { dur: 0.35, gain: 0.3, type: 'triangle', bright: 0 });
      pluck(noteFreq(2, 196), 0.12, { dur: 0.5, gain: 0.28, type: 'triangle', bright: 0 });
      noise(0.05, 0.25, { gain: 0.05, from: 500, to: 200 });
    },
    trio(v = 6) {
      [0, 2, 4, 5, 7].forEach((s, i) => pluck(noteFreq(v % 5 + s), i * 0.07, { dur: 0.9, gain: 0.3 }));
      [0, 7].forEach((s, i) => pluck(noteFreq(s, 784), 0.42 + i * 0.05, { dur: 1.2, gain: 0.14, bright: 0.4 }));
    },
    win() {
      const mel = [0, 2, 4, 5, 7, 9, 10];
      mel.forEach((s, i) => pluck(noteFreq(s), i * 0.11, { dur: 0.7, gain: 0.3 }));
      [0, 2, 4].forEach((s) => pluck(noteFreq(s + 5, 392), 0.85, { dur: 1.8, gain: 0.22 }));
      [7, 9, 11, 12].forEach((s, i) => pluck(noteFreq(s), 1.0 + i * 0.09, { dur: 1.2, gain: 0.12, bright: 0.5 }));
    },
    lose() {
      [4, 3, 2, 0].forEach((s, i) => pluck(noteFreq(s, 330), i * 0.16, { dur: 0.8, gain: 0.22, type: 'triangle', bright: 0 }));
    },
    yourTurn() {
      pluck(noteFreq(5, 523), 0, { dur: 1.0, gain: 0.22, bright: 0.45 });
      pluck(noteFreq(7, 523), 0.12, { dur: 1.2, gain: 0.2, bright: 0.45 });
    },
    chat() { pluck(noteFreq(8, 523), 0, { dur: 0.18, gain: 0.16, bright: 0.1 }); },
    tick() { pluck(1400, 0, { dur: 0.05, gain: 0.06, bright: 0 }); },
    click() { noise(0, 0.04, { gain: 0.06, from: 2500, to: 1800, q: 2 }); },
    shuffle(spread = 0.6) {
      for (let i = 0; i < 7; i++) {
        const t = i * spread / 6;
        noise(t, 0.095, { gain: 0.09, from: 2800, to: 850 });
        pluck(126 + 7 * i, t + 0.28, { gain: 0.13, dur: 0.09, bright: 0 });
      }
    },
    swap() { noise(0, 0.25, { gain: 0.1, from: 900, to: 2800 }); pluck(noteFreq(6), 0.15, { dur: 0.5, gain: 0.2 }); },
    join() { pluck(noteFreq(2, 523), 0, { dur: 0.3, gain: 0.16 }); pluck(noteFreq(4, 523), 0.08, { dur: 0.4, gain: 0.16 }); },
  };

  // ---------- efeitos visuais ----------
  let canvas = null;
  let cx = null;
  let parts = [];
  let raf = 0;
  function ensureCanvas() {
    if (canvas) return;
    canvas = document.createElement('canvas');
    canvas.className = 'fx-canvas';
    document.body.appendChild(canvas);
    cx = canvas.getContext('2d');
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
      cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    addEventListener('resize', resize);
  }
  const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function loop() {
    cx.clearRect(0, 0, innerWidth, innerHeight);
    parts = parts.filter((p) => p.life > 0);
    for (const p of parts) {
      p.life -= 1;
      p.vy += p.g; p.vx *= p.drag; p.vy *= p.drag;
      p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      const a = Math.min(1, p.life / 30);
      cx.save();
      cx.globalAlpha = a;
      cx.translate(p.x, p.y);
      cx.rotate(p.rot);
      cx.fillStyle = p.color;
      if (p.shape === 'star') {
        cx.beginPath();
        for (let i = 0; i < 10; i++) {
          const r = i % 2 ? p.size * 0.45 : p.size;
          cx.lineTo(Math.cos((i * Math.PI) / 5) * r, Math.sin((i * Math.PI) / 5) * r);
        }
        cx.fill();
      } else if (p.shape === 'heart') {
        cx.font = `${p.size * 2}px serif`;
        cx.fillText('♥', -p.size, p.size);
      } else {
        cx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      }
      cx.restore();
    }
    if (parts.length) raf = requestAnimationFrame(loop);
    else { raf = 0; cx.clearRect(0, 0, innerWidth, innerHeight); }
  }
  function spawn(list) {
    if (reduce()) return;
    ensureCanvas();
    parts.push(...list);
    if (!raf) raf = requestAnimationFrame(loop);
  }
  const COLORS = ['#ffb547', '#41d1a6', '#a78bfa', '#ff8fab', '#7dd3fc', '#fde68a'];
  function burst(x, y, { n = 36, colors = COLORS, speed = 7, shape = 'star', size = 7 } = {}) {
    const list = [];
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2;
      const sp = speed * (0.4 + Math.random());
      list.push({ x, y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 2, g: 0.18, drag: 0.96, life: 55 + Math.random() * 30,
        rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, size: size * (0.6 + Math.random() * 0.8), color: colors[i % colors.length], shape });
    }
    spawn(list);
  }
  function confetti(duration = 2200) {
    if (reduce()) return;
    const end = Date.now() + duration;
    const tick = () => {
      const list = [];
      for (let i = 0; i < 8; i++) {
        list.push({ x: Math.random() * innerWidth, y: -10, vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 3, g: 0.05, drag: 0.995,
          life: 200, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.25, size: 8 + Math.random() * 6,
          color: COLORS[Math.floor(Math.random() * COLORS.length)], shape: Math.random() < 0.15 ? 'heart' : 'rect' });
      }
      spawn(list);
      if (Date.now() < end) setTimeout(tick, 60);
    };
    tick();
  }
  function centerOf(el) {
    if (!el) return { x: innerWidth / 2, y: innerHeight / 2 };
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  function bigText(text, cls = '') {
    if (reduce()) return;
    const el = document.createElement('div');
    el.className = `big-pop ${cls}`;
    el.textContent = text;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1600);
  }

  window.FX = {
    sfx,
    burst,
    confetti,
    centerOf,
    bigText,
    get muted() { return muted; },
    setMuted(m) { muted = !!m; localStorage.setItem('trioweb.muted', muted ? '1' : '0'); ac(); applyVolume(); },
    get volume() { return volume; },
    setVolume(v) { volume = Math.max(0, Math.min(1, v)); localStorage.setItem('trioweb.volume', String(volume)); applyVolume(); },
  };
})();
