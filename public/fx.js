/* TrioWeb - sons (Web Audio, sintetizados) e efeitos visuais */
(() => {
  'use strict';
  let ctx = null;
  let music, clock, beat = 0, nextBeat = 0;
  let jazz = localStorage.getItem('trioweb.jazz') === '1';
  let mix = Number(localStorage.getItem('trioweb.mix') ?? 38);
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
      music = ctx.createGain();
      music.connect(master);
      applyVolume();
      updateMusic();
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
  const reduce = () => document.documentElement.classList.contains('still') || window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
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
      if (p.shape === 'spark') {
        cx.rotate(Math.atan2(p.vy,p.vx));
        const length = Math.hypot(p.vx,p.vy)*3 + 2;
        cx.fillRect(-length,-1,length,2);
        cx.fillStyle = '#fffbea';
        cx.beginPath();
        cx.arc(0,0,1.8,0,Math.PI*2);
        cx.fill();
      } else if (p.shape === 'star') {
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
  function fireworks() {
    const banner = document.querySelector('.banner.win');
    if (!banner || reduce() || document.hidden) return;
    const radius = Math.min(innerWidth * .22, innerHeight * .19, 155);
    [[.22,.32,0],[.76,.24,2],[.55,.48,4],[.25,.21,1],[.78,.42,3]].forEach(([x,y,k],i) => {
      setTimeout(() => {
        if (!banner.isConnected || reduce() || document.hidden) return;
        const sparks = [];
        for (let j=0;j<48;j++) {
          const angle = Math.PI * 2 * j / 48;
          const speed = radius / 22 * (j%2 ? 1 : .58) * (.92 + Math.random()*.16);
          sparks.push({x:x*innerWidth,y:y*innerHeight,vx:Math.cos(angle)*speed,
            vy:Math.sin(angle)*speed-.9,g:.065,drag:.965,life:46+Math.random()*16,
            rot:0,vr:0,color:j%2 ? COLORS[k] : '#fff1b8',shape:'spark'});
        }
        spawn(sparks);
        noise(0,.5,{gain:.09,from:650,to:110});
      }, 180+i*395);
    });
  }

  function gust(previous) {
    const felt = document.querySelector('.felt');
    if (!felt || reduce() || document.hidden || !felt.animate) return;
    const bounds = felt.getBoundingClientRect();
    noise(0,1.15,{gain:.10,from:380,to:1450});
    noise(.32,1.05,{gain:.08,from:1350,to:320});
    const grid = felt.querySelector('.middle');
    const cards = Array.from(grid.children);
    const slots = cards.map(card => [card.offsetLeft, card.offsetTop]);
    const origins = new Map(previous.map((c,i) => [c?.id,slots[i]]));
    grid.inert = true;
    const moves = cards.map((card,i) => {
      const from = origins.get(Number(card.dataset.cid));
      if (!from || card.classList.contains('empty')) return;
      const dx = from[0]-slots[i][0], dy = from[1]-slots[i][1];
      return card.animate([
        {translate:dx+'px '+dy+'px',rotate:'0deg'},
        {translate:(dx*.5+12)+'px '+(dy*.5-18)+'px',rotate:'9deg'},
        {translate:'0 0',rotate:'0deg'}
      ], {duration:620,delay:120*from[0]/bounds.width,easing:'ease-in-out',fill:'backwards'}).finished;
    });
    Promise.allSettled(moves).then(() => { grid.inert = false; });
    const layer = document.createElement('div');
    layer.className = 'breeze';
    layer.setAttribute('aria-hidden','true');
    felt.append(layer);
    for (let i=0;i<12;i++) {
      const leaf = document.createElement('i');
      leaf.style.top = (18+Math.random()*64)+'%';
      layer.append(leaf);
      leaf.animate([0,.25,.5,.75,1].map(t => ({
        transform:'translate('+((bounds.width+90)*t-70)+'px,'+
          (Math.sin(t*6+i)*19)+'px) rotate('+(i%3 ? t*370 : 0)+'deg)',
        opacity: t===0 || t===1 ? 0 : .8
      })),{duration:780+Math.random()*220,delay:i*31});
    }
    setTimeout(() => layer.remove(),1450);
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

  // Oito compassos originais em 4/4. Baixo, piano elétrico e vassourinhas.
  const score = [
    [38, [53,60,64,69], [74,76,77,81]], [43, [53,59,64,69], [79,76,74,71]],
    [36, [52,59,62,67], [72,76,79,83]], [33, [49,55,60,65], [81,77,76,73]],
    [38, [53,57,60,64], [74,77,81,84]], [43, [53,59,62,69], [83,79,76,74]],
    [40, [55,59,62,66], [76,79,83,86]], [33, [49,55,58,64], [85,81,79,76]]
  ];
  function key(midi, at, length, level, type = 'sine') {
    const tone = ctx.createOscillator(), env = ctx.createGain();
    tone.type = type;
    tone.frequency.value = 440 * 2 ** ((midi-69)/12);
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(level, at + .014);
    env.gain.exponentialRampToValueAtTime(.0001, at + length);
    tone.connect(env).connect(music);
    tone.start(at); tone.stop(at + length);
  }
  function scheduleMusic() {
    const gap = 60 / 88;
    if (nextBeat < ctx.currentTime) nextBeat = ctx.currentTime + .025;
    while (nextBeat < ctx.currentTime + .18) {
      const bar = Math.floor(beat / 4) % score.length, i = beat % 4;
      const [root, voicing, phrase] = score[bar];
      const t = nextBeat;
      key([root, root+7, root+12, score[(bar+1)%8][0]-1][i], t, .62, .21, 'triangle');
      if (i === 0 || i === 2) voicing.forEach((n,k) => key(n, t + (i ? .42 : .03) + k*.012, 1.25, .087));
      if ((i+bar)%3 && beat%64 < 48) {
        const onset = t + (i%2 ? gap*.65 : 0);
        key(phrase[i], onset, .82, .102);
        key(phrase[i]+12, onset, .15, .026);
      }
      if (i%2) {
        const brush = ctx.createBufferSource(), filter = ctx.createBiquadFilter();
        brush.buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate*.23), ctx.sampleRate);
        const data = brush.buffer.getChannelData(0);
        for (let j=0;j<data.length;j++) data[j] = (Math.random()-.5)*.15*Math.sin(Math.PI*j/data.length);
        filter.type = 'bandpass'; filter.frequency.value = 3800;
        brush.connect(filter).connect(music); brush.start(t);
      }
      beat++; nextBeat += gap;
    }
  }
  function updateMusic() {
    if (!music) return;
    const play = jazz && !muted && !document.hidden && mix > 0;
    const duck = document.querySelector('.cinema, .wild-scene') ? .18 : 1;
    music.gain.setTargetAtTime(play ? mix/100 * duck : 0, ctx.currentTime, .045);
    if (play && !clock) { scheduleMusic(); clock = setInterval(scheduleMusic, 70); }
    if (!play && clock) { clearInterval(clock); clock = null; }
  }
  document.addEventListener('visibilitychange', updateMusic);

  function closeBid() {
    const stage = document.querySelector('.cinema');
    if (stage) { stage.remove(); updateMusic(); }
  }
  function showBid(name, cards, hit, value) {
    closeBid();
    const stage = document.createElement('section');
    stage.className = 'cinema';
    stage.setAttribute('role','status');
    stage.innerHTML = `<strong></strong><div>${cards}</div><b></b>`;
    stage.querySelector('strong').textContent = 'Cartada de ' + name;
    document.body.append(stage);
    updateMusic();
    pluck(98,0,{dur:.7,gain:.38});
    noise(.12,.29,{gain:.15,from:800,to:3000});
    const reveal = () => {
      if (!stage.isConnected) return;
      stage.querySelector('b').textContent = hit ? 'Trinca de ' + value + '!' : 'Errou e perde a próxima vez';
      if (hit) sfx.trio(value); else sfx.miss();
    };
    if (reduce()) reveal(); else setTimeout(reveal, 690);
    setTimeout(() => { if (stage.isConnected) closeBid(); }, 1850);
  }

  // Mola amortecida. O passo limitado mantém a integração estável em telas lentas.
  let lifted;
  function release() {
    if (!lifted) return;
    const { el, frame } = lifted;
    cancelAnimationFrame(frame);
    el.style.removeProperty('--tilt');
    lifted = null;
  }
  function spring(now) {
    const s = lifted;
    if (!s || !s.el.isConnected || reduce()) return release();
    const dt = Math.min(.024, Math.max(0, (now-s.last)/1000));
    s.last = now;
    for (const k of ['x','y','z']) {
      const v = 'v'+k;
      s[v] += ((s.goal[k]-s[k])*350 - 25*s[v])*dt;
      s[k] += s[v]*dt;
    }
    s.el.style.setProperty('--tilt', 'perspective(480px) translateY(' + (-s.z*8) +
      'px) rotateX(' + s.y + 'deg) rotateY(' + s.x + 'deg) scale(' + (1+s.z*.075) + ')');
    if (['x','y','z'].every(k => Math.abs(s.goal[k]-s[k])<.012 && Math.abs(s['v'+k])<.04)) {
      if (!s.goal.z) release();
      else s.frame = 0;
    } else s.frame = requestAnimationFrame(spring);
  }
  function aim(el,x,y,z) {
    if (lifted?.el !== el) release();
    if (!el) return;
    lifted ||= {el,x:0,y:0,z:0,vx:0,vy:0,vz:0,last:performance.now()};
    lifted.goal = {x,y,z};
    if (!lifted.frame) lifted.frame = requestAnimationFrame(spring);
  }
  document.addEventListener('pointermove', e => {
    if (reduce() || e.pointerType !== 'mouse') return;
    const card = e.target.closest('.card.pick');
    if (!card) { if (lifted?.goal.z) aim(lifted.el,0,0,0); return; }
    const r = card.getBoundingClientRect();
    aim(card, ((e.clientX-r.left)/r.width-.5)*24, (.5-(e.clientY-r.top)/r.height)*22, 1);
  });
  window.addEventListener('blur', release);
  document.addEventListener('pointerdown', release);
  document.addEventListener('pointerout', e => { if (!e.relatedTarget) release(); });

  // Contorno de voz por sílaba: início, duração, frequência base e arco em Hz.
  const calls = {
    macaw: [[.23,.42,710,390],[.79,.55,630,310]],
    monkey: [[.12,.21,385,205],[.36,.18,440,260],[.58,.26,470,340],[.96,.42,360,250]],
    jaguar: [[.09,1.23,86,42],[1.37,.48,65,18]]
  };
  function visitSound(kind) {
    if (muted || document.hidden) return;
    const c = ac();
    if (!c) return;
    const tau = Math.PI * 2;
    const rate = c.sampleRate;
    const voice = c.createBuffer(1, 2 * rate, rate);
    const samples = voice.getChannelData(0);
    for (const [start, length, base, arc] of calls[kind]) {
      let phase = 0, breath = 0;
      const offset = Math.floor(start * rate);
      for (let i = 0; i < length * rate; i++) {
        const t = i / rate, u = t / length;
        const arch = Math.sin(Math.PI * u);
        const air = Math.random() * 2 - 1;
        breath += .09 * (air - breath);
        phase += tau / rate * (base * (1 - .31*u) + arc*arch);
        let value;
        if (kind === 'macaw') {
          const rasp = phase + .52*Math.sin(tau*87*t) + .7*breath;
          value = .24*Math.sin(rasp) + .13*Math.sin(2*rasp) + .07*air;
        } else if (kind === 'monkey') {
          const hoot = phase + .21*Math.sin(tau*15*t);
          value = .42*Math.sin(hoot) + .16*arch*Math.sin(2*hoot) + .1*breath;
        } else {
          const pulse = .74 + .26*Math.sin(tau*(29 - 6*u)*t);
          value = .65*pulse*Math.tanh(3.6*breath + Math.sin(phase) + .48*Math.sin(phase*2.03));
        }
        samples[offset+i] = value * Math.pow(arch, .65);
      }
    }
    const source = c.createBufferSource();
    source.buffer = voice;
    source.connect(master);
    source.start();
    if (kind === 'macaw') for (const t of [0,.26,.52]) noise(t,.21,{gain:.11,from:1700,to:310});
    if (kind === 'monkey') sfx.shuffle(.45);
  }

  window.FX = {
    visitSound, updateMusic,
    showBid, closeBid, reduce, fireworks, gust,
    get jazz() { return jazz; },
    get mix() { return mix; },
    setJazz(on) { jazz = on; localStorage.setItem('trioweb.jazz', Number(on)); ac(); updateMusic(); },
    setMix(n) { mix = n; localStorage.setItem('trioweb.mix', n); updateMusic(); },
    sfx,
    burst,
    confetti,
    centerOf,
    bigText,
    get muted() { return muted; },
    setMuted(m) { muted = !!m; localStorage.setItem('trioweb.muted', muted ? '1' : '0'); ac(); applyVolume(); updateMusic(); },
    get volume() { return volume; },
    setVolume(v) { volume = Math.max(0, Math.min(1, v)); localStorage.setItem('trioweb.volume', String(volume)); applyVolume(); },
  };
})();
