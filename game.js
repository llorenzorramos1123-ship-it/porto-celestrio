/* =====================================================================
   PORTO CELESTE — A MARÉ SEMPRE VOLTA
   Jogo 3D de mundo aberto para navegador (HTML5 + Three.js)
   Arquivo: game.js — toda a lógica do jogo.

   Índice dos sistemas (procure pelos títulos "=== SEÇÃO"):
    1. Utilidades, configurações e salvamento
    2. Áudio procedural (Web Audio)
    3. Texturas procedurais (canvas)
    4. Geração da cidade (ruas, prédios, colisão, pontos importantes)
    5. Céu, ciclo dia/noite e clima
    6. Modelos humanos e animação
    7. Veículos (modelos e física)
    8. Partículas, explosões e efeitos
    9. Jogador, câmera e combate
   10. NPCs: pedestres, trânsito, polícia e inimigos
   11. Sistema criminal (procurado, crimes, perfil)
   12. Itens, lojas, garagem
   13. Diálogos e cenas
   14. Missões (história, secundárias, finais)
   15. Interface: HUD, mini-mapa, GPS, menus
   16. Controles (teclado, mouse, toque)
   17. Loop principal e inicialização
   ===================================================================== */
import * as THREE from 'three';

/* === SEÇÃO 1: UTILIDADES, CONFIGURAÇÕES E SALVAMENTO ================= */
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const randi = (a, b) => Math.floor(a + Math.random() * (b - a + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const wrapAngle = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
const dist2D = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
const fmtMoney = (n) => '$' + Math.floor(n).toLocaleString('pt-BR');
const fmtTime = (s) => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const srand = mulberry32(20261210);
const srange = (a, b) => a + srand() * (b - a);
const spick = (arr) => arr[Math.floor(srand() * arr.length)];
const IS_TOUCH = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches);

const SETTINGS_KEY = 'portoceleste_settings_v1';
const SAVE_KEY = 'portoceleste_save_v1';
function loadJSON(k) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
function saveJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }

const DEFAULT_SETTINGS = {
  master: 0.8, music: 0.45, sfx: 0.85,
  quality: IS_TOUCH ? 'baixa' : 'media',
  shadows: !IS_TOUCH, drawDist: IS_TOUCH ? 300 : 430,
  sens: 1.0, invertY: false, traffic: IS_TOUCH ? 0.7 : 1.0,
  dayMinutes: 24, aimAssist: true
};
const settings = Object.assign({}, DEFAULT_SETTINGS, loadJSON(SETTINGS_KEY) || {});
function saveSettings() { saveJSON(SETTINGS_KEY, settings); }

/* Estado global do jogo */
const G = {
  state: 'loading',        // loading | menu | playing | paused | ending
  time: 9.5,               // hora do dia (0-24)
  weather: 'limpo', weatherNext: 'limpo', weatherTimer: 240, cloud: 0, rain: 0, forcedWeather: null,
  timeScale: 1, slowmo: 0,
  cine: false,             // cena/diálogo controlando a câmera
  inputLocked: false,
  shake: 0,
  elapsed: 0,
  lastAutosave: 0,
  waypoint: null,          // {x,z} marcado no mapa
  profile: null            // dados salváveis
};

function newProfile(name) {
  return {
    v: 1, name: name || 'Léo Vargas',
    money: 300, xp: 0, rep: 0, karma: 0,
    health: 100, armor: 0,
    pos: [0, 0], heading: 0,
    time: 9.5, weather: 'limpo',
    done: [],               // missões concluídas (ids)
    flags: {},              // escolhas da história
    fitas: [],              // colecionáveis secretos
    garage: [{ model: 'compacto', color: '#8a1c1c', upg: { engine: 0, brakes: 0, armor: 0 } }],
    clothes: { shirt: '#d8d8d8', jacket: '#3b2a1e', pants: '#2b3446', shoes: '#1a1a1a', hat: 'none', hatColor: '#222222', glasses: false },
    owned: { shirt: ['#d8d8d8'], jacket: ['none', '#3b2a1e'], pants: ['#2b3446'], hat: ['none'] },
    weapons: { pistola: { owned: false, ammo: 0 }, smg: { owned: false, ammo: 0 } },
    stats: { playTime: 0, distFoot: 0, distCar: 0, carsStolen: 0, pedsHit: 0, shots: 0, kos: 0, copsKo: 0, escapes: 0, arrests: 0, deaths: 0, maxWanted: 0, explosions: 0, earned: 0, spent: 0, deliveries: 0, races: 0, chops: 0 },
    crimes: {},             // tipo -> quantidade
    crimeLog: [],           // [{d: dia, h: hora, t: tipo}]
    endings: [],
    completed: false,
    day: 1,
    lastMission: null
  };
}
function saveGame(silent) {
  const p = G.profile; if (!p || G.state === 'menu') return false;
  if (typeof Player !== 'undefined' && Player.human) {
    const ref = Player.vehicle ? Player.vehicle.pos : Player.pos;
    let x = ref.x, z = ref.z;
    if (Missions.active) { const s = Missions.active.safePos || PLACES.oficina; x = s.x; z = s.z; }
    p.pos = [x, z]; p.heading = Player.heading;
    p.health = Player.health; p.armor = Player.armor;
  }
  p.time = G.time; p.weather = G.weather;
  const ok = saveJSON(SAVE_KEY, p);
  if (!silent) UI.note(ok ? '💾 Jogo salvo.' : '⚠ Não foi possível salvar (armazenamento bloqueado).', ok ? 'good' : 'bad');
  return ok;
}
function hasSave() { const s = loadJSON(SAVE_KEY); return !!(s && s.v === 1); }

/* === SEÇÃO 2: ÁUDIO PROCEDURAL ===================================== */
const SFX = {
  ctx: null, master: null, sfxG: null, musG: null, noise: null,
  engine: null, siren: null, rainN: null,
  mus: { mode: 'off', next: 0, step: 0, bar: 0 },
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    let ctx; try { ctx = this.ctx = new AC(); } catch (e) { return; }
    this.master = ctx.createGain(); this.master.connect(ctx.destination);
    this.sfxG = ctx.createGain(); this.sfxG.connect(this.master);
    this.musG = ctx.createGain(); this.musG.connect(this.master);
    this.applyVolumes();
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    // motor
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth';
    const o2 = ctx.createOscillator(); o2.type = 'square';
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500; lp.Q.value = 2;
    const g = ctx.createGain(); g.gain.value = 0;
    o1.connect(lp); o2.connect(lp); lp.connect(g); g.connect(this.sfxG); o1.start(); o2.start();
    this.engine = { o1, o2, lp, g };
    // sirene
    const so = ctx.createOscillator(); so.type = 'triangle'; so.frequency.value = 800;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.55; const lg = ctx.createGain(); lg.gain.value = 280;
    lfo.connect(lg); lg.connect(so.frequency);
    const sg = ctx.createGain(); sg.gain.value = 0; so.connect(sg); sg.connect(this.sfxG); so.start(); lfo.start();
    this.siren = { so, sg };
    // chuva
    const rs = ctx.createBufferSource(); rs.buffer = buf; rs.loop = true;
    const rf = ctx.createBiquadFilter(); rf.type = 'bandpass'; rf.frequency.value = 3000; rf.Q.value = 0.4;
    const rg = ctx.createGain(); rg.gain.value = 0; rs.connect(rf); rf.connect(rg); rg.connect(this.sfxG); rs.start();
    this.rainN = rg;
    this.mus.next = ctx.currentTime + 0.1;
  },
  applyVolumes() {
    if (!this.ctx) return;
    this.master.gain.value = settings.master; this.sfxG.gain.value = settings.sfx; this.musG.gain.value = settings.music * 0.55;
  },
  setEngine(on, rpm, load) {
    if (!this.ctx) return; const t = this.ctx.currentTime, e = this.engine;
    e.g.gain.setTargetAtTime(on ? 0.05 + 0.05 * load : 0, t, 0.08);
    const f = 38 + rpm * 120;
    e.o1.frequency.setTargetAtTime(f, t, 0.05); e.o2.frequency.setTargetAtTime(f * 0.5 + 2, t, 0.05);
    e.lp.frequency.setTargetAtTime(300 + rpm * 1500, t, 0.05);
  },
  setSiren(v) { if (this.ctx) this.siren.sg.gain.setTargetAtTime(v * 0.06, this.ctx.currentTime, 0.2); },
  setRain(v) { if (this.ctx) this.rainN.gain.setTargetAtTime(v * 0.12, this.ctx.currentTime, 0.5); },
  burst(dur, freq, q, vol, type = 'lowpass', when = 0) {
    if (!this.ctx || vol <= 0.001) return; const ctx = this.ctx, t = ctx.currentTime + when;
    const s = ctx.createBufferSource(); s.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.sfxG); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  },
  tone(freq, dur, type, vol, slide, when = 0, dest) {
    if (!this.ctx || vol <= 0.001) return; const ctx = this.ctx, t = ctx.currentTime + when;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(dest || this.sfxG); o.start(t); o.stop(t + dur + 0.05);
  },
  att(pos) { if (!pos || typeof camera === 'undefined') return 1; const d = camera.position.distanceTo(pos); return clamp(1 - d / 220, 0, 1) ** 1.5; },
  shot(pos, kind) { const a = this.att(pos); if (kind === 'smg') { this.burst(0.09, 2400, 0.8, 0.35 * a); this.tone(160, 0.06, 'square', 0.12 * a, 60); } else { this.burst(0.18, 1700, 0.8, 0.55 * a); this.tone(130, 0.1, 'square', 0.2 * a, 40); } },
  explosion(pos) { const a = Math.max(0.15, this.att(pos)); this.burst(1.8, 380, 0.4, 1.0 * a); this.tone(70, 1.2, 'sine', 0.7 * a, 22); this.burst(0.5, 1500, 0.5, 0.4 * a, 'highpass'); },
  punch() { this.burst(0.07, 900, 1, 0.35); this.tone(110, 0.08, 'sine', 0.35, 45); },
  crash(i) { this.burst(0.3, 600, 0.6, clamp(i, 0.1, 0.9)); this.tone(80, 0.2, 'square', 0.1 * i, 40); },
  horn() { this.tone(370, 0.32, 'square', 0.08); this.tone(466, 0.32, 'square', 0.07); },
  pickup() { this.tone(880, 0.09, 'sine', 0.2); this.tone(1320, 0.14, 'sine', 0.2, null, 0.08); },
  click() { this.tone(640, 0.04, 'square', 0.05); },
  cash() { this.tone(1046, 0.08, 'triangle', 0.18); this.tone(1568, 0.16, 'triangle', 0.18, null, 0.07); },
  success() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.17, null, i * 0.11)); },
  fail() { [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.4, 'sawtooth', 0.09, null, i * 0.14)); },
  thunder() { this.burst(3.2, 150, 0.3, 0.9, 'lowpass', 0.3); this.burst(1.2, 600, 0.3, 0.25, 'lowpass', 0.25); },
  hurt() { this.tone(220, 0.12, 'sawtooth', 0.12, 110); },
  // ----- música procedural -----
  updateMusic() {
    if (!this.ctx) return; const m = this.mus, ctx = this.ctx;
    let mode = 'off';
    if (G.state === 'menu' || G.state === 'ending') mode = 'menu';
    else if (G.state === 'playing' || G.state === 'paused') {
      const tense = (Wanted.level >= 2) || (Missions.active && Missions.active.def.tense);
      if (tense) mode = 'tense'; else if (Player.vehicle && Player.radio) mode = 'radio';
    }
    m.mode = mode; if (mode === 'off') { m.next = ctx.currentTime + 0.05; return; }
    const bpm = mode === 'tense' ? 128 : mode === 'radio' ? 104 : 80;
    const st = 60 / bpm / 4;
    if (m.next < ctx.currentTime - 0.5) m.next = ctx.currentTime + 0.05;
    while (m.next < ctx.currentTime + 0.2) { this.playStep(m.step, m.next - ctx.currentTime, mode, st); m.next += st; m.step = (m.step + 1) % 64; }
  },
  playStep(step, when, mode, st) {
    const prog = mode === 'tense' ? [[57, 60, 64], [53, 57, 60], [55, 58, 62], [52, 56, 59]] : [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
    const ch = prog[Math.floor(step / 16) % 4];
    const mf = (n) => 440 * Math.pow(2, (n - 69) / 12);
    const d = this.musG, s16 = step % 16;
    if (mode === 'menu') {
      if (s16 === 0) ch.forEach(n => this.tone(mf(n), st * 15, 'sine', 0.05, null, when, d));
      if (step % 2 === 0) this.tone(mf(ch[(step / 2) % 3] + 12), st * 3, 'triangle', 0.035, null, when, d);
      if (s16 === 0 || s16 === 8) this.tone(mf(ch[0] - 24), st * 7, 'sine', 0.09, null, when, d);
      return;
    }
    // bumbo / caixa / chimbal
    if (mode === 'tense' ? step % 4 === 0 : (s16 === 0 || s16 === 10)) this.tone(110, 0.18, 'sine', 0.35, 40, when, d);
    if (s16 === 4 || s16 === 12) { if (this.noise) { const ctx = this.ctx, t = ctx.currentTime + when; const s = ctx.createBufferSource(); s.buffer = this.noise; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800; const g = ctx.createGain(); g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.15); s.connect(f); f.connect(g); g.connect(d); s.start(t, Math.random()); s.stop(t + 0.2); } }
    if (step % 2 === 1) { const ctx = this.ctx, t = ctx.currentTime + when; const s = ctx.createBufferSource(); s.buffer = this.noise; const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000; const g = ctx.createGain(); g.gain.setValueAtTime(0.03, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05); s.connect(f); f.connect(g); g.connect(d); s.start(t, Math.random()); s.stop(t + 0.08); }
    // baixo
    const bassPat = mode === 'tense' ? [1, 0, 1, 0, 1, 0, 1, 1, 1, 0, 1, 0, 1, 0, 1, 1] : [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 0];
    if (bassPat[s16]) this.tone(mf(ch[0] - 24), st * 1.6, 'sawtooth', 0.06, null, when, d);
    // acordes / arpejo
    if (s16 === 0) ch.forEach(n => this.tone(mf(n), st * 14, 'triangle', 0.025, null, when, d));
    if (mode === 'radio' && (s16 === 6 || s16 === 14)) this.tone(mf(ch[2] + 12), st * 2, 'square', 0.02, null, when, d);
    if (mode === 'tense' && step % 2 === 0) this.tone(mf(ch[(step / 2) % 3] + 12), st, 'square', 0.018, null, when, d);
  }
};

/* === SEÇÃO 3: TEXTURAS PROCEDURAIS ================================= */
function canvasTex(w, h, draw, repeat = true, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = 4;
  return t;
}
function noiseFill(g, w, h, base, amount, count) {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < count; i++) {
    const v = Math.random() * amount - amount / 2;
    g.fillStyle = v > 0 ? `rgba(255,255,255,${v / 255})` : `rgba(0,0,0,${-v / 255})`;
    g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
}
/* Fachadas: cada textura representa um bloco de N janelas x N andares. */
const FACADES = {};
function makeFacade(key, opt) {
  const S = 512, cols = opt.cols, rows = opt.rows, cw = S / cols, rh = S / rows;
  const lit = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) lit.push(Math.random() < opt.litChance);
  const map = canvasTex(S, S, (g) => {
    noiseFill(g, S, S, opt.wall, 26, 2500);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const x = c * cw + cw * opt.mx, y = r * rh + rh * opt.my, w = cw * (1 - opt.mx * 2), h = rh * (1 - opt.my * 2);
      if (opt.ledge) { g.fillStyle = opt.ledge; g.fillRect(c * cw, r * rh + rh - 6, cw, 6); }
      const gr = g.createLinearGradient(x, y, x + w, y + h);
      gr.addColorStop(0, opt.glassA); gr.addColorStop(1, opt.glassB);
      g.fillStyle = gr; g.fillRect(x, y, w, h);
      g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(x + 2, y + 2, w * 0.35, h - 4);
      if (opt.frame) { g.strokeStyle = opt.frame; g.lineWidth = 3; g.strokeRect(x, y, w, h); g.beginPath(); g.moveTo(x + w / 2, y); g.lineTo(x + w / 2, y + h); g.stroke(); }
    }
  });
  const emi = canvasTex(S, S, (g) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      if (!lit[r * cols + c]) continue;
      const x = c * cw + cw * opt.mx, y = r * rh + rh * opt.my, w = cw * (1 - opt.mx * 2), h = rh * (1 - opt.my * 2);
      g.fillStyle = pick(['#ffd9a0', '#ffe8c0', '#fff3d6', '#cfe6ff', '#ffc890']); g.fillRect(x + 2, y + 2, w - 4, h - 4);
    }
  });
  FACADES[key] = { map, emi, tw: opt.tw, th: opt.th };
}
function buildTextures() {
  makeFacade('glass', { cols: 8, rows: 8, tw: 24, th: 28, wall: '#3c4a5a', glassA: '#5f86a8', glassB: '#22364d', mx: 0.04, my: 0.08, litChance: 0.35, frame: '#2b3644' });
  makeFacade('office', { cols: 8, rows: 8, tw: 24, th: 28, wall: '#b9ad97', glassA: '#4f6175', glassB: '#26303c', mx: 0.18, my: 0.22, litChance: 0.3, ledge: '#9c917c' });
  makeFacade('brick', { cols: 6, rows: 8, tw: 21, th: 28, wall: '#8a4a36', glassA: '#566a7e', glassB: '#1f2a36', mx: 0.22, my: 0.24, litChance: 0.4, frame: '#e8e0d0' });
  makeFacade('house', { cols: 3, rows: 2, tw: 9, th: 6, wall: '#e8dcc6', glassA: '#6e8aa5', glassB: '#2a3a4c', mx: 0.3, my: 0.28, litChance: 0.5, frame: '#ffffff' });
  makeFacade('warehouse', { cols: 4, rows: 2, tw: 24, th: 12, wall: '#7f8a90', glassA: '#4c5b66', glassB: '#2a333a', mx: 0.36, my: 0.38, litChance: 0.2, ledge: '#6c757a' });
  // ondulação de galpão
  const wh = FACADES.warehouse.map.image.getContext('2d');
  for (let x = 0; x < 512; x += 8) { wh.fillStyle = 'rgba(0,0,0,0.12)'; wh.fillRect(x, 0, 3, 512); }
  FACADES.warehouse.map.needsUpdate = true;
  TEX.asphalt = canvasTex(256, 256, (g) => noiseFill(g, 256, 256, '#3a3d42', 40, 9000));
  TEX.sidewalk = canvasTex(256, 256, (g) => {
    noiseFill(g, 256, 256, '#a3a29c', 22, 3000);
    g.strokeStyle = 'rgba(60,60,60,0.35)'; g.lineWidth = 2;
    for (let i = 0; i <= 256; i += 64) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(256, i); g.stroke(); }
  });
  TEX.grass = canvasTex(256, 256, (g) => { noiseFill(g, 256, 256, '#4f7a35', 50, 12000); for (let i = 0; i < 600; i++) { g.fillStyle = `rgba(${randi(60, 120)},${randi(110, 160)},${randi(40, 70)},0.5)`; g.fillRect(Math.random() * 256, Math.random() * 256, 1, 4); } });
  TEX.concrete = canvasTex(256, 256, (g) => { noiseFill(g, 256, 256, '#8d8c87', 30, 6000); g.strokeStyle = 'rgba(0,0,0,0.15)'; g.strokeRect(0, 0, 256, 256); });
  TEX.water = canvasTex(256, 256, (g) => { noiseFill(g, 256, 256, '#1d4b6b', 30, 4000); for (let i = 0; i < 140; i++) { g.strokeStyle = 'rgba(180,220,255,0.12)'; g.beginPath(); const x = Math.random() * 256, y = Math.random() * 256; g.moveTo(x, y); g.quadraticCurveTo(x + 10, y - 3, x + 20, y); g.stroke(); } });
  TEX.glow = canvasTex(128, 128, (g) => { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,220,160,0.9)'); gr.addColorStop(0.4, 'rgba(255,200,120,0.35)'); gr.addColorStop(1, 'rgba(255,200,120,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }, false);
}
const TEX = {};
function signTexture(text, bg, fg, w = 512, h = 128, font = 'bold 64px Arial') {
  return canvasTex(w, h, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.strokeStyle = fg; g.lineWidth = 6; g.strokeRect(6, 6, w - 12, h - 12);
    g.fillStyle = fg; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
    let fs = parseInt(font.match(/(\d+)px/)[1]);
    while (fs > 14 && g.measureText(text).width > w * 0.88) { fs -= 2; g.font = font.replace(/\d+px/, fs + 'px'); }
    g.fillText(text, w / 2, h / 2 + 4);
  }, false);
}

/* === SEÇÃO 4: GERAÇÃO DA CIDADE ===================================== */
const N = 10, CELL = 80, ROAD = 16, HALF = 400, SEA_Z = 409;
const np = (i) => -HALF + i * CELL;
function blockRect(bx, bz) { return { x0: np(bx) + ROAD / 2, x1: np(bx + 1) - ROAD / 2, z0: np(bz) + ROAD / 2, z1: np(bz + 1) - ROAD / 2 }; }
function blockCenter(bx, bz) { return { x: np(bx) + CELL / 2, z: np(bz) + CELL / 2 }; }
function blockAt(x, z) {
  const bx = Math.floor((x + HALF) / CELL), bz = Math.floor((z + HALF) / CELL);
  if (bx < 0 || bz < 0 || bx >= N || bz >= N) return null;
  const r = blockRect(bx, bz);
  if (x < r.x0 || x > r.x1 || z < r.z0 || z > r.z1) return null;
  return { bx, bz };
}
const onPier = (x, z) => x > 336 && x < 384 && z > SEA_Z - 1 && z < 478;
const groundY = (x, z) => (blockAt(x, z) || onPier(x, z)) ? 0.2 : 0;

/* ---------- Colisão (AABBs em grade espacial) ---------- */
const Colliders = {
  list: [], grid: new Map(), CS: 16, qid: 0, tmp: [],
  key(cx, cz) { return (cx + 500) * 2000 + (cz + 500); },
  add(x0, z0, x1, z1, h = 100, tag = 'b') {
    const c = { x0: Math.min(x0, x1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), z1: Math.max(z0, z1), h, tag, _q: 0, alive: true };
    this.list.push(c);
    const cs = this.CS;
    for (let cx = Math.floor(c.x0 / cs); cx <= Math.floor(c.x1 / cs); cx++)
      for (let cz = Math.floor(c.z0 / cs); cz <= Math.floor(c.z1 / cs); cz++) {
        const k = this.key(cx, cz); let a = this.grid.get(k); if (!a) { a = []; this.grid.set(k, a); } a.push(c);
      }
    return c;
  },
  query(x, z, r) {
    const out = this.tmp; out.length = 0; this.qid++;
    const cs = this.CS;
    for (let cx = Math.floor((x - r) / cs); cx <= Math.floor((x + r) / cs); cx++)
      for (let cz = Math.floor((z - r) / cs); cz <= Math.floor((z + r) / cs); cz++) {
        const a = this.grid.get(this.key(cx, cz)); if (!a) continue;
        for (const c of a) if (c._q !== this.qid && c.alive) { c._q = this.qid; out.push(c); }
      }
    return out;
  },
  /* Empurra um círculo (p.x,p.z,r) para fora das caixas. Retorna normal média. */
  resolve(p, r, yBottom = 0) {
    let hit = false, nx = 0, nz = 0;
    const arr = this.query(p.x, p.z, r + 1);
    for (let i = 0; i < arr.length; i++) {
      const c = arr[i]; if (yBottom >= c.h - 0.05) continue;
      const cx = clamp(p.x, c.x0, c.x1), cz = clamp(p.z, c.z0, c.z1);
      let dx = p.x - cx, dz = p.z - cz; const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      hit = true;
      if (d2 < 1e-8) {
        const l = p.x - c.x0, rr = c.x1 - p.x, t = p.z - c.z0, b = c.z1 - p.z, m = Math.min(l, rr, t, b);
        if (m === l) { p.x = c.x0 - r; nx -= 1; } else if (m === rr) { p.x = c.x1 + r; nx += 1; }
        else if (m === t) { p.z = c.z0 - r; nz -= 1; } else { p.z = c.z1 + r; nz += 1; }
      } else {
        const d = Math.sqrt(d2), push = r - d; dx /= d; dz /= d;
        p.x += dx * push; p.z += dz * push; nx += dx; nz += dz;
      }
    }
    const l = Math.hypot(nx, nz) || 1;
    return { hit, nx: nx / l, nz: nz / l };
  },
  inside(x, y, z, pad = 0) {
    const arr = this.query(x, z, pad + 0.1);
    for (const c of arr) if (y < c.h && x > c.x0 - pad && x < c.x1 + pad && z > c.z0 - pad && z < c.z1 + pad) return true;
    return false;
  },
  /* Linha de visão aproximada (amostragem) */
  blocked(ax, az, bx, bz, y = 1.6) {
    const d = Math.hypot(bx - ax, bz - az), steps = Math.ceil(d / 3);
    for (let i = 1; i < steps; i++) { const t = i / steps; if (this.inside(ax + (bx - ax) * t, y, az + (bz - az) * t)) return true; }
    return false;
  },
  /* Raio 3D: retorna distância até a primeira parede (aprox. 0.5m) */
  ray(o, d, maxD) {
    for (let t = 0.5; t < maxD; t += 0.5) {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
      if (y < groundY(x, z) - 0.05) return t;
      if (this.inside(x, y, z)) return t;
    }
    return maxD;
  }
};

/* ---------- Lotes de geometria mesclada ---------- */
const _c = new THREE.Color();
class Batch {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; }
  _push(v, nrm, uv, col) { this.p.push(v[0], v[1], v[2]); this.n.push(nrm[0], nrm[1], nrm[2]); this.u.push(uv[0], uv[1]); this.c.push(col.r, col.g, col.b); }
  quad(a, b, c, d, nrm, uv, col) {
    uv = uv || [[0, 0], [1, 0], [1, 1], [0, 1]];
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    if (cr[0] * nrm[0] + cr[1] * nrm[1] + cr[2] * nrm[2] < 0) { [b, d] = [d, b]; uv = [uv[0], uv[3], uv[2], uv[1]]; }
    this._push(a, nrm, uv[0], col); this._push(b, nrm, uv[1], col); this._push(c, nrm, uv[2], col);
    this._push(a, nrm, uv[0], col); this._push(c, nrm, uv[2], col); this._push(d, nrm, uv[3], col);
  }
  tri(a, b, c, nrm, col) {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    if (cr[0] * nrm[0] + cr[1] * nrm[1] + cr[2] * nrm[2] < 0) [b, c] = [c, b];
    this._push(a, nrm, [0, 0], col); this._push(b, nrm, [1, 0], col); this._push(c, nrm, [0.5, 1], col);
  }
  addGeo(geo, color, matrix) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (matrix) g.applyMatrix4(matrix);
    const P = g.attributes.position.array, Nn = g.attributes.normal.array, U = g.attributes.uv ? g.attributes.uv.array : null;
    _c.set(color);
    for (let i = 0; i < P.length / 3; i++) {
      this.p.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); this.n.push(Nn[i * 3], Nn[i * 3 + 1], Nn[i * 3 + 2]);
      this.u.push(U ? U[i * 2] : 0, U ? U[i * 2 + 1] : 0); this.c.push(_c.r, _c.g, _c.b);
    }
    g.dispose();
  }
  box(x, y, z, w, h, d, color, rotY = 0) {
    const g = new THREE.BoxGeometry(w, h, d); const m = new THREE.Matrix4().makeRotationY(rotY).setPosition(x, y, z);
    this.addGeo(g, color, m); g.dispose();
  }
  build(mat, shadows = true) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.castShadow = shadows; m.receiveShadow = true; m.matrixAutoUpdate = false; m.updateMatrix();
    return m;
  }
}

/* ---------- Tipos de quarteirão ---------- */
const SPECIAL = {
  '0,0': 'prison', '2,6': 'oficina', '1,3': 'bar', '5,4': 'valente', '6,2': 'police', '3,1': 'hospital',
  '4,2': 'clothes', '7,6': 'dealer', '8,3': 'arsenal', '3,7': 'gas', '7,1': 'gas', '2,4': 'park',
  '5,9': 'armazem', '9,9': 'farol', '1,8': 'depot', '6,8': 'corvos', '8,5': 'parking'
};
function districtOf(bx, bz) {
  if (bz === 9 || (bx >= 8 && bz >= 7)) return 'port';
  if (bx >= 3 && bx <= 6 && bz >= 3 && bz <= 6) return 'downtown';
  if ((bx <= 2 && bz >= 1) || (bz <= 1 && bx <= 4 && bx >= 1)) return 'residential';
  return 'commercial';
}
const PLACES = {};
const BLOCKS = [];
const MAPDRAW = { blocks: [], rects: [], dots: [] };
const PARK_SPOTS = [];    // vagas de estacionamento (carros parados)
const LAMPS = [], TREES = [], CONTAINERS = [];
const EXPLOSIVE_SPOTS = [];
const SIGNS = [];
let cityGroup;
const B = {};             // lotes
const MAT = {};

function placeAt(key, x, z, label, icon, color) { PLACES[key] = { x, z, label, icon, color }; return PLACES[key]; }

function addBuilding(x0, z0, x1, z1, h, style, tint, opts = {}) {
  const F = FACADES[style], b = B['f_' + style];
  const col = new THREE.Color(tint);
  const off = Math.floor(srand() * 8) / 8, voff = opts.voff || 0;
  const y0 = opts.y0 || 0;
  const faces = [
    { a: [x0, y0, z0], b: [x1, y0, z0], c: [x1, h, z0], d: [x0, h, z0], n: [0, 0, -1], L: x1 - x0 },
    { a: [x1, y0, z1], b: [x0, y0, z1], c: [x0, h, z1], d: [x1, h, z1], n: [0, 0, 1], L: x1 - x0 },
    { a: [x0, y0, z1], b: [x0, y0, z0], c: [x0, h, z0], d: [x0, h, z1], n: [-1, 0, 0], L: z1 - z0 },
    { a: [x1, y0, z0], b: [x1, y0, z1], c: [x1, h, z1], d: [x1, h, z0], n: [1, 0, 0], L: z1 - z0 }
  ];
  for (const f of faces) {
    const u1 = off + f.L / F.tw, v0 = voff + y0 / F.th, v1 = voff + h / F.th;
    b.quad(f.a, f.b, f.c, f.d, f.n, [[off, v0], [u1, v0], [u1, v1], [off, v1]], col);
  }
  if (opts.pitched) {
    const rc = new THREE.Color(opts.roofColor || '#7a3b2e'), o = 0.5, rh = opts.rh || 3;
    const X0 = x0 - o, X1 = x1 + o, Z0 = z0 - o, Z1 = z1 + o;
    if (x1 - x0 >= z1 - z0) {
      const zm = (z0 + z1) / 2;
      B.roofTiles.quad([X0, h, Z0], [X1, h, Z0], [X1, h + rh, zm], [X0, h + rh, zm], [0, 0.7, -0.7], null, rc);
      B.roofTiles.quad([X1, h, Z1], [X0, h, Z1], [X0, h + rh, zm], [X1, h + rh, zm], [0, 0.7, 0.7], null, rc);
      B.props.tri([x0, h, z0], [x0, h, z1], [x0, h + rh, zm], [-1, 0, 0], col);
      B.props.tri([x1, h, z1], [x1, h, z0], [x1, h + rh, zm], [1, 0, 0], col);
    } else {
      const xm = (x0 + x1) / 2;
      B.roofTiles.quad([X0, h, Z1], [X0, h, Z0], [xm, h + rh, Z0], [xm, h + rh, Z1], [-0.7, 0.7, 0], null, rc);
      B.roofTiles.quad([X1, h, Z0], [X1, h, Z1], [xm, h + rh, Z1], [xm, h + rh, Z0], [0.7, 0.7, 0], null, rc);
      B.props.tri([x0, h, z0], [x1, h, z0], [xm, h + rh, z0], [0, 0, -1], col);
      B.props.tri([x1, h, z1], [x0, h, z1], [xm, h + rh, z1], [0, 0, 1], col);
    }
  } else {
    const rc = new THREE.Color(opts.roofColor || '#4a4d52');
    B.roof.quad([x0, h, z0], [x1, h, z0], [x1, h, z1], [x0, h, z1], [0, 1, 0], [[x0 / 8, z0 / 8], [x1 / 8, z0 / 8], [x1 / 8, z1 / 8], [x0 / 8, z1 / 8]], rc);
    // parapeito
    const pc = '#5d6168';
    B.props.box((x0 + x1) / 2, h + 0.4, z0 + 0.2, x1 - x0, 0.8, 0.4, pc);
    B.props.box((x0 + x1) / 2, h + 0.4, z1 - 0.2, x1 - x0, 0.8, 0.4, pc);
    B.props.box(x0 + 0.2, h + 0.4, (z0 + z1) / 2, 0.4, 0.8, z1 - z0, pc);
    B.props.box(x1 - 0.2, h + 0.4, (z0 + z1) / 2, 0.4, 0.8, z1 - z0, pc);
    if (h > 12 && !opts.noRoofProps) {
      for (let i = 0; i < 2; i++) B.props.box(srange(x0 + 3, x1 - 3), h + 1, srange(z0 + 3, z1 - 3), srange(2, 4), 2, srange(2, 4), '#8a8f96');
      if (h > 40 && srand() < 0.5) B.props.box((x0 + x1) / 2, h + 4, (z0 + z1) / 2, 0.3, 8, 0.3, '#aaa');
    }
  }
  if (!opts.noCollide) Colliders.add(x0, z0, x1, z1, h + (opts.pitched ? 2 : 0.8));
  MAPDRAW.rects.push({ x0, z0, x1, z1, c: opts.mapColor || (style === 'house' ? '#6b5a4a' : '#3d4452') });
}
function addSign(text, x, y, z, rotY, w, h, bg, fg, glow) {
  const tex = signTexture(text, bg, fg, 512, 128, `bold ${Math.min(70, Math.floor(900 / Math.max(6, text.length)))}px Arial`);
  const mat = glow ? new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }) : new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.15 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  m.position.set(x, y, z); m.rotation.y = rotY; cityGroup.add(m); SIGNS.push(m);
  return m;
}
function addTree(x, z, s = 1) { TREES.push({ x, z, s: s * srange(0.8, 1.25), c: srand() }); Colliders.add(x - 0.35, z - 0.35, x + 0.35, z + 0.35, 6, 'tree'); }
function addLampsForBlock(r) {
  const step = 21;
  for (let x = r.x0 + 10; x <= r.x1 - 8; x += step) { LAMPS.push({ x, z: r.z0 + 0.6, ry: 0 }); LAMPS.push({ x, z: r.z1 - 0.6, ry: Math.PI }); }
  for (let z = r.z0 + 10; z <= r.z1 - 8; z += step) { LAMPS.push({ x: r.x0 + 0.6, z, ry: Math.PI / 2 }); LAMPS.push({ x: r.x1 - 0.6, z, ry: -Math.PI / 2 }); }
}
function addContainerStack(x, z, rotY, levels) {
  const colors = ['#b8432f', '#2f6db8', '#2f9a5c', '#c9a227', '#7d3fb8', '#c46a2a', '#3d8a8f'];
  for (let l = 0; l < levels; l++) CONTAINERS.push({ x, z, y: 1.3 + l * 2.6, ry: rotY, c: spick(colors) });
  const hw = rotY === 0 ? 6.1 : 1.25, hd = rotY === 0 ? 1.25 : 6.1;
  Colliders.add(x - hw, z - hd, x + hw, z + hd, levels * 2.6, 'cont');
  MAPDRAW.rects.push({ x0: x - hw, z0: z - hd, x1: x + hw, z1: z + hd, c: '#6b4a3a' });
}
function doorPlace(r) { return { x: (r.x0 + r.x1) / 2, z: r.z0 + 2 }; }

function genBlock(bx, bz) {
  const r = blockRect(bx, bz), type = SPECIAL[bx + ',' + bz] || districtOf(bx, bz);
  const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
  BLOCKS.push({ bx, bz, type, r });
  // calçada (laje elevada)
  const sw = new THREE.Color('#ffffff');
  B.sidewalk.quad([r.x0, 0.2, r.z0], [r.x1, 0.2, r.z0], [r.x1, 0.2, r.z1], [r.x0, 0.2, r.z1], [0, 1, 0], [[r.x0 / 4, r.z0 / 4], [r.x1 / 4, r.z0 / 4], [r.x1 / 4, r.z1 / 4], [r.x0 / 4, r.z1 / 4]], sw);
  const curb = '#8d8d88';
  B.props.box(cx, 0.1, r.z0, r.x1 - r.x0, 0.2, 0.15, curb); B.props.box(cx, 0.1, r.z1, r.x1 - r.x0, 0.2, 0.15, curb);
  B.props.box(r.x0, 0.1, cz, 0.15, 0.2, r.z1 - r.z0, curb); B.props.box(r.x1, 0.1, cz, 0.15, 0.2, r.z1 - r.z0, curb);
  const ix0 = r.x0 + 4, ix1 = r.x1 - 4, iz0 = r.z0 + 4, iz1 = r.z1 - 4;
  const inner = (batch) => batch.quad([ix0, 0.21, iz0], [ix1, 0.21, iz0], [ix1, 0.21, iz1], [ix0, 0.21, iz1], [0, 1, 0], [[ix0 / 8, iz0 / 8], [ix1 / 8, iz0 / 8], [ix1 / 8, iz1 / 8], [ix0 / 8, iz1 / 8]], sw);
  let mapC = '#59606b';
  if (type !== 'prison') addLampsForBlock(r);
  const L = { x0: r.x0 + 5, x1: r.x1 - 5, z0: r.z0 + 5, z1: r.z1 - 5 };

  switch (type) {
    case 'downtown': {
      inner(B.concrete); mapC = '#5c6272';
      const split = srand() < 0.6;
      const lots = split ? [[0, 0], [1, 0], [0, 1], [1, 1]] : [[0, 0]];
      const ls = split ? (L.x1 - L.x0) / 2 : (L.x1 - L.x0);
      for (const [i, j] of lots) {
        const lx0 = L.x0 + i * ls, lz0 = L.z0 + j * ls, m = srange(1, 3);
        const h = split ? srange(28, 80) : srange(60, 120);
        addBuilding(lx0 + m, lz0 + m, lx0 + ls - m, lz0 + ls - m, h, srand() < 0.55 ? 'glass' : 'office', spick(['#ffffff', '#e6f0ff', '#f5efe6', '#dfe8e8']));
      }
      for (let x = r.x0 + 16; x < r.x1 - 10; x += 32) { addTree(x, r.z0 + 3.4, 0.8); addTree(x, r.z1 - 3.4, 0.8); }
      break;
    }
    case 'commercial': {
      inner(B.concrete); mapC = '#5e5a60';
      const ls = (L.x1 - L.x0) / 2;
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
        if (srand() < 0.12) { // pracinha
          const tx = L.x0 + i * ls + ls / 2, tz = L.z0 + j * ls + ls / 2; addTree(tx, tz, 1.1);
          B.props.box(tx + 3, 0.45, tz, 2.2, 0.15, 0.6, '#6b4a2a'); continue;
        }
        const lx0 = L.x0 + i * ls, lz0 = L.z0 + j * ls, m = srange(0.5, 2);
        const h = srange(9, 32), x0 = lx0 + m, x1 = lx0 + ls - m, z0 = lz0 + m, z1 = lz0 + ls - m;
        addBuilding(x0, z0, x1, z1, h, srand() < 0.5 ? 'brick' : 'office', spick(['#ffffff', '#f0dcc8', '#e8e8e8', '#ffe6d0', '#d8e4f0']));
        const aw = spick(['#c0392b', '#2471a3', '#1e8449', '#d68910', '#7d3c98']);
        const fz = j === 0 ? z0 - 1 : z1 + 1;
        B.props.box((x0 + x1) / 2, 3.4, fz, x1 - x0 - 2, 0.25, 2, aw);
      }
      break;
    }
    case 'residential': {
      inner(B.grass); mapC = '#4e6b45';
      const ls = (L.x1 - L.x0) / 3;
      const colors = ['#f3e3c3', '#e6c9a8', '#cfe0e8', '#f0d0d0', '#e0e8c8', '#fff4e0', '#d8d0f0'];
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
        const lx0 = L.x0 + i * ls, lz0 = L.z0 + j * ls;
        if (i === 1 && j === 1) { addTree(lx0 + ls / 2, lz0 + ls / 2, 1.3); continue; }
        if (srand() < 0.1) { addTree(lx0 + ls / 2, lz0 + ls / 2, 1.2); continue; }
        const w = srange(9, 12.5), d = srange(8.5, 11.5), hx = lx0 + ls / 2, hz = lz0 + ls / 2;
        addBuilding(hx - w / 2, hz - d / 2, hx + w / 2, hz + d / 2, srange(5.5, 7.5), 'house', spick(colors), { pitched: true, roofColor: spick(['#8a3a2a', '#6b4030', '#4a4f5a', '#7a5a3a']), rh: srange(2.2, 3.2), voff: 0 });
        if (srand() < 0.6) addTree(lx0 + 1.6, lz0 + 1.6, 0.9);
      }
      break;
    }
    case 'port': {
      inner(B.concrete); mapC = '#55524d';
      const n = srand() < 0.5 ? 1 : 2;
      if (n === 1) addBuilding(L.x0 + 2, L.z0 + 2, L.x1 - 20, L.z0 + 24, srange(10, 14), 'warehouse', spick(['#ffffff', '#dfe6ea', '#e8dccb']));
      else { addBuilding(L.x0 + 2, L.z0 + 2, L.x0 + 25, L.z1 - 2, srange(9, 13), 'warehouse', '#ffffff'); }
      for (let k = 0; k < 4; k++) {
        const x = n === 1 ? srange(L.x0 + 8, L.x1 - 8) : srange(L.x0 + 32, L.x1 - 8);
        const z = n === 1 ? srange(L.z0 + 30, L.z1 - 4) : srange(L.z0 + 8, L.z1 - 8);
        if (k % 2 === 0) addContainerStack(clamp(x, L.x0 + 7, L.x1 - 7), clamp(z, L.z0 + 2, L.z1 - 2), 0, randi(1, 3));
        else addContainerStack(clamp(x, L.x0 + 2, L.x1 - 2), clamp(z, L.z0 + 7, L.z1 - 7), Math.PI / 2, randi(1, 3));
      }
      if (bz === 9 && srand() < 0.6) EXPLOSIVE_SPOTS.push({ x: L.x1 - 3, z: L.z1 - 3, kind: 'barrel' }, { x: L.x1 - 4.5, z: L.z1 - 2.5, kind: 'barrel' });
      break;
    }
    case 'prison': {
      inner(B.concrete); mapC = '#4a4a4a';
      const wx0 = r.x0 + 5, wx1 = r.x1 - 5, wz0 = r.z0 + 5, wz1 = r.z1 - 5, h = 7, wc = '#9a958a';
      const wall = (x0, z0, x1, z1) => { B.props.box((x0 + x1) / 2, h / 2, (z0 + z1) / 2, Math.max(1, x1 - x0), h, Math.max(1, z1 - z0), wc); Colliders.add(x0, z0, x1, z1, h); MAPDRAW.rects.push({ x0, z0, x1, z1, c: '#8a857a' }); };
      wall(wx0, wz0, wx1, wz0 + 1); wall(wx0, wz0, wx0 + 1, wz1); wall(wx1 - 1, wz0, wx1, wz1);
      wall(wx0, wz1 - 1, cx - 6, wz1); wall(cx + 6, wz1 - 1, wx1, wz1);
      for (const [tx, tz] of [[wx0, wz0], [wx1, wz0], [wx0, wz1], [wx1, wz1]]) { B.props.box(tx, 5.5, tz, 3, 11, 3, '#7d786d'); B.props.box(tx, 11.5, tz, 4, 1, 4, '#555'); Colliders.add(tx - 1.5, tz - 1.5, tx + 1.5, tz + 1.5, 12); }
      addBuilding(cx - 14, wz0 + 6, cx + 14, wz0 + 22, 12, 'office', '#9a9a9a');
      B.props.box(cx - 6, 4.5, wz1 - 0.5, 0.6, 9, 0.6, '#444'); B.props.box(cx + 6, 4.5, wz1 - 0.5, 0.6, 9, 0.6, '#444');
      addSign('PRESÍDIO ESTADUAL', cx, 8.2, wz1 + 0.1, 0, 12, 1.6, '#1d2a3a', '#ffffff');
      placeAt('presidio', cx, r.z1 + 3, 'Presídio Estadual', '⛓', '#aaa');
      break;
    }
    case 'oficina': {
      inner(B.concrete); mapC = '#6a5a3a';
      addBuilding(L.x0 + 4, cz - 4, L.x1 - 4, L.z1 - 2, 8, 'brick', '#ffd8b8');
      B.props.box(cx, 2.6, cz - 4.15, 12, 5.2, 0.3, '#3a3f45');
      for (let i = 0; i < 9; i++) B.props.box(cx, 0.4 + i * 0.55, cz - 4.35, 12, 0.08, 0.1, '#555b62');
      addSign('OFICINA VARGAS', cx, 6.6, cz - 4.2, Math.PI, 14, 2, '#1b1b1b', '#ffb347', true);
      EXPLOSIVE_SPOTS.push({ x: L.x0 + 2, z: cz - 6, kind: 'barrel' });
      placeAt('oficina', cx - 10, r.z0 + 2, 'Oficina Vargas (Casa / Garagem)', '🏠', '#ffb347');
      placeAt('garagem', cx, cz - 12, 'Garagem da Oficina', '🔧', '#ffb347');
      PLACES.garagem.spawn = { x: cx + 14, z: np(bz) + 4, h: Math.PI / 2 };
      break;
    }
    case 'bar': {
      inner(B.concrete); mapC = '#5a4a4a';
      addBuilding(L.x0 + 6, L.z0 + 4, L.x1 - 6, L.z0 + 26, 9, 'brick', '#c8a888');
      addSign('BAR DO BENTO', cx, 6, L.z0 + 3.9, Math.PI, 12, 2, '#2a0a12', '#ff3b6b', true);
      addBuilding(L.x0 + 2, L.z1 - 20, L.x1 - 2, L.z1 - 2, 14, 'brick', '#e0d0c0');
      placeAt('bar', cx, r.z0 + 2, 'Bar do Bento', '🍺', '#ff3b6b');
      break;
    }
    case 'valente': {
      inner(B.concrete); mapC = '#6a6040';
      addBuilding(cx - 18, cz - 8, cx + 18, cz + 24, 165, 'glass', '#ffe8b0', { roofColor: '#3a3a3a' });
      B.props.box(cx, 168, cz + 8, 20, 6, 16, '#d8c27a');
      addSign('VALENTE', cx, 150, cz - 8.2, Math.PI, 30, 7, '#0b0b0b', '#ffd36b', true);
      addSign('GRUPO VALENTE', cx, 6, cz - 8.2, Math.PI, 12, 1.8, '#0b0b0b', '#ffd36b', true);
      for (let x = L.x0 + 4; x <= L.x1 - 4; x += 6.5) { PARK_SPOTS.push({ x, z: L.z0 + 6, h: 0, force: false }); B.props.box(x - 3.2, 0.22, L.z0 + 6, 0.12, 0.02, 5, '#ffffff'); }
      placeAt('valente', cx, r.z0 + 2, 'Torre Valente', '🏢', '#ffd36b');
      placeAt('valentePark', cx, L.z0 + 6, 'Estacionamento Valente', 'P', '#ffd36b');
      break;
    }
    case 'police': {
      inner(B.concrete); mapC = '#3a4a6a';
      addBuilding(L.x0 + 3, L.z0 + 14, L.x1 - 3, L.z1 - 4, 14, 'office', '#dfe8ff');
      B.props.box(cx, 13.6, L.z0 + 13.6, 40, 0.6, 0.4, '#1f4fa0');
      addSign('DELEGACIA DE POLÍCIA', cx, 9, L.z0 + 13.9, Math.PI, 16, 2, '#123a80', '#ffffff', true);
      for (let x = L.x0 + 6; x <= L.x1 - 6; x += 7) PARK_SPOTS.push({ x, z: L.z0 + 6, h: 0, police: true });
      placeAt('delegacia', cx, r.z0 + 2, 'Delegacia', '🚓', '#5aa0ff');
      break;
    }
    case 'hospital': {
      inner(B.concrete); mapC = '#6a6a72';
      addBuilding(L.x0 + 3, L.z0 + 12, L.x1 - 3, L.z1 - 3, 22, 'office', '#ffffff');
      addSign('✚ HOSPITAL', cx, 18, L.z0 + 11.9, Math.PI, 14, 2.4, '#ffffff', '#d01f1f', true);
      placeAt('hospital', cx, r.z0 + 2, 'Hospital Celeste', '✚', '#ff5a5a');
      break;
    }
    case 'clothes': {
      inner(B.concrete); mapC = '#6a4a6a';
      addBuilding(L.x0 + 4, L.z0 + 6, L.x1 - 4, L.z0 + 28, 10, 'brick', '#f0d8ff');
      B.props.box(cx, 3.4, L.z0 + 5, 40, 0.25, 2, '#b03ab0');
      addSign('MODA CELESTE', cx, 7, L.z0 + 5.9, Math.PI, 14, 2, '#20102a', '#ff7af0', true);
      addBuilding(L.x0 + 2, L.z1 - 18, L.x1 - 2, L.z1 - 2, 18, 'office', '#e8e8e8');
      placeAt('roupas', cx, r.z0 + 2, 'Moda Celeste (Roupas)', '👕', '#ff7af0');
      break;
    }
    case 'dealer': {
      inner(B.concrete); mapC = '#405a6a';
      addBuilding(L.x0 + 4, cz - 2, L.x1 - 4, L.z1 - 2, 9, 'glass', '#d8f0ff');
      addSign('CELESTE MOTORS', cx, 7.5, cz - 2.1, Math.PI, 16, 2.2, '#0a1a2a', '#5ad8ff', true);
      placeAt('concessionaria', cx, r.z0 + 2, 'Celeste Motors (Veículos)', '🚗', '#5ad8ff');
      PLACES.concessionaria.spawn = { x: cx + 12, z: np(bz) + 4, h: Math.PI / 2 };
      PLACES.concessionaria.showroom = [{ x: cx - 14, z: L.z0 + 8 }, { x: cx, z: L.z0 + 8 }, { x: cx + 14, z: L.z0 + 8 }];
      break;
    }
    case 'arsenal': {
      inner(B.concrete); mapC = '#5a4a3a';
      addBuilding(L.x0 + 10, L.z0 + 6, L.x1 - 10, L.z0 + 22, 7, 'brick', '#a0a0a0');
      addSign('ARSENAL CELESTE', cx, 5.4, L.z0 + 5.9, Math.PI, 12, 1.6, '#141414', '#ff5a3a', true);
      addBuilding(L.x0 + 2, L.z1 - 20, L.x1 - 2, L.z1 - 2, 20, 'office', '#e0e0d0');
      placeAt('arsenal', cx, r.z0 + 2, 'Arsenal Celeste (Armas)', '🔫', '#ff5a3a');
      break;
    }
    case 'gas': {
      inner(B.concrete); mapC = '#6a6a50';
      const gx = cx, gz = cz - 4;
      B.props.box(gx, 5.2, gz, 26, 0.6, 14, '#e8e8e8'); B.props.box(gx, 4.8, gz, 26.2, 0.3, 14.2, '#c0392b');
      for (const [px, pz] of [[-11, -5], [11, -5], [-11, 5], [11, 5]]) { B.props.box(gx + px, 2.5, gz + pz, 0.5, 5, 0.5, '#ccc'); Colliders.add(gx + px - 0.3, gz + pz - 0.3, gx + px + 0.3, gz + pz + 0.3, 5); }
      for (const px of [-5, 5]) { EXPLOSIVE_SPOTS.push({ x: gx + px, z: gz, kind: 'pump' }); }
      addBuilding(cx - 10, L.z1 - 12, cx + 10, L.z1 - 2, 4.5, 'brick', '#ffffff');
      addSign('POSTO ESTRELA', gx, 5.2, gz - 7.1, Math.PI, 10, 1.2, '#c0392b', '#ffffff', true);
      const key = bx === 3 ? 'posto1' : 'posto2';
      placeAt(key, gx, gz, 'Posto Estrela', '⛽', '#ffcc33');
      break;
    }
    case 'park': {
      inner(B.grass); mapC = '#3f7a3a';
      B.concrete.quad([cx - 2, 0.22, r.z0 + 4], [cx + 2, 0.22, r.z0 + 4], [cx + 2, 0.22, r.z1 - 4], [cx - 2, 0.22, r.z1 - 4], [0, 1, 0], null, sw);
      B.concrete.quad([r.x0 + 4, 0.22, cz - 2], [r.x1 - 4, 0.22, cz - 2], [r.x1 - 4, 0.22, cz + 2], [r.x0 + 4, 0.22, cz + 2], [0, 1, 0], null, sw);
      const pond = new THREE.Mesh(new THREE.CircleGeometry(7, 24), new THREE.MeshStandardMaterial({ color: 0x2a6a8a, roughness: 0.1, metalness: 0.2 }));
      pond.rotation.x = -Math.PI / 2; pond.position.set(cx + 14, 0.24, cz + 14); cityGroup.add(pond);
      B.props.box(cx, 0.6, cz, 4, 0.8, 4, '#9a9a9a'); B.props.box(cx, 1.6, cz, 0.8, 2, 0.8, '#b0b0b0'); Colliders.add(cx - 2, cz - 2, cx + 2, cz + 2, 1.5);
      for (let i = 0; i < 26; i++) { const tx = srange(r.x0 + 6, r.x1 - 6), tz = srange(r.z0 + 6, r.z1 - 6); if (Math.abs(tx - cx) < 4 || Math.abs(tz - cz) < 4 || Math.hypot(tx - cx - 14, tz - cz - 14) < 9) continue; addTree(tx, tz, 1.2); }
      for (const [bx2, bz2] of [[cx + 4, cz - 10], [cx - 4, cz + 10], [cx - 10, cz + 4]]) B.props.box(bx2, 0.5, bz2, 2.2, 0.15, 0.7, '#6b4a2a');
      placeAt('parque', cx, cz - 7, 'Parque Central', '🌳', '#5adf6a');
      break;
    }
    case 'armazem': {
      inner(B.concrete); mapC = '#55524d';
      const x0 = L.x0 + 1, x1 = L.x1 - 1, z0 = L.z0 + 7, z1 = L.z1 - 1, h = 13, wc = '#7d8a92';
      const wall = (a, b, c, d) => { B.props.box((a + c) / 2, h / 2, (b + d) / 2, c - a, h, d - b, wc); Colliders.add(a, b, c, d, h); MAPDRAW.rects.push({ x0: a, z0: b, x1: c, z1: d, c: '#4a5560' }); };
      wall(x0, z0, x0 + 1, z1); wall(x1 - 1, z0, x1, z1); wall(x0, z1 - 1, x1, z1);
      wall(x0, z0, cx - 9, z0 + 1); wall(cx + 9, z0, x1, z0 + 1);
      B.props.box(cx, h + 0.3, (z0 + z1) / 2, x1 - x0, 0.6, z1 - z0, '#5a646b');
      B.props.box(cx, h - 2.5, z0 + 0.5, 18, 5, 1, wc);
      addSign('ARMAZÉM 7', cx, h - 2.5, z0 - 0.05, Math.PI, 10, 2, '#202830', '#ffd36b');
      addContainerStack(x0 + 9, z1 - 4, 0, 2); addContainerStack(x1 - 9, z1 - 4, 0, 1); addContainerStack(x0 + 4, z0 + 14, Math.PI / 2, 1);
      EXPLOSIVE_SPOTS.push({ x: x1 - 4, z: z0 + 6, kind: 'barrel' }, { x: x1 - 5.5, z: z0 + 7, kind: 'barrel' }, { x: x0 + 9, z: z0 + 4, kind: 'barrel' });
      placeAt('armazem', cx, z0 + 8, 'Armazém 7 (Porto)', '⚓', '#5ad8ff');
      placeAt('armazemFrente', cx, r.z0 + 2, 'Frente do Armazém 7', '⚓', '#5ad8ff');
      break;
    }
    case 'farol': {
      inner(B.concrete); mapC = '#55524d';
      addContainerStack(L.x0 + 10, L.z0 + 6, 0, 3); addContainerStack(L.x0 + 10, L.z0 + 10, 0, 2); addContainerStack(L.x1 - 10, L.z0 + 8, 0, 2);
      addContainerStack(L.x0 + 4, L.z1 - 12, Math.PI / 2, 1); addContainerStack(L.x1 - 4, L.z1 - 14, Math.PI / 2, 2);
      // guindaste
      const kx = cx, kz = L.z1 - 4;
      B.props.box(kx - 4, 12, kz, 1, 24, 1, '#d8a020'); B.props.box(kx + 4, 12, kz, 1, 24, 1, '#d8a020');
      B.props.box(kx, 24.5, kz + 4, 2, 1.5, 30, '#d8a020'); Colliders.add(kx - 4.5, kz - 0.5, kx - 3.5, kz + 0.5, 24); Colliders.add(kx + 3.5, kz - 0.5, kx + 4.5, kz + 0.5, 24);
      // píer
      B.props.box(360, -0.2, 443, 48, 0.8, 68, '#6b5a48');
      B.props.box(334.5, 0.7, 443, 1, 1, 68, '#444'); B.props.box(385.5, 0.7, 443, 1, 1, 68, '#444'); B.props.box(360, 0.7, 477.5, 52, 1, 1, '#444');
      Colliders.add(333, 409, 336, 480, 1.2, 'rail'); Colliders.add(384, 409, 387, 480, 1.2, 'rail'); Colliders.add(333, 477, 387, 480, 1.2, 'rail');
      MAPDRAW.rects.push({ x0: 336, z0: 409, x1: 384, z1: 477, c: '#6b5a48' });
      // farol
      for (let i = 0; i < 6; i++) { const g = new THREE.CylinderGeometry(3 - i * 0.25, 3.1 - i * 0.25, 4.5, 16); B.props.addGeo(g, i % 2 ? '#c0392b' : '#f4f4f4', new THREE.Matrix4().makeTranslation(360, 0.2 + 2.25 + i * 4.5, 466)); g.dispose(); }
      B.props.box(360, 27.6, 466, 4.4, 0.4, 4.4, '#333');
      Colliders.add(356.5, 462.5, 363.5, 469.5, 28);
      MAPDRAW.dots.push({ x: 360, z: 466, r: 4, c: '#ffffff' });
      EXPLOSIVE_SPOTS.push({ x: 344, z: 418, kind: 'barrel' }, { x: 376, z: 420, kind: 'barrel' }, { x: 377, z: 421.2, kind: 'barrel' });
      placeAt('farol', 360, 455, 'Farol da Ponta', '🗼', '#ffffff');
      placeAt('pier', 360, 414, 'Entrada do Píer', '⚓', '#ffffff');
      break;
    }
    case 'depot': {
      inner(B.concrete); mapC = '#55524d';
      addBuilding(L.x0 + 4, L.z0 + 10, L.x1 - 4, L.z1 - 4, 11, 'warehouse', '#ffe0c0');
      addSign('ENTREGAS RÁPIDAS', cx, 8, L.z0 + 9.9, Math.PI, 14, 2, '#0b3a1a', '#7dff9b', true);
      placeAt('entregas', cx, r.z0 + 2, 'Entregas Rápidas (Trabalhos)', '📦', '#7dff9b');
      break;
    }
    case 'corvos': {
      inner(B.concrete); mapC = '#4a3a3a';
      const wc = '#5a4a3a', h = 3.2;
      const wall = (a, b, c, d) => { B.props.box((a + c) / 2, h / 2, (b + d) / 2, c - a, h, d - b, wc); Colliders.add(a, b, c, d, h); MAPDRAW.rects.push({ x0: a, z0: b, x1: c, z1: d, c: '#3a2a2a' }); };
      wall(L.x0, L.z0, cx - 7, L.z0 + 0.6); wall(cx + 7, L.z0, L.x1, L.z0 + 0.6); wall(L.x0, L.z0, L.x0 + 0.6, L.z1); wall(L.x1 - 0.6, L.z0, L.x1, L.z1); wall(L.x0, L.z1 - 0.6, L.x1, L.z1);
      addBuilding(L.x1 - 20, L.z1 - 16, L.x1 - 4, L.z1 - 4, 5, 'brick', '#8a7a6a');
      for (let i = 0; i < 7; i++) { const wx = srange(L.x0 + 4, L.x1 - 24), wz = srange(L.z0 + 8, L.z1 - 6), ry = srange(0, 3); B.props.box(wx, 0.8, wz, 2, 1.2, 4.2, spick(['#5a3a2a', '#4a4a4a', '#3a4a5a', '#6a2a2a']), ry); B.props.box(wx, 1.6, wz, 1.7, 0.6, 2, '#222', ry); Colliders.add(wx - 1.6, wz - 1.6, wx + 1.6, wz + 1.6, 2); }
      addSign('FERRO-VELHO', cx, 2.6, L.z0 - 0.05, Math.PI, 8, 1.4, '#222', '#e0c060');
      EXPLOSIVE_SPOTS.push({ x: L.x0 + 4, z: L.z1 - 4, kind: 'barrel' }, { x: L.x0 + 6, z: L.z1 - 4, kind: 'barrel' });
      placeAt('corvos', cx, r.z0 + 2, 'Ferro-Velho dos Corvos', '☠', '#ff5a5a');
      placeAt('corvosDentro', cx, cz + 4, 'Pátio do Ferro-Velho', '☠', '#ff5a5a');
      break;
    }
    case 'parking': {
      inner(B.concrete); mapC = '#4a4d52';
      for (let row = 0; row < 3; row++) for (let x = L.x0 + 4; x <= L.x1 - 4; x += 6) {
        const z = L.z0 + 8 + row * 17; PARK_SPOTS.push({ x, z, h: row % 2 ? Math.PI : 0, lot: true });
        B.props.box(x - 3, 0.22, z, 0.12, 0.02, 5, '#ffffff');
      }
      placeAt('estacionamento', cx, r.z0 + 2, 'Estacionamento Central', 'P', '#9fd6ff');
      break;
    }
  }
  MAPDRAW.blocks.push({ x0: r.x0, z0: r.z0, x1: r.x1, z1: r.z1, c: mapC });
}

/* ---------- Marcações viárias ---------- */
function buildRoadMarkings() {
  const yel = new THREE.Color('#d8b23a'), wht = new THREE.Color('#e8e8e8'), y = 0.02;
  for (let i = 0; i <= N; i++) for (let j = 0; j < N; j++) {
    // segmentos verticais (x = np(i), z de np(j) a np(j+1)) e horizontais
    for (const vert of [true, false]) {
      const fixed = np(i), a = np(j) + ROAD / 2, b = np(j + 1) - ROAD / 2;
      for (let t = a + 2; t < b - 2; t += 6) {
        const t2 = Math.min(t + 3, b - 2);
        if (vert) B.marks.quad([fixed - 0.12, y, t], [fixed + 0.12, y, t], [fixed + 0.12, y, t2], [fixed - 0.12, y, t2], [0, 1, 0], null, yel);
        else B.marks.quad([t, y, fixed - 0.12], [t2, y, fixed - 0.12], [t2, y, fixed + 0.12], [t, y, fixed + 0.12], [0, 1, 0], null, yel);
      }
      // faixas de pedestre nas duas pontas
      for (const end of [a, b]) {
        const dir = end === a ? 1 : -1, s0 = end + dir * 0.5, s1 = end + dir * 3.5;
        for (let k = -ROAD / 2 + 1; k < ROAD / 2 - 0.5; k += 1.4) {
          if (vert) B.marks.quad([fixed + k, y, Math.min(s0, s1)], [fixed + k + 0.7, y, Math.min(s0, s1)], [fixed + k + 0.7, y, Math.max(s0, s1)], [fixed + k, y, Math.max(s0, s1)], [0, 1, 0], null, wht);
          else B.marks.quad([Math.min(s0, s1), y, fixed + k], [Math.max(s0, s1), y, fixed + k], [Math.max(s0, s1), y, fixed + k + 0.7], [Math.min(s0, s1), y, fixed + k + 0.7], [0, 1, 0], null, wht);
        }
      }
      // vagas de rua (laterais)
      for (let t = a + 8; t < b - 8; t += 11) {
        if (srand() < 0.5) continue;
        const side = srand() < 0.5 ? -1 : 1;
        if (vert) PARK_SPOTS.push({ x: fixed + side * 6.6, z: t, h: side < 0 ? 0 : Math.PI, street: true });
        else PARK_SPOTS.push({ x: t, z: fixed + side * 6.6, h: side > 0 ? Math.PI / 2 : -Math.PI / 2, street: true });
      }
    }
  }
}

function buildCity(scene) {
  cityGroup = new THREE.Group(); scene.add(cityGroup);
  for (const k of ['glass', 'office', 'brick', 'house', 'warehouse']) B['f_' + k] = new Batch();
  B.roof = new Batch(); B.roofTiles = new Batch(); B.props = new Batch(); B.sidewalk = new Batch(); B.concrete = new Batch(); B.grass = new Batch(); B.marks = new Batch(); B.far = new Batch();
  for (let bx = 0; bx < N; bx++) for (let bz = 0; bz < N; bz++) genBlock(bx, bz);
  buildRoadMarkings();
  // limites do mapa / muralha do mar
  const wallC = '#8f8c85';
  B.props.box(-38, -0.2, SEA_Z + 1.5, 748, 2.4, 3, wallC); B.props.box(412, -0.2, SEA_Z + 1.5, 56, 2.4, 3, wallC);
  Colliders.add(-440, SEA_Z, 336, SEA_Z + 30, 1.3, 'sea'); Colliders.add(384, SEA_Z, 440, SEA_Z + 30, 1.3, 'sea');
  Colliders.add(-460, -460, 460, -428, 50, 'edge'); Colliders.add(-460, -460, -428, 460, 50, 'edge'); Colliders.add(428, -460, 460, 460, 50, 'edge');
  for (let i = -420; i <= 420; i += 12) { addTree(i, -422 + srange(-2, 2), 1.3); addTree(-422 + srange(-2, 2), i, 1.3); if (i < 400) addTree(422 + srange(-2, 2), i, 1.3); }
  B.props.box(0, 1.2, -433, 900, 2.4, 1, '#5a5a52'); B.props.box(-433, 1.2, -20, 1, 2.4, 860, '#5a5a52'); B.props.box(433, 1.2, -20, 1, 2.4, 860, '#5a5a52');
  // montanhas distantes
  for (let i = 0; i < 46; i++) {
    const a = Math.PI * 0.95 + (i / 45) * Math.PI * 1.1, R = srange(950, 1250), x = Math.sin(a) * R, z = -Math.abs(Math.cos(a) * R) * 0.9 + srange(-80, 80);
    const g = new THREE.ConeGeometry(srange(120, 260), srange(120, 320), 7); B.far.addGeo(g, spick(['#4b5d6e', '#53677a', '#475668']), new THREE.Matrix4().makeTranslation(x, 40, z)); g.dispose();
  }
  // materiais
  for (const k of ['glass', 'office', 'brick', 'house', 'warehouse']) {
    const F = FACADES[k];
    MAT['f_' + k] = new THREE.MeshStandardMaterial({ map: F.map, emissiveMap: F.emi, emissive: 0xffffff, emissiveIntensity: 0, vertexColors: true, roughness: k === 'glass' ? 0.35 : 0.85, metalness: k === 'glass' ? 0.25 : 0.02 });
    cityGroup.add(B['f_' + k].build(MAT['f_' + k]));
  }
  MAT.roof = new THREE.MeshStandardMaterial({ map: TEX.concrete, vertexColors: true, roughness: 0.95 });
  MAT.props = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.05 });
  MAT.sidewalk = new THREE.MeshStandardMaterial({ map: TEX.sidewalk, vertexColors: true, roughness: 0.9 });
  MAT.concrete = new THREE.MeshStandardMaterial({ map: TEX.concrete, vertexColors: true, roughness: 0.9 });
  MAT.grass = new THREE.MeshStandardMaterial({ map: TEX.grass, vertexColors: true, roughness: 1 });
  MAT.marks = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 });
  MAT.far = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  cityGroup.add(B.roof.build(MAT.roof)); cityGroup.add(B.roofTiles.build(MAT.props)); cityGroup.add(B.props.build(MAT.props));
  cityGroup.add(B.sidewalk.build(MAT.sidewalk, false)); cityGroup.add(B.concrete.build(MAT.concrete, false)); cityGroup.add(B.grass.build(MAT.grass, false));
  const mk = B.marks.build(MAT.marks, false); mk.receiveShadow = true; cityGroup.add(mk);
  const far = B.far.build(MAT.far, false); far.receiveShadow = false; cityGroup.add(far);
  MAT.far.color = new THREE.Color(1, 1, 1);
  // chão
  TEX.asphalt.repeat.set(110, 105);
  MAT.asphalt = new THREE.MeshStandardMaterial({ map: TEX.asphalt, roughness: 0.92, metalness: 0.0 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(860, 840), MAT.asphalt);
  ground.rotation.x = -Math.PI / 2; ground.position.set(0, 0, -11); ground.receiveShadow = true; cityGroup.add(ground);
  TEX.grass.repeat.set(1, 1);
  const g2 = new THREE.Mesh(new THREE.PlaneGeometry(3200, 1600), new THREE.MeshStandardMaterial({ color: 0x3d5e2c, roughness: 1 }));
  g2.rotation.x = -Math.PI / 2; g2.position.set(0, -0.05, SEA_Z - 800); cityGroup.add(g2);
  TEX.water.repeat.set(80, 40);
  MAT.water = new THREE.MeshStandardMaterial({ map: TEX.water, color: 0x7fb6d8, roughness: 0.15, metalness: 0.35 });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(3200, 1600), MAT.water);
  sea.rotation.x = -Math.PI / 2; sea.position.set(0, -0.6, SEA_Z + 800); cityGroup.add(sea);
  // árvores (instanciadas)
  const trunkG = new THREE.CylinderGeometry(0.18, 0.28, 3, 6); trunkG.translate(0, 1.5, 0);
  const crownG = new THREE.IcosahedronGeometry(1.9, 1); crownG.translate(0, 4.4, 0);
  const trunks = new THREE.InstancedMesh(trunkG, new THREE.MeshStandardMaterial({ color: 0x5a3f2a, roughness: 1 }), TREES.length);
  const crowns = new THREE.InstancedMesh(crownG, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }), TREES.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
  TREES.forEach((t, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.c * 6); s.set(t.s, t.s, t.s); p.set(t.x, groundY(t.x, t.z), t.z);
    m4.compose(p, q, s); trunks.setMatrixAt(i, m4); crowns.setMatrixAt(i, m4);
    col.setHSL(0.25 + t.c * 0.1, 0.45, 0.22 + t.c * 0.1); crowns.setColorAt(i, col);
  });
  trunks.castShadow = crowns.castShadow = true; crowns.receiveShadow = true;
  cityGroup.add(trunks, crowns);
  // postes
  const poleG = new THREE.CylinderGeometry(0.09, 0.13, 7, 6); poleG.translate(0, 3.5, 0);
  const armG = new THREE.BoxGeometry(0.1, 0.1, 1.8); armG.translate(0, 6.9, 0.9);
  const headG = new THREE.BoxGeometry(0.32, 0.1, 0.55); headG.translate(0, 6.82, 1.7);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.6, metalness: 0.5 });
  MAT.lampHead = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffc98a, emissiveIntensity: 0 });
  const poles = new THREE.InstancedMesh(poleG, poleMat, LAMPS.length), arms = new THREE.InstancedMesh(armG, poleMat, LAMPS.length), heads = new THREE.InstancedMesh(headG, MAT.lampHead, LAMPS.length);
  MAT.lampGlow = new THREE.MeshBasicMaterial({ map: TEX.glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
  const glowG = new THREE.PlaneGeometry(12, 12); glowG.rotateX(-Math.PI / 2);
  const glows = new THREE.InstancedMesh(glowG, MAT.lampGlow, LAMPS.length);
  LAMPS.forEach((l, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), l.ry); s.set(1, 1, 1); p.set(l.x, 0.2, l.z); m4.compose(p, q, s);
    poles.setMatrixAt(i, m4); arms.setMatrixAt(i, m4); heads.setMatrixAt(i, m4);
    p.set(l.x + Math.sin(l.ry) * 1.7, 0.25, l.z + Math.cos(l.ry) * 1.7); m4.compose(p, q, s); glows.setMatrixAt(i, m4);
  });
  poles.castShadow = true; cityGroup.add(poles, arms, heads, glows);
  // contêineres
  const contG = new THREE.BoxGeometry(12, 2.6, 2.4);
  const contT = canvasTex(64, 64, (g) => { g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 64); for (let x = 0; x < 64; x += 4) { g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x, 0, 2, 64); } });
  const conts = new THREE.InstancedMesh(contG, new THREE.MeshStandardMaterial({ map: contT, roughness: 0.7, metalness: 0.3 }), CONTAINERS.length);
  CONTAINERS.forEach((c, i) => { q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), c.ry); s.set(1, 1, 1); p.set(c.x, c.y + 0.2, c.z); m4.compose(p, q, s); conts.setMatrixAt(i, m4); col.set(c.c); conts.setColorAt(i, col); });
  conts.castShadow = conts.receiveShadow = true; cityGroup.add(conts);
  // feixe do farol
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xfff2c0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const beamG = new THREE.ConeGeometry(6, 90, 16, 1, true); beamG.translate(0, -45, 0); beamG.rotateZ(Math.PI / 2);
  const beam = new THREE.Mesh(beamG, beamMat); beam.position.set(360, 26.5, 466); cityGroup.add(beam);
  const lampTop = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 2.2, 12), new THREE.MeshStandardMaterial({ color: 0x333333, emissive: 0xfff2c0, emissiveIntensity: 1 }));
  lampTop.position.set(360, 29, 466); cityGroup.add(lampTop);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(2.2, 2, 12), new THREE.MeshStandardMaterial({ color: 0xa02a20 })); cap.position.set(360, 31, 466); cityGroup.add(cap);
  World.beam = beam; World.beamMat = beamMat; World.lampTop = lampTop;
  // barco de fuga (final)
  const boat = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.BoxGeometry(4, 1.6, 12), new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.4 }));
  const cab = new THREE.Mesh(new THREE.BoxGeometry(3, 1.6, 4), new THREE.MeshStandardMaterial({ color: 0x1a2a3a, roughness: 0.2 }));
  hull.position.y = 0.2; cab.position.set(0, 1.6, -1); boat.add(hull, cab); boat.position.set(392, -0.4, 452); cityGroup.add(boat);
  World.boat = boat;
}
const World = { beam: null, boat: null };

/* === SEÇÃO 5: CÉU, CICLO DIA/NOITE E CLIMA ========================== */
let scene, camera, renderer;
const Env = {
  sky: null, stars: null, hemi: null, sun: null, head: null, flash: null, rain: null, rainCount: 0,
  keys: [
    { h: 0, top: '#03060f', hor: '#121b33', fog: '#121a2c', sun: 0.35, hemi: 0.5, night: 1 },
    { h: 4.8, top: '#040710', hor: '#141c38', fog: '#131a2e', sun: 0.35, hemi: 0.5, night: 1 },
    { h: 6.0, top: '#1f2e58', hor: '#e8875a', fog: '#7a6a70', sun: 0.8, hemi: 0.55, night: 0.5 },
    { h: 7.5, top: '#3a70b8', hor: '#f3c49a', fog: '#c4c0b8', sun: 2.1, hemi: 0.95, night: 0 },
    { h: 12, top: '#2b6cd0', hor: '#a8cdf0', fog: '#b4c8dc', sun: 3.0, hemi: 1.15, night: 0 },
    { h: 16.5, top: '#3466b2', hor: '#e9c79a', fog: '#c0bcb0', sun: 2.4, hemi: 1.0, night: 0 },
    { h: 18.3, top: '#2a2f60', hor: '#ff7a48', fog: '#8a5a50', sun: 0.8, hemi: 0.5, night: 0.4 },
    { h: 19.5, top: '#0c1330', hor: '#2a2b50', fog: '#1a2036', sun: 0.35, hemi: 0.5, night: 0.9 },
    { h: 24, top: '#03060f', hor: '#121b33', fog: '#121a2c', sun: 0.35, hemi: 0.5, night: 1 }
  ],
  cTop: new THREE.Color(), cHor: new THREE.Color(), cFog: new THREE.Color(), tmpA: new THREE.Color(), tmpB: new THREE.Color(),
  night: 0, lightning: 0, lightningTimer: 8,
  init() {
    const geo = new THREE.SphereGeometry(1800, 32, 16);
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: { top: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, bot: { value: new THREE.Color(0x1a2230) }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color(1, 0.95, 0.8) }, sunVis: { value: 1 }, moonDir: { value: new THREE.Vector3(0, 1, 0) }, moonVis: { value: 0 } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }',
      fragmentShader: `uniform vec3 top; uniform vec3 hor; uniform vec3 bot; uniform vec3 sunDir; uniform vec3 sunCol; uniform float sunVis; uniform vec3 moonDir; uniform float moonVis; varying vec3 vDir;
        void main(){ vec3 d = normalize(vDir); float h = d.y; vec3 c = h > 0.0 ? mix(hor, top, pow(clamp(h,0.0,1.0), 0.5)) : mix(hor, bot, clamp(-h*5.0,0.0,1.0));
          float s = max(dot(d, sunDir), 0.0); c += sunCol * (pow(s, 1400.0) * 6.0 + pow(s, 10.0) * 0.22) * sunVis;
          float m = max(dot(d, moonDir), 0.0); c += vec3(0.85,0.9,1.0) * (smoothstep(0.9993, 0.9996, m) * 1.4 + pow(m, 40.0) * 0.05) * moonVis;
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      side: THREE.BackSide, depthWrite: false, fog: false
    });
    this.sky = new THREE.Mesh(geo, this.skyMat); this.sky.renderOrder = -10; this.sky.frustumCulled = false; scene.add(this.sky);
    const sp = []; for (let i = 0; i < 900; i++) { const a = Math.random() * Math.PI * 2, y = Math.random() * 0.9 + 0.08, r = Math.sqrt(1 - y * y); sp.push(Math.cos(a) * r * 1600, y * 1600, Math.sin(a) * r * 1600); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
    this.stars.frustumCulled = false; scene.add(this.stars);
    this.hemi = new THREE.HemisphereLight(0xbfd8ff, 0x3a3630, 0.8); scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff2dd, 2.5);
    this.sun.shadow.camera.left = -75; this.sun.shadow.camera.right = 75; this.sun.shadow.camera.top = 75; this.sun.shadow.camera.bottom = -75;
    this.sun.shadow.camera.near = 1; this.sun.shadow.camera.far = 400; this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.04;
    scene.add(this.sun); scene.add(this.sun.target);
    this.head = new THREE.SpotLight(0xfff0d0, 0, 70, 0.55, 0.45, 1.2); scene.add(this.head); scene.add(this.head.target);
    this.flash = new THREE.PointLight(0xffa050, 0, 70, 1.6); scene.add(this.flash);
    scene.fog = new THREE.Fog(0xb4c8dc, 60, settings.drawDist);
    this.applyQuality();
  },
  applyQuality() {
    const q = settings.quality;
    this.rainCount = q === 'alta' ? 2600 : q === 'media' ? 1600 : 800;
    if (this.rain) { scene.remove(this.rain); this.rain.geometry.dispose(); }
    const pos = new Float32Array(this.rainCount * 6);
    for (let i = 0; i < this.rainCount; i++) { const x = rand(-40, 40), y = rand(0, 40), z = rand(-40, 40); pos.set([x, y, z, x + 0.05, y - 0.7, z], i * 6); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xaabbd0, transparent: true, opacity: 0.35, depthWrite: false }));
    this.rain.frustumCulled = false; this.rain.visible = false; scene.add(this.rain);
    const sh = settings.shadows && q !== 'baixa';
    renderer.shadowMap.enabled = sh; this.sun.castShadow = sh;
    const ms = q === 'alta' ? 2048 : 1024; this.sun.shadow.mapSize.set(ms, ms);
    if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, q === 'alta' ? 2 : q === 'media' ? 1.25 : 0.85));
    scene.fog.far = settings.drawDist; camera.far = Math.max(2000, settings.drawDist + 100); camera.updateProjectionMatrix();
    scene.traverse(o => { if (o.material) { const ms2 = Array.isArray(o.material) ? o.material : [o.material]; ms2.forEach(m => m.needsUpdate = true); } });
  },
  update(dt, focus) {
    // tempo do dia
    G.time += dt * (24 / (settings.dayMinutes * 60));
    if (G.time >= 24) { G.time -= 24; if (G.profile) G.profile.day++; }
    // clima
    if (!G.forcedWeather) {
      G.weatherTimer -= dt;
      if (G.weatherTimer <= 0) {
        const r = Math.random(); G.weather = r < 0.5 ? 'limpo' : r < 0.75 ? 'nublado' : r < 0.93 ? 'chuva' : 'tempestade';
        G.weatherTimer = rand(180, 420);
      }
    }
    const W = { limpo: [0, 0], nublado: [0.6, 0], chuva: [0.85, 0.75], tempestade: [1, 1] }[G.forcedWeather || G.weather];
    G.cloud = lerp(G.cloud, W[0], Math.min(1, dt * 0.08)); G.rain = lerp(G.rain, W[1], Math.min(1, dt * 0.1));
    // interpolação de chaves
    const t = G.time; let a = this.keys[0], b = this.keys[1];
    for (let i = 0; i < this.keys.length - 1; i++) if (t >= this.keys[i].h && t <= this.keys[i + 1].h) { a = this.keys[i]; b = this.keys[i + 1]; break; }
    const f = (t - a.h) / Math.max(0.001, b.h - a.h);
    this.cTop.set(a.top).lerp(this.tmpA.set(b.top), f); this.cHor.set(a.hor).lerp(this.tmpA.set(b.hor), f); this.cFog.set(a.fog).lerp(this.tmpA.set(b.fog), f);
    let sunI = lerp(a.sun, b.sun, f), hemiI = lerp(a.hemi, b.hemi, f); const night = lerp(a.night, b.night, f); this.night = night;
    const c = G.cloud, gray = this.tmpB.set(night > 0.5 ? '#0b0d12' : '#6d7480');
    this.cTop.lerp(gray, c * 0.75); this.cHor.lerp(gray, c * 0.6); this.cFog.lerp(gray, c * 0.65);
    sunI *= (1 - c * 0.72); hemiI *= (1 - c * 0.35);
    // relâmpagos
    if (G.rain > 0.85 && (G.forcedWeather || G.weather) === 'tempestade') {
      this.lightningTimer -= dt; if (this.lightningTimer <= 0) { this.lightning = 1; this.lightningTimer = rand(6, 16); SFX.thunder(); }
    }
    if (this.lightning > 0) { const L = this.lightning; hemiI += L * 2.5; this.cTop.lerp(this.tmpA.set('#c8d0ff'), L * 0.6); this.cHor.lerp(this.tmpA.set('#c8d0ff'), L * 0.5); this.lightning = Math.max(0, L - dt * 4); }
    this.skyMat.uniforms.top.value.copy(this.cTop); this.skyMat.uniforms.hor.value.copy(this.cHor);
    this.skyMat.uniforms.bot.value.copy(this.cFog).multiplyScalar(0.6);
    scene.fog.color.copy(this.cFog);
    scene.fog.far = settings.drawDist * (1 - c * 0.4); scene.fog.near = 30 + 60 * (1 - c);
    // sol / lua
    const ang = (t - 6) / 12 * Math.PI, sy = Math.sin(ang), sx = Math.cos(ang);
    const sunDir = new THREE.Vector3(sx * 0.75, sy, 0.45).normalize();
    const moonDir = new THREE.Vector3(-sx * 0.7, -sy, -0.35).normalize();
    this.skyMat.uniforms.sunDir.value.copy(sunDir); this.skyMat.uniforms.moonDir.value.copy(moonDir);
    this.skyMat.uniforms.sunVis.value = clamp(sy * 4 + 0.3, 0, 1) * (1 - c * 0.9);
    this.skyMat.uniforms.moonVis.value = clamp(-sy * 4, 0, 1) * (1 - c * 0.9);
    const lightDir = sy > -0.05 ? sunDir : moonDir;
    this.sun.color.set(sy > 0.25 ? '#fff2dd' : sy > -0.05 ? '#ffb27a' : '#9fb4e8');
    this.sun.intensity = sunI;
    this.hemi.intensity = hemiI; this.hemi.color.copy(this.cTop).lerp(this.tmpA.set('#ffffff'), 0.45);
    this.hemi.groundColor.set(night > 0.5 ? '#2a2a36' : '#5a5040');
    this.sun.position.set(focus.x + lightDir.x * 160, Math.max(20, lightDir.y * 160), focus.z + lightDir.z * 160);
    this.sun.target.position.set(focus.x, 0, focus.z);
    this.sky.position.copy(camera.position); this.stars.position.copy(camera.position);
    this.stars.material.opacity = night * (1 - c);
    // luzes da cidade
    const win = clamp(night * 1.2 + c * 0.15, 0, 1.1);
    for (const k of ['glass', 'office', 'brick', 'house', 'warehouse']) MAT['f_' + k].emissiveIntensity = win * 0.95;
    MAT.lampHead.emissiveIntensity = night > 0.3 || c > 0.8 ? 2.2 : 0;
    MAT.lampGlow.opacity = (night > 0.3 || c > 0.8 ? 0.5 : 0) * Math.max(night, 0.6);
    Vehicles.headMat.emissiveIntensity = night > 0.3 || c > 0.7 ? 3 : 0.2;
    World.beamMat.opacity = Math.max(night, c * 0.8) * 0.22; World.beam.rotation.y += dt * 0.9;
    World.lampTop.material.emissiveIntensity = 0.4 + night * 2;
    // chão molhado
    MAT.asphalt.roughness = 0.92 - G.rain * 0.6; MAT.asphalt.metalness = G.rain * 0.25;
    MAT.asphalt.color.setScalar(1 - G.rain * 0.35);
    MAT.water.map.offset.x += dt * 0.004; MAT.water.map.offset.y += dt * 0.002;
    // chuva
    this.rain.visible = G.rain > 0.05;
    if (this.rain.visible) {
      const arr = this.rain.geometry.attributes.position.array, cp = camera.position, fall = dt * 34, wind = 0.12 + G.rain * 0.2;
      this.rain.material.opacity = 0.15 + G.rain * 0.3;
      const active = Math.floor(this.rainCount * G.rain);
      for (let i = 0; i < this.rainCount; i++) {
        const o = i * 6;
        if (i >= active) { arr[o + 1] = arr[o + 4] = -999; continue; }
        let x = arr[o], y = arr[o + 1] - fall, z = arr[o + 2];
        if (y < cp.y - 15 || y < -5 || Math.abs(x - cp.x) > 40 || Math.abs(z - cp.z) > 40) { x = cp.x + rand(-40, 40); z = cp.z + rand(-40, 40); y = cp.y + rand(5, 30); }
        x += wind * fall * 0.1;
        arr[o] = x; arr[o + 1] = y; arr[o + 2] = z; arr[o + 3] = x + wind; arr[o + 4] = y - 0.8; arr[o + 5] = z;
      }
      this.rain.geometry.attributes.position.needsUpdate = true;
    }
    SFX.setRain(G.state === 'playing' ? G.rain : 0);
    // flash (explosões / tiros)
    this.flash.intensity = Math.max(0, this.flash.intensity - dt * 220);
  }
};

/* === SEÇÃO 6: MODELOS HUMANOS E ANIMAÇÃO ============================ */
Batch.prototype.geometry = function () {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
  g.computeBoundingSphere(); return g;
};
const HUMAN_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.02 });
const GUN_MAT = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.4, metalness: 0.7 });
const GUN_GEO = new THREE.BoxGeometry(0.07, 0.3, 0.12); GUN_GEO.translate(0, -0.74, 0.03);
const SKINS = ['#f1c9a5', '#e0ac85', '#c68863', '#9c6644', '#7a4a2e', '#5a3622'];
const HAIRS = ['#1a1209', '#3a2414', '#6b4423', '#b08850', '#2a2a2a', '#8a8a8a', '#5a1a10'];
const SHIRTS = ['#c0392b', '#2471a3', '#27ae60', '#f1c40f', '#8e44ad', '#e67e22', '#ecf0f1', '#34495e', '#16a085', '#d35400', '#7f8c8d', '#ff7aa8'];
const PANTS = ['#2c3e50', '#1b2631', '#5d4037', '#3e4a5a', '#6b6b6b', '#1a237e', '#4e342e', '#283618'];
function randomLook() {
  return { skin: pick(SKINS), hair: pick(HAIRS), hairStyle: pick(['short', 'short', 'long', 'bald', 'long']), shirt: pick(SHIRTS), pants: pick(PANTS), shoes: pick(['#111', '#222', '#eee', '#5a3a1a']), jacket: Math.random() < 0.25 ? pick(['#222', '#3b2a1e', '#2a3a5a', '#5a1a1a']) : null, hat: Math.random() < 0.15 ? 'cap' : null, hatColor: pick(SHIRTS), glasses: Math.random() < 0.15, bag: Math.random() < 0.2 };
}
class Human {
  constructor(look) {
    this.group = new THREE.Group(); this.root = new THREE.Group(); this.group.add(this.root);
    this.look = look; this.phase = Math.random() * 6; this.t = Math.random() * 10; this.downT = 0;
    this.build();
  }
  build() {
    for (const m of [this.body, this.legLm, this.legRm, this.armLm, this.armRm]) if (m) m.geometry.dispose();
    this.root.clear();
    const L = this.look, b = new Batch();
    const top = L.jacket || L.shirt;
    b.box(0, 0.98, 0, 0.36, 0.2, 0.22, L.pants);
    if (L.jacket) { b.box(0, 1.34, 0, 0.46, 0.6, 0.27, L.jacket); b.box(0, 1.36, 0.125, 0.14, 0.5, 0.03, L.shirt); }
    else b.box(0, 1.34, 0, 0.42, 0.58, 0.24, L.shirt);
    if (L.vest) b.box(0, 1.36, 0, 0.47, 0.5, 0.29, L.vest);
    if (L.badge) b.box(0.1, 1.48, 0.15, 0.06, 0.07, 0.02, '#e8c030');
    b.box(0, 1.67, 0, 0.12, 0.1, 0.12, L.skin);
    b.box(0, 1.84, 0, 0.26, 0.3, 0.27, L.skin);
    b.box(0, 1.79, 0.14, 0.05, 0.07, 0.04, L.skin);
    b.box(-0.06, 1.87, 0.136, 0.045, 0.035, 0.01, '#1a1a1a'); b.box(0.06, 1.87, 0.136, 0.045, 0.035, 0.01, '#1a1a1a');
    b.box(0, 1.74, 0.136, 0.09, 0.02, 0.01, '#7a3a30');
    if (L.glasses) b.box(0, 1.87, 0.145, 0.24, 0.06, 0.02, '#111');
    if (L.hairStyle !== 'bald') { b.box(0, 1.99, -0.01, 0.28, 0.08, 0.29, L.hair); b.box(0, 1.88, -0.13, 0.28, 0.22, 0.05, L.hair); b.box(-0.135, 1.9, 0, 0.03, 0.16, 0.25, L.hair); b.box(0.135, 1.9, 0, 0.03, 0.16, 0.25, L.hair); }
    if (L.hairStyle === 'long') b.box(0, 1.7, -0.14, 0.28, 0.42, 0.06, L.hair);
    if (L.beard) b.box(0, 1.74, 0.12, 0.24, 0.1, 0.06, L.hair);
    if (L.hat === 'cap') { b.box(0, 2.02, -0.01, 0.3, 0.08, 0.3, L.hatColor); b.box(0, 1.99, 0.18, 0.26, 0.03, 0.14, L.hatColor); }
    if (L.hat === 'hat') { b.box(0, 1.99, 0, 0.46, 0.03, 0.46, L.hatColor); b.box(0, 2.08, 0, 0.28, 0.16, 0.28, L.hatColor); }
    if (L.hat === 'police') { b.box(0, 2.03, 0, 0.3, 0.1, 0.3, '#13234a'); b.box(0, 1.99, 0.17, 0.28, 0.03, 0.12, '#111'); }
    if (L.hat === 'bandana') b.box(0, 1.98, 0, 0.29, 0.07, 0.3, L.hatColor);
    if (L.mask) b.box(0, 1.77, 0.07, 0.27, 0.14, 0.16, L.mask);
    if (L.bag) b.box(0, 1.35, -0.18, 0.32, 0.4, 0.14, '#4a3a2a');
    this.body = new THREE.Mesh(b.geometry(), HUMAN_MAT);
    const leg = () => { const lb = new Batch(); lb.box(0, -0.43, 0, 0.16, 0.86, 0.18, L.pants); lb.box(0, -0.88, 0.04, 0.17, 0.09, 0.27, L.shoes); return lb.geometry(); };
    const arm = (right) => { const ab = new Batch(); ab.box(0, -0.16, 0, 0.13, 0.32, 0.14, top); ab.box(0, -0.46, 0, 0.115, 0.32, 0.125, L.jacket ? L.jacket : L.skin); ab.box(0, -0.66, 0.01, 0.1, 0.11, 0.11, L.skin); return ab.geometry(); };
    this.legL = new THREE.Group(); this.legL.position.set(-0.1, 0.92, 0); this.legLm = new THREE.Mesh(leg(), HUMAN_MAT); this.legL.add(this.legLm);
    this.legR = new THREE.Group(); this.legR.position.set(0.1, 0.92, 0); this.legRm = new THREE.Mesh(leg(), HUMAN_MAT); this.legR.add(this.legRm);
    this.armL = new THREE.Group(); this.armL.position.set(-0.28, 1.6, 0); this.armLm = new THREE.Mesh(arm(false), HUMAN_MAT); this.armL.add(this.armLm);
    this.armR = new THREE.Group(); this.armR.position.set(0.28, 1.6, 0); this.armRm = new THREE.Mesh(arm(true), HUMAN_MAT); this.armR.add(this.armRm);
    this.gun = new THREE.Mesh(GUN_GEO, GUN_MAT); this.gun.visible = false; this.armR.add(this.gun);
    this.root.add(this.body, this.legL, this.legR, this.armL, this.armR);
    const sh = settings.shadows; for (const m of [this.body, this.legLm, this.legRm, this.armLm, this.armRm]) { m.castShadow = sh; }
  }
  setLook(l) { this.look = l; this.build(); }
  pose(dt, spd, st = {}) {
    this.t += dt;
    const g = this.group, r = this.root;
    if (st.down) {
      this.downT = Math.min(1, this.downT + dt * 4);
      g.rotation.x = -Math.PI / 2 * this.downT; r.position.y = 0.15 * this.downT;
      this.legL.rotation.x = 0.1; this.legR.rotation.x = -0.1; this.armL.rotation.z = 0.9; this.armR.rotation.z = -0.9; this.armL.rotation.x = this.armR.rotation.x = 0;
      return;
    }
    if (this.downT > 0) { this.downT = Math.max(0, this.downT - dt * 3); g.rotation.x = -Math.PI / 2 * this.downT; }
    if (st.sit) { this.legL.rotation.x = this.legR.rotation.x = -1.4; this.armL.rotation.x = this.armR.rotation.x = -0.9; r.position.y = 0; return; }
    const run = spd > 5.5;
    this.phase += dt * Math.min(spd, 9) * 1.75;
    const amp = clamp(spd / 3.5, 0, 1) * (run ? 0.95 : 0.55);
    const s = Math.sin(this.phase);
    r.position.y = Math.abs(Math.cos(this.phase)) * 0.06 * amp;
    r.rotation.x = lerp(r.rotation.x, run ? 0.14 : 0, Math.min(1, dt * 8));
    let lL = s * amp, lR = -s * amp, aL = -s * amp * 0.85, aR = s * amp * 0.85, zL = 0.07, zR = -0.07;
    if (spd < 0.3) { const br = Math.sin(this.t * 2) * 0.03; zL = 0.08 + br; zR = -0.08 - br; }
    if (st.jump) { lL = -0.7; lR = 0.35; aL = -2.4; aR = -2.4; zL = 0.3; zR = -0.3; }
    if (st.aim) { aR = -Math.PI / 2 + (st.pitch || 0); zR = 0.05; aL = -1.25 + (st.pitch || 0); zL = -0.45; }
    if (st.punch > 0) { aR = -Math.PI / 2 * Math.sin(st.punch * Math.PI) - 0.2; }
    if (st.wave) { aR = -2.8 + Math.sin(this.t * 8) * 0.3; zR = -0.3; }
    if (st.hands) { aL = aR = -2.9; zL = 0.25; zR = -0.25; }
    if (st.talk) { aR = -0.4 + Math.sin(this.t * 3) * 0.25; }
    const k = Math.min(1, dt * 14);
    this.legL.rotation.x = lerp(this.legL.rotation.x, lL, k); this.legR.rotation.x = lerp(this.legR.rotation.x, lR, k);
    this.armL.rotation.x = lerp(this.armL.rotation.x, aL, k); this.armR.rotation.x = lerp(this.armR.rotation.x, aR, k);
    this.armL.rotation.z = lerp(this.armL.rotation.z, zL, k); this.armR.rotation.z = lerp(this.armR.rotation.z, zR, k);
    this.gun.visible = !!st.gun;
  }
  dispose() { for (const m of [this.body, this.legLm, this.legRm, this.armLm, this.armRm]) if (m) m.geometry.dispose(); if (this.group.parent) this.group.parent.remove(this.group); }
}

/* === SEÇÃO 7: VEÍCULOS (MODELOS E FÍSICA) ========================== */
const CIV_COLORS = ['#c0392b', '#2c3e50', '#ecf0f1', '#7f8c8d', '#1f3a93', '#145a32', '#f39c12', '#111111', '#6c3483', '#a04000', '#d5d8dc', '#5d6d7e', '#b03a2e', '#21618c'];
const CAR_MODELS = {
  compacto: { name: 'Brisa Compacto', L: 3.9, W: 1.75, H: 1.45, cab: [0.5, -0.06], top: 31, acc: 10, brk: 24, grip: 7, steer: 0.62, hp: 800, price: 6000, wr: 0.33 },
  sedan: { name: 'Aurora Sedã', L: 4.7, W: 1.85, H: 1.45, cab: [0.46, -0.05], top: 37, acc: 11, brk: 25, grip: 7, steer: 0.58, hp: 1000, price: 12000, wr: 0.35 },
  taxi: { name: 'Táxi Aurora', L: 4.7, W: 1.85, H: 1.45, cab: [0.46, -0.05], top: 37, acc: 11, brk: 25, grip: 7, steer: 0.58, hp: 1000, price: 0, wr: 0.35, taxi: true, fixed: '#f2c12e' },
  esportivo: { name: 'Fúria GT', L: 4.5, W: 1.95, H: 1.18, cab: [0.36, -0.16], top: 54, acc: 18, brk: 30, grip: 8.5, steer: 0.56, hp: 900, price: 45000, wr: 0.34 },
  muscle: { name: 'Trovão V8', L: 4.8, W: 1.95, H: 1.35, cab: [0.36, -0.14], top: 48, acc: 15.5, brk: 25, grip: 5.8, steer: 0.55, hp: 1150, price: 28000, wr: 0.37 },
  suv: { name: 'Tora SUV', L: 4.8, W: 2.0, H: 1.85, cab: [0.58, -0.08], top: 37, acc: 10.5, brk: 23, grip: 6.5, steer: 0.55, hp: 1500, price: 22000, wr: 0.42 },
  picape: { name: 'Serra Picape', L: 5.2, W: 2.0, H: 1.8, cab: [0.3, 0.14], top: 35, acc: 10, brk: 22, grip: 6.2, steer: 0.52, hp: 1400, price: 16000, wr: 0.42, bed: true },
  van: { name: 'Van Cargo', L: 5.2, W: 2.0, H: 2.3, cab: [0.24, 0.36], top: 30, acc: 8, brk: 20, grip: 5.6, steer: 0.5, hp: 1500, price: 9000, wr: 0.38, box: true },
  policia: { name: 'Viatura PCE', L: 4.8, W: 1.9, H: 1.5, cab: [0.46, -0.05], top: 46, acc: 15, brk: 28, grip: 7.6, steer: 0.6, hp: 1300, price: 0, wr: 0.36, police: true, fixed: '#f4f4f4' },
  blindado: { name: 'Carro-Forte', L: 6.2, W: 2.3, H: 2.7, cab: [0.22, 0.37], top: 30, acc: 8, brk: 18, grip: 6, steer: 0.45, hp: 3000, price: 0, wr: 0.48, box: true, fixed: '#5a6a7a' },
  limo: { name: 'Limusine Valente', L: 6.8, W: 2.0, H: 1.5, cab: [0.64, -0.06], top: 42, acc: 12, brk: 22, grip: 6.5, steer: 0.45, hp: 2600, price: 0, wr: 0.36, fixed: '#0c0c0c' },
  caminhao: { name: 'Caminhão Baú', L: 7.6, W: 2.5, H: 3.2, cab: [0.22, 0.39], top: 25, acc: 6.5, brk: 16, grip: 6, steer: 0.42, hp: 3000, price: 0, wr: 0.5, box: true }
};
const CIV_MODELS = ['compacto', 'compacto', 'sedan', 'sedan', 'sedan', 'taxi', 'suv', 'picape', 'van', 'muscle', 'esportivo'];
const WHEEL_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
const CAR_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.45 });
const WHEEL_GEOS = {};
function wheelGeo(r) {
  if (WHEEL_GEOS[r]) return WHEEL_GEOS[r];
  const b = new Batch();
  const t = new THREE.CylinderGeometry(r, r, 0.28, 14); t.rotateZ(Math.PI / 2); b.addGeo(t, '#151515');
  const h = new THREE.CylinderGeometry(r * 0.6, r * 0.6, 0.3, 10); h.rotateZ(Math.PI / 2); b.addGeo(h, '#b8b8b8');
  const s = new THREE.BoxGeometry(0.31, r * 1.1, 0.08); b.addGeo(s, '#8a8a8a');
  return (WHEEL_GEOS[r] = b.geometry());
}
function buildCarMesh(v) {
  const M = v.M, L = M.L, W = M.W, H = M.H, cl = 0.3, col = v.color;
  const b = new Batch(), hb = new Batch(), tb = new Batch();
  const bodyH = (M.box || M.bed) ? 0.75 : H * 0.42, bodyY = cl + bodyH / 2;
  const glass = '#121b26';
  if (!M.box) {
    b.box(0, bodyY, 0, W, bodyH, L, col);
    b.box(0, cl + bodyH - 0.02, L * 0.33, W * 0.96, 0.06, L * 0.3, col);
    const cabH = H - bodyH - cl, cabL = L * M.cab[0], cabZ = L * M.cab[1], cy = cl + bodyH + cabH / 2;
    if (M.bed) {
      b.box(0, cy, cabZ, W * 0.9, cabH, cabL, glass); b.box(0, cl + bodyH + cabH - 0.04, cabZ, W * 0.92, 0.1, cabL * 1.02, col);
      const bz0 = cabZ - cabL / 2 - 0.1, bl = (bz0 + L / 2);
      b.box(-W / 2 + 0.06, cl + bodyH + 0.25, bz0 - bl / 2, 0.1, 0.5, bl, col); b.box(W / 2 - 0.06, cl + bodyH + 0.25, bz0 - bl / 2, 0.1, 0.5, bl, col);
      b.box(0, cl + bodyH + 0.25, -L / 2 + 0.06, W, 0.5, 0.1, col);
    } else {
      b.box(0, cy, cabZ, W * 0.86, cabH, cabL, glass);
      b.box(0, cl + bodyH + cabH - 0.03, cabZ, W * 0.84, 0.08, cabL * 0.82, col);
      for (const sx of [-1, 1]) { b.box(sx * W * 0.43, cy, cabZ + cabL * 0.47, 0.08, cabH, 0.1, col); b.box(sx * W * 0.43, cy, cabZ - cabL * 0.47, 0.08, cabH, 0.12, col); b.box(sx * W * 0.43, cy, cabZ, 0.08, cabH, 0.08, col); }
    }
  } else {
    const cabL = L * M.cab[0], cabZ = L * M.cab[1], cabH = H * 0.62;
    b.box(0, cl + 0.35, 0, W, 0.5, L, '#2a2a2a');
    b.box(0, cl + 0.5 + cabH / 2, cabZ, W, cabH, cabL, col);
    b.box(0, cl + 0.5 + cabH * 0.68, cabZ + cabL / 2 + 0.01, W * 0.86, cabH * 0.42, 0.04, glass);
    for (const sx of [-1, 1]) b.box(sx * (W / 2 + 0.01), cl + 0.5 + cabH * 0.68, cabZ + cabL * 0.12, 0.04, cabH * 0.38, cabL * 0.5, glass);
    const boxL = L - cabL - 0.25, boxZ = -L / 2 + boxL / 2;
    b.box(0, cl + 0.5 + (H - cl - 0.5) / 2, boxZ, W, H - cl - 0.5, boxL, M.fixed ? '#4a5866' : '#eeeeee');
    if (v.key === 'blindado') { b.box(0, H * 0.75, boxZ, W + 0.02, 0.35, boxL * 0.9, '#d8b040'); }
    if (v.key === 'van') b.box(0, H * 0.55, boxZ, W + 0.02, 0.25, boxL * 0.95, col);
  }
  b.box(0, cl + 0.12, L / 2 + 0.04, W * 0.98, 0.26, 0.16, '#222'); b.box(0, cl + 0.12, -L / 2 - 0.04, W * 0.98, 0.26, 0.16, '#222');
  b.box(0, cl + 0.02, 0, W * 0.9, 0.06, L * 0.92, '#111');
  b.box(0, bodyY + 0.02, L / 2 + 0.01, W * 0.42, Math.min(0.3, bodyH * 0.45), 0.03, '#0c0c0c');
  for (const sx of [-1, 1]) b.box(sx * (W / 2 + 0.08), cl + bodyH + 0.12, L * (M.box ? M.cab[1] + M.cab[0] * 0.4 : 0.22), 0.14, 0.1, 0.16, '#151515');
  const lightY = (M.box ? cl + 0.75 : bodyY + 0.08);
  for (const sx of [-1, 1]) { hb.box(sx * W * 0.36, lightY, L / 2 + 0.03, W * 0.2, 0.13, 0.05, '#ffffff'); tb.box(sx * W * 0.38, lightY, -L / 2 - 0.03, W * 0.18, 0.12, 0.05, '#ff2a2a'); }
  if (M.taxi) b.box(0, H + 0.13, -0.1, 0.6, 0.22, 0.3, '#ffe066');
  if (M.police) {
    b.box(0, cl + bodyH * 0.5, 0, W + 0.02, bodyH * 0.55, L * 0.5, '#111111');
    b.box(0, H + 0.06, -0.1, W * 0.7, 0.08, 0.3, '#222');
  }
  if (v.key === 'limo') b.box(0, cl + bodyH + 0.2, -L * 0.1, W * 0.87, 0.05, L * 0.3, '#d8c27a');
  if (v.key === 'muscle') b.box(0, cl + bodyH + 0.08, L * 0.3, W * 0.25, 0.12, L * 0.18, '#111');
  if (v.key === 'esportivo') b.box(0, H - 0.08, -L / 2 + 0.25, W * 0.9, 0.06, 0.35, '#111');
  const body = new THREE.Mesh(b.geometry(), CAR_MAT); body.castShadow = settings.shadows; body.receiveShadow = true;
  const head = new THREE.Mesh(hb.geometry(), Vehicles.headMat), tail = new THREE.Mesh(tb.geometry(), Vehicles.tailMat);
  const bodyG = new THREE.Group(); bodyG.add(body, head, tail);
  if (M.police) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.14, 0.26), Vehicles.sirenR); r.position.set(-0.32, H + 0.15, -0.1);
    const bl = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.14, 0.26), Vehicles.sirenB); bl.position.set(0.32, H + 0.15, -0.1);
    bodyG.add(r, bl);
  }
  v.group.add(bodyG); v.bodyG = bodyG; v.bodyMesh = body;
  const wr = M.wr, wg = wheelGeo(wr);
  v.wheels = [];
  for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
    const w = new THREE.Mesh(wg, WHEEL_MAT); w.rotation.order = 'YXZ';
    w.position.set(sx * (W / 2 - 0.12), wr, sz * (L / 2 - (M.box ? 1.1 : 0.78))); w.castShadow = false;
    v.group.add(w); v.wheels.push(w);
  }
}
const Vehicles = {
  list: [], headMat: null, tailMat: null, sirenR: null, sirenB: null,
  initMats() {
    this.headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4d8, emissiveIntensity: 0.2 });
    this.tailMat = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1a1a, emissiveIntensity: 1.2 });
    this.sirenR = new THREE.MeshStandardMaterial({ color: 0x440000, emissive: 0xff0000, emissiveIntensity: 0 });
    this.sirenB = new THREE.MeshStandardMaterial({ color: 0x000044, emissive: 0x2050ff, emissiveIntensity: 0 });
  },
  remove(v) { const i = this.list.indexOf(v); if (i >= 0) this.list.splice(i, 1); v.dispose(); }
};
let VID = 0;
class Vehicle {
  constructor(key, color, x, z, h = 0) {
    this.id = ++VID; this.key = key; this.M = CAR_MODELS[key];
    this.color = this.M.fixed || color || pick(CIV_COLORS);
    this.group = new THREE.Group(); scene.add(this.group);
    buildCarMesh(this);
    this.pos = this.group.position; this.pos.set(x, groundY(x, z), z);
    this.heading = h; this.vel = { x: 0, z: 0 }; this.fs = 0; this.steer = 0; this.spin = 0; this.pitch = 0; this.roll = 0;
    this.hp = this.M.hp; this.maxHp = this.M.hp; this.dead = false; this.burning = 0; this.wrecked = false;
    this.driver = null; this.ai = null; this.kind = 'parked'; this.upg = { engine: 0, brakes: 0, armor: 0 };
    this.locked = false; this.tag = null; this.persist = false; this.noExplode = false; this.smokeT = 0; this.hornT = 0;
    this.radius = this.M.W / 2 + 0.1; this.half = Math.max(0.3, this.M.L / 2 - this.M.W / 2 - 0.05);
    this.lastImpact = 0; this.invuln = false; this.stuckT = 0; this.revT = 0; this.mass = this.M.hp / 1000;
    this.group.rotation.y = h;
    Vehicles.list.push(this);
  }
  repaint(color) { this.color = color; this.group.remove(this.bodyG); this.bodyMesh.geometry.dispose(); for (const w of this.wheels) this.group.remove(w); buildCarMesh(this); this.group.rotation.y = this.heading; }
  fwdX() { return Math.sin(this.heading); } fwdZ() { return Math.cos(this.heading); }
  /* física arcade com derrapagem */
  physics(dt, inp) {
    const M = this.M, eng = 1 + 0.14 * this.upg.engine, top = M.top * eng * (this.dead ? 0 : 1) * (this.hp < this.maxHp * 0.2 ? 0.7 : 1);
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    let fs = this.vel.x * fx + this.vel.z * fz;
    let lx = this.vel.x - fx * fs, lz = this.vel.z - fz * fs;
    const th = this.dead ? 0 : inp.throttle, br = inp.brake;
    if (th > 0) { if (fs < -0.5) fs += M.brk * dt * th; else fs += M.acc * eng * th * dt * Math.max(0, 1 - Math.pow(Math.max(0, fs) / top, 2)); }
    if (br > 0) { if (fs > 0.5) fs -= M.brk * (1 + 0.15 * this.upg.brakes) * dt * br; else if (!this.dead) fs -= M.acc * 0.7 * dt * br * (fs > -top * 0.32 ? 1 : 0); }
    fs -= fs * 0.08 * dt;
    if (th === 0 && br === 0) fs -= Math.sign(fs) * Math.min(Math.abs(fs), 2.2 * dt);
    if (inp.handbrake) fs -= Math.sign(fs) * Math.min(Math.abs(fs), 7 * dt);
    const grip = inp.handbrake ? M.grip * 0.16 : M.grip * (1 - G.rain * 0.25);
    const k = Math.exp(-grip * dt); lx *= k; lz *= k;
    const target = inp.steer * M.steer / (1 + Math.abs(fs) * 0.035);
    this.steer += (target - this.steer) * Math.min(1, dt * 7);
    const yaw = fs / (M.L * 0.62) * Math.tan(this.steer) * (inp.handbrake ? 1.35 : 1);
    this.heading = wrapAngle(this.heading + yaw * dt);
    const nfx = Math.sin(this.heading), nfz = Math.cos(this.heading);
    // velocidade lateral preserva parte da inércia ao virar (derrapagem)
    this.vel.x = nfx * fs + lx; this.vel.z = nfz * fs + lz;
    const prevFs = this.fs; this.fs = fs;
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
    this.collideStatic();
    const gy = groundY(this.pos.x, this.pos.z); this.pos.y = lerp(this.pos.y, gy, Math.min(1, dt * 12));
    this.pitch = lerp(this.pitch, clamp((fs - prevFs) / dt * -0.004, -0.06, 0.06), Math.min(1, dt * 6));
    this.roll = lerp(this.roll, clamp(-yaw * fs * 0.004, -0.07, 0.07), Math.min(1, dt * 6));
  }
  collideStatic() {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    let worst = 0;
    for (const s of [1, -1, 0]) {
      const c = { x: this.pos.x + fx * this.half * s, z: this.pos.z + fz * this.half * s };
      const ox = c.x, oz = c.z;
      const res = Colliders.resolve(c, this.radius, this.pos.y + 0.2);
      if (res.hit) {
        this.pos.x += c.x - ox; this.pos.z += c.z - oz;
        const vn = this.vel.x * res.nx + this.vel.z * res.nz;
        if (vn < 0) { this.vel.x -= res.nx * vn * 1.3; this.vel.z -= res.nz * vn * 1.3; worst = Math.max(worst, -vn); }
      }
    }
    if (worst > 0) {
      this.vel.x *= 0.85; this.vel.z *= 0.85;
      if (worst > 5) { this.damage(worst * worst * 0.9, 'crash'); if (this.driver === 'player') { SFX.crash(worst / 25); G.shake = Math.max(G.shake, worst / 40); } }
    }
  }
  damage(a, src) {
    if (this.wrecked || this.invuln) return;
    a *= 1 - 0.18 * this.upg.armor; if (this.M.armored) a *= 0.6;
    this.hp -= a;
    if (this.hp <= 0 && !this.dead) {
      this.hp = 0; this.dead = true;
      if (this.noExplode) { this.burning = 0; } else this.burning = 4;
      if (this.onDead) this.onDead(src);
    }
  }
  explode() {
    if (this.wrecked) return; this.wrecked = true; this.dead = true; this.burning = 0;
    FX.explosion(this.pos.clone().add(new THREE.Vector3(0, 1, 0)), 1.2);
    this.bodyMesh.geometry.dispose(); this.group.remove(this.bodyG);
    const b = new Batch(); b.box(0, 0.6, 0, this.M.W, 0.6, this.M.L, '#1c1a18'); b.box(0, 1.1, -0.2, this.M.W * 0.8, 0.5, this.M.L * 0.45, '#0f0e0d');
    this.bodyMesh = new THREE.Mesh(b.geometry(), HUMAN_MAT); this.bodyG = new THREE.Group(); this.bodyG.add(this.bodyMesh); this.group.add(this.bodyG);
    this.vel.x *= 0.3; this.vel.z *= 0.3;
    Combat.blast(this.pos, 8, 600, this);
    if (Player.vehicle === this) Player.hurt(200, 'explosão');
    if (this.onExplode) this.onExplode();
  }
  updateVisual(dt) {
    this.group.rotation.y = this.heading;
    this.bodyG.rotation.x = this.pitch; this.bodyG.rotation.z = this.roll;
    this.spin += this.fs * dt / this.M.wr;
    for (let i = 0; i < 4; i++) { const w = this.wheels[i]; w.rotation.x = this.spin; w.rotation.y = i < 2 ? this.steer : 0; }
    if (this.burning > 0) {
      this.burning -= dt; this.smokeT -= dt;
      if (this.smokeT <= 0) { this.smokeT = 0.05; FX.fireAt(this.pos.x + rand(-0.6, 0.6), this.pos.y + 1.2, this.pos.z + rand(-1, 1)); }
      if (this.burning <= 0) this.explode();
    } else if (!this.wrecked && this.hp < this.maxHp * 0.35) {
      this.smokeT -= dt; if (this.smokeT <= 0) { this.smokeT = this.hp < this.maxHp * 0.15 ? 0.06 : 0.14; FX.smokeAt(this.pos.x + Math.sin(this.heading) * this.M.L * 0.35, this.pos.y + 1.1, this.pos.z + Math.cos(this.heading) * this.M.L * 0.35, this.hp < this.maxHp * 0.15); }
    } else if (this.wrecked) { this.smokeT -= dt; if (this.smokeT <= 0) { this.smokeT = 0.3; FX.smokeAt(this.pos.x, this.pos.y + 1.3, this.pos.z, true); } }
  }
  dispose() { scene.remove(this.group); this.bodyMesh.geometry.dispose(); }
}

/* === SEÇÃO 8: PARTÍCULAS, EXPLOSÕES E EFEITOS ======================= */
const FX = {
  systems: [], tracers: [], scale: 1,
  makeSys(max, additive) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(max * 3), col = new Float32Array(max * 4), size = new Float32Array(max);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('pcolor', new THREE.BufferAttribute(col, 4)); geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 400 } },
      vertexShader: 'attribute float size; attribute vec4 pcolor; varying vec4 vC; uniform float uScale; void main(){ vC = pcolor; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * uScale / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying vec4 vC; void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c); if (d > 0.5) discard; float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(vC.rgb, vC.a * a); }',
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending
    });
    const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; pts.renderOrder = additive ? 5 : 4; scene.add(pts);
    const s = { pts, geo, pos, col, size, max, P: [] }; this.systems.push(s); return s;
  },
  init() {
    this.smoke = this.makeSys(700, false); this.fire = this.makeSys(700, true);
    const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(40 * 6), 3));
    this.tracerLines = new THREE.LineSegments(tg, new THREE.LineBasicMaterial({ color: 0xffe0a0, transparent: true, opacity: 0.9 }));
    this.tracerLines.frustumCulled = false; scene.add(this.tracerLines);
  },
  emit(s, x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, grav = 0, drag = 1) {
    if (s.P.length >= s.max) s.P.shift();
    s.P.push({ x, y, z, vx, vy, vz, life, t: 0, s0, s1, r, g, b, a, grav, drag });
  },
  fireAt(x, y, z) { this.emit(this.fire, x, y, z, rand(-0.5, 0.5), rand(1.5, 3), rand(-0.5, 0.5), rand(0.35, 0.7), 1.2, 0.3, 1, rand(0.35, 0.6), 0.1, 0.9); this.smokeAt(x, y + 0.5, z, true); },
  smokeAt(x, y, z, dark) { const c = dark ? rand(0.08, 0.15) : rand(0.45, 0.6); this.emit(this.smoke, x, y, z, rand(-0.4, 0.4), rand(1, 2.2), rand(-0.4, 0.4), rand(1.4, 2.4), 0.6, 2.6, c, c, c, dark ? 0.6 : 0.35); },
  explosion(p, scale = 1) {
    for (let i = 0; i < 60 * scale; i++) {
      const a = Math.random() * Math.PI * 2, e = rand(-0.2, 1), sp = rand(4, 14) * scale;
      this.emit(this.fire, p.x, p.y, p.z, Math.cos(a) * sp * (1 - e * 0.5), e * sp, Math.sin(a) * sp * (1 - e * 0.5), rand(0.4, 1.0), rand(2, 4) * scale, 0.5, 1, rand(0.4, 0.8), rand(0.05, 0.2), 1, -4, 2.5);
    }
    for (let i = 0; i < 40 * scale; i++) {
      const a = Math.random() * Math.PI * 2, sp = rand(1, 6) * scale, c = rand(0.06, 0.2);
      this.emit(this.smoke, p.x + rand(-1, 1), p.y + rand(0, 2), p.z + rand(-1, 1), Math.cos(a) * sp, rand(2, 7), Math.sin(a) * sp, rand(2, 4.5), 2 * scale, 7 * scale, c, c, c, 0.75, 0, 1.4);
    }
    for (let i = 0; i < 25; i++) this.emit(this.fire, p.x, p.y, p.z, rand(-15, 15), rand(4, 18), rand(-15, 15), rand(0.6, 1.4), 0.25, 0.1, 1, 0.8, 0.3, 1, -18, 0.3);
    Env.flash.position.copy(p); Env.flash.position.y += 2; Env.flash.intensity = 260 * scale;
    G.shake = Math.max(G.shake, clamp(1.6 - camera.position.distanceTo(p) / 60, 0, 1.4));
    const fl = $('flash'); if (camera.position.distanceTo(p) < 60) { fl.style.transition = 'none'; fl.style.opacity = 0.35; requestAnimationFrame(() => { fl.style.transition = 'opacity .5s'; fl.style.opacity = 0; }); }
    SFX.explosion(p);
    if (G.profile) G.profile.stats.explosions++;
  },
  muzzle(p) { for (let i = 0; i < 4; i++) this.emit(this.fire, p.x, p.y, p.z, rand(-1, 1), rand(-1, 1), rand(-1, 1), 0.06, 0.5, 0.1, 1, 0.8, 0.4, 1); Env.flash.position.copy(p); Env.flash.intensity = Math.max(Env.flash.intensity, 25); },
  sparks(p, n = 6) { for (let i = 0; i < n; i++) this.emit(this.fire, p.x, p.y, p.z, rand(-4, 4), rand(1, 5), rand(-4, 4), rand(0.15, 0.35), 0.18, 0.05, 1, 0.85, 0.4, 1, -12); },
  dust(p) { for (let i = 0; i < 6; i++) this.emit(this.smoke, p.x, p.y, p.z, rand(-1, 1), rand(0.5, 1.5), rand(-1, 1), rand(0.5, 1), 0.4, 1.4, 0.55, 0.52, 0.48, 0.4); },
  tracer(a, b) { this.tracers.push({ a: a.clone(), b: b.clone(), life: 0.05 }); if (this.tracers.length > 40) this.tracers.shift(); },
  update(dt) {
    this.scale = renderer.domElement.height * 0.5 / Math.tan(THREE.MathUtils.degToRad(camera.fov) * 0.5);
    for (const s of this.systems) {
      s.pts.material.uniforms.uScale.value = this.scale;
      let n = 0;
      for (let i = s.P.length - 1; i >= 0; i--) { const p = s.P[i]; p.t += dt; if (p.t >= p.life) s.P.splice(i, 1); }
      for (const p of s.P) {
        const f = Math.exp(-p.drag * dt); p.vx *= f; p.vy = p.vy * f + p.grav * dt; p.vz *= f;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; if (p.y < 0.05) { p.y = 0.05; p.vy *= -0.2; }
        const k = p.t / p.life;
        s.pos[n * 3] = p.x; s.pos[n * 3 + 1] = p.y; s.pos[n * 3 + 2] = p.z;
        s.col[n * 4] = p.r; s.col[n * 4 + 1] = p.g * (1 - k * 0.5); s.col[n * 4 + 2] = p.b; s.col[n * 4 + 3] = p.a * (1 - k) * (k < 0.1 ? k * 10 : 1);
        s.size[n] = lerp(p.s0, p.s1, k); n++;
      }
      s.geo.attributes.position.needsUpdate = s.geo.attributes.pcolor.needsUpdate = s.geo.attributes.size.needsUpdate = true;
      s.geo.setDrawRange(0, n);
    }
    const arr = this.tracerLines.geometry.attributes.position.array; arr.fill(0); let i = 0;
    for (let k = this.tracers.length - 1; k >= 0; k--) { const t = this.tracers[k]; t.life -= dt; if (t.life <= 0) { this.tracers.splice(k, 1); continue; } }
    for (const t of this.tracers) { if (i >= 40) break; arr.set([t.a.x, t.a.y, t.a.z, t.b.x, t.b.y, t.b.z], i * 6); i++; }
    this.tracerLines.geometry.attributes.position.needsUpdate = true; this.tracerLines.geometry.setDrawRange(0, i * 2);
  }
};

/* Objetos explosivos (barris e bombas de combustível) */
const Explosives = {
  list: [],
  init() {
    const bg = new THREE.CylinderGeometry(0.45, 0.45, 1.2, 12); bg.translate(0, 0.6, 0);
    const bm = new THREE.MeshStandardMaterial({ color: 0xb02a1a, roughness: 0.5, metalness: 0.4 });
    const pg = new THREE.BoxGeometry(0.9, 1.8, 0.6); pg.translate(0, 0.9, 0);
    const pm = new THREE.MeshStandardMaterial({ color: 0xd8d8d8, roughness: 0.5, emissive: 0x401010, emissiveIntensity: 0.3 });
    for (const s of EXPLOSIVE_SPOTS) {
      const m = new THREE.Mesh(s.kind === 'pump' ? pg : bg, s.kind === 'pump' ? pm : bm);
      m.position.set(s.x, groundY(s.x, s.z), s.z); m.castShadow = true; scene.add(m);
      const r = s.kind === 'pump' ? 0.5 : 0.45;
      const col = Colliders.add(s.x - r, s.z - r, s.x + r, s.z + r, s.kind === 'pump' ? 1.8 : 1.2, 'exp');
      this.list.push({ m, x: s.x, z: s.z, hp: s.kind === 'pump' ? 60 : 30, kind: s.kind, col, alive: true, respawn: 0 });
    }
  },
  hit(e, dmg) {
    if (!e.alive) return; e.hp -= dmg;
    if (e.hp <= 0) {
      e.alive = false; e.m.visible = false; e.col.alive = false; e.respawn = 120;
      const p = new THREE.Vector3(e.x, 1, e.z); FX.explosion(p, e.kind === 'pump' ? 1.6 : 1);
      setTimeout(() => Combat.blast(p, e.kind === 'pump' ? 11 : 7, e.kind === 'pump' ? 900 : 500, null), 60);
      if (Combat.byPlayer) Crime.commit('Explosão em via pública', 2, p);
    }
  },
  update(dt) {
    for (const e of this.list) if (!e.alive) { e.respawn -= dt; if (e.respawn <= 0 && dist2D(e.x, e.z, Player.pos.x, Player.pos.z) > 80) { e.alive = true; e.hp = e.kind === 'pump' ? 60 : 30; e.m.visible = true; e.col.alive = true; } }
  }
};

/* === SEÇÃO 9: JOGADOR, CÂMERA E COMBATE ============================= */
const Focus = { x: 0, z: 0 };
const Road = {
  node(i, j) { return { i: clamp(i, 0, N), j: clamp(j, 0, N) }; },
  pos(n) { return { x: np(n.i), z: np(n.j) }; },
  nearest(x, z) { return { i: clamp(Math.round((x + HALF) / CELL), 0, N), j: clamp(Math.round((z + HALF) / CELL), 0, N) }; },
  neighbors(n) { const out = []; if (n.i > 0) out.push({ i: n.i - 1, j: n.j }); if (n.i < N) out.push({ i: n.i + 1, j: n.j }); if (n.j > 0) out.push({ i: n.i, j: n.j - 1 }); if (n.j < N) out.push({ i: n.i, j: n.j + 1 }); return out; },
  path(a, b) {
    const key = (n) => n.i * 100 + n.j, prev = new Map(), q = [a]; prev.set(key(a), null);
    while (q.length) { const c = q.shift(); if (c.i === b.i && c.j === b.j) break; for (const nb of this.neighbors(c)) { const k = key(nb); if (!prev.has(k)) { prev.set(k, c); q.push(nb); } } }
    const out = []; let c = b; if (!prev.has(key(b))) return [a];
    while (c) { out.unshift(c); c = prev.get(key(c)); }
    return out;
  }
};
/* Seguidor de ruas: gera segmentos (retas e curvas) na faixa da direita */
class RoadFollower {
  constructor(a, b, dest) {
    this.segs = []; this.s = 0; this.prev = a; this.cur = b; this.dest = dest || null; this.lane = 4;
    this.pushEdge(a, b); this.extend();
  }
  dir(a, b) { const pa = Road.pos(a), pb = Road.pos(b), dx = pb.x - pa.x, dz = pb.z - pa.z, l = Math.hypot(dx, dz) || 1; return { x: dx / l, z: dz / l }; }
  pushEdge(a, b) {
    const pa = Road.pos(a), pb = Road.pos(b), d = this.dir(a, b), r = { x: -d.z, z: d.x }, L = this.lane;
    const p0 = { x: pa.x + d.x * 10 + r.x * L, z: pa.z + d.z * 10 + r.z * L }, p1 = { x: pb.x - d.x * 10 + r.x * L, z: pb.z - d.z * 10 + r.z * L };
    this.segs.push({ t: 'L', p0, p1, len: Math.hypot(p1.x - p0.x, p1.z - p0.z) });
  }
  chooseNext(prev, cur) {
    let opts = Road.neighbors(cur).filter(n => !(n.i === prev.i && n.j === prev.j));
    if (!opts.length) opts = [prev];
    if (this.dest && Math.random() < 0.8) {
      const dp = Road.pos(this.dest); opts.sort((a, b) => { const pa = Road.pos(a), pb = Road.pos(b); return Math.hypot(pa.x - dp.x, pa.z - dp.z) - Math.hypot(pb.x - dp.x, pb.z - dp.z); });
      if (cur.i === this.dest.i && cur.j === this.dest.j) return pick(opts);
      return opts[0];
    }
    const d0 = this.dir(prev, cur), straight = opts.find(n => { const d = this.dir(cur, n); return d.x * d0.x + d.z * d0.z > 0.9; });
    if (straight && Math.random() < 0.5) return straight;
    return pick(opts);
  }
  extend() {
    while (this.segs.length < 3) {
      const nx = this.chooseNext(this.prev, this.cur);
      const d1 = this.dir(this.prev, this.cur), d2 = this.dir(this.cur, nx), r1 = { x: -d1.z, z: d1.x }, r2 = { x: -d2.z, z: d2.x }, pc = Road.pos(this.cur), L = this.lane;
      const p0 = { x: pc.x - d1.x * 10 + r1.x * L, z: pc.z - d1.z * 10 + r1.z * L }, p2 = { x: pc.x + d2.x * 10 + r2.x * L, z: pc.z + d2.z * 10 + r2.z * L };
      const dot = d1.x * d2.x + d1.z * d2.z;
      let p1;
      if (dot > 0.9) p1 = { x: (p0.x + p2.x) / 2, z: (p0.z + p2.z) / 2 };
      else if (dot < -0.9) p1 = { x: pc.x + d1.x * 4, z: pc.z + d1.z * 4 };
      else p1 = { x: pc.x + r1.x * L + r2.x * L, z: pc.z + r1.z * L + r2.z * L };
      let len = 0, lx = p0.x, lz = p0.z;
      for (let k = 1; k <= 8; k++) { const t = k / 8, x = (1 - t) * (1 - t) * p0.x + 2 * (1 - t) * t * p1.x + t * t * p2.x, z = (1 - t) * (1 - t) * p0.z + 2 * (1 - t) * t * p1.z + t * t * p2.z; len += Math.hypot(x - lx, z - lz); lx = x; lz = z; }
      this.segs.push({ t: 'Q', p0, p1, p2, len: Math.max(0.5, len) });
      this.pushEdge(this.cur, nx);
      this.prev = this.cur; this.cur = nx;
    }
  }
  advance(ds) { this.s += ds; while (this.segs.length && this.s > this.segs[0].len) { this.s -= this.segs[0].len; this.segs.shift(); this.extend(); } }
  sample(ahead = 0) {
    let s = this.s + ahead, i = 0;
    while (i < this.segs.length - 1 && s > this.segs[i].len) { s -= this.segs[i].len; i++; }
    const g = this.segs[i], t = clamp(s / g.len, 0, 1);
    if (g.t === 'L') { const dx = g.p1.x - g.p0.x, dz = g.p1.z - g.p0.z, l = Math.hypot(dx, dz) || 1; return { x: g.p0.x + dx * t, z: g.p0.z + dz * t, dx: dx / l, dz: dz / l, curve: false }; }
    const x = (1 - t) * (1 - t) * g.p0.x + 2 * (1 - t) * t * g.p1.x + t * t * g.p2.x, z = (1 - t) * (1 - t) * g.p0.z + 2 * (1 - t) * t * g.p1.z + t * t * g.p2.z;
    let dx = 2 * (1 - t) * (g.p1.x - g.p0.x) + 2 * t * (g.p2.x - g.p1.x), dz = 2 * (1 - t) * (g.p1.z - g.p0.z) + 2 * t * (g.p2.z - g.p1.z); const l = Math.hypot(dx, dz) || 1;
    return { x, z, dx: dx / l, dz: dz / l, curve: true };
  }
  reached() { return this.dest && this.prev.i === this.dest.i && this.prev.j === this.dest.j; }
}
/* cria um seguidor de rua alinhado com a posição e a direção atual do carro */
function roadFollowerFor(x, z, h, dest) {
  const fx = Math.sin(h), fz = Math.cos(h), gi = (x + HALF) / CELL, gj = (z + HALF) / CELL;
  const ri = clamp(Math.round(gi), 0, N), rj = clamp(Math.round(gj), 0, N);
  const onV = Math.abs(x - np(ri)) < 10, onH = Math.abs(z - np(rj)) < 10;
  let a, b;
  if (onH && (!onV || Math.abs(fx) >= Math.abs(fz))) { const i0 = clamp(Math.floor(gi), 0, N - 1); a = { i: fx >= 0 ? i0 : i0 + 1, j: rj }; b = { i: fx >= 0 ? i0 + 1 : i0, j: rj }; }
  else if (onV) { const j0 = clamp(Math.floor(gj), 0, N - 1); a = { i: ri, j: fz >= 0 ? j0 : j0 + 1 }; b = { i: ri, j: fz >= 0 ? j0 + 1 : j0 }; }
  else {
    a = Road.nearest(x, z); let best = null, bs = -9;
    for (const nb of Road.neighbors(a)) { const pa = Road.pos(a), pb = Road.pos(nb), dx = pb.x - pa.x, dz = pb.z - pa.z, l = Math.hypot(dx, dz) || 1, sc = (dx * fx + dz * fz) / l; if (sc > bs) { bs = sc; best = nb; } }
    b = best;
  }
  const rf = new RoadFollower(a, b, dest);
  const g = rf.segs[0], dx = g.p1.x - g.p0.x, dz = g.p1.z - g.p0.z, L = Math.hypot(dx, dz) || 1;
  rf.s = clamp(((x - g.p0.x) * dx + (z - g.p0.z) * dz) / L, 0, g.len - 0.1);
  return rf;
}
function roadFollowerNear(x, z, dest) {
  const n = Road.nearest(x, z), nbs = Road.neighbors(n);
  let best = nbs[0], bd = 1e9;
  for (const nb of nbs) { const p = Road.pos(nb), pn = Road.pos(n); const mx = (p.x + pn.x) / 2, mz = (p.z + pn.z) / 2, d = Math.hypot(mx - x, mz - z); if (d < bd) { bd = d; best = nb; } }
  const rf = new RoadFollower(n, best, dest);
  return rf;
}

const WEAPONS = {
  punho: { name: 'Punhos', dmg: 24, rate: 0.45, range: 1.9 },
  pistola: { name: 'Pistola', dmg: 36, rate: 0.3, range: 130, spread: 0.008 },
  smg: { name: 'Submetralhadora', dmg: 19, rate: 0.085, range: 100, spread: 0.025, auto: true }
};
const Player = {
  human: null, pos: null, heading: 0, vx: 0, vz: 0, vy: 0, onGround: true, health: 100, armor: 0, vehicle: null,
  weapon: 'punho', fireCD: 0, punchT: 0, aimT: 0, radio: true, dead: false, lockT: 0, speed: 0, regenT: 0, hurtT: 0, lastPos: null,
  init() {
    this.human = new Human(this.look()); scene.add(this.human.group); this.pos = this.human.group.position;
  },
  look() {
    const c = G.profile ? G.profile.clothes : newProfile().clothes;
    return { skin: '#d9a27a', hair: '#1a1209', hairStyle: 'short', shirt: c.shirt, pants: c.pants, shoes: c.shoes, jacket: c.jacket === 'none' ? null : c.jacket, hat: c.hat === 'none' ? null : c.hat, hatColor: c.hatColor, glasses: c.glasses, beard: true };
  },
  refreshLook() { this.human.setLook(this.look()); },
  maxHealth() { return 100 + (Stats.level() - 1) * 5; },
  ref() { return this.vehicle ? this.vehicle.pos : this.pos; },
  spd() { return this.vehicle ? Math.abs(this.vehicle.fs) : this.speed; },
  place(x, z, h = 0) {
    if (this.vehicle) this.exitVehicle(true);
    this.pos.set(x, groundY(x, z), z); this.heading = h; this.vx = this.vz = this.vy = 0; Cam.yaw = h; Cam.pitch = 0.25;
    this.human.group.visible = true;
  },
  hurt(d, src) {
    if (this.dead || G.cine || Missions.godMode) return;
    if (this.armor > 0) { const a = Math.min(this.armor, d * 0.7); this.armor -= a; d -= a; }
    this.health -= d; this.hurtT = 0.4; this.regenT = 6;
    if (d > 3) SFX.hurt();
    $('damage-vignette').style.boxShadow = `inset 0 0 160px rgba(255,0,0,${clamp(d / 30, 0.25, 0.7)})`;
    setTimeout(() => $('damage-vignette').style.boxShadow = 'inset 0 0 160px rgba(255,0,0,0)', 220);
    if (this.health <= 0) { this.health = 0; Fate.wasted(src); }
  },
  enterVehicle(v) {
    if (v.locked) { UI.note(v.lockMsg || 'Este veículo está trancado.', 'bad'); return; }
    if (v.wrecked) return;
    let crime = !v.owned && v.tag !== 'mission-free';
    if (v.driver === 'npc') {
      const ex = v.pos.x - Math.cos(v.heading) * -2.2, ez = v.pos.z + Math.sin(v.heading) * -2.2;
      const npc = NPCs.spawnPed(ex, ez, v.driverLook); npc.flee(this.pos, 10); npc.hp = 60;
      Crime.commit('Roubo de veículo (assalto)', v.M.police ? 3 : 1, v.pos);
      crime = false;
    } else if (v.driver === 'cop') {
      Crime.commit('Roubo de viatura', 3, v.pos); crime = false;
    }
    if (crime) { Crime.commit(v.M.police ? 'Roubo de viatura' : 'Roubo de veículo', v.M.police ? 3 : 1, v.pos, { chance: v.M.police ? 1 : 0.35 }); }
    if (!v.owned && !v.stolenOnce) { v.stolenOnce = true; G.profile.stats.carsStolen++; }
    v.ai = null; v.kind = 'player'; v.driver = 'player'; v.persist = true; this.vehicle = v;
    this.human.group.visible = false; SFX.click();
    if (Missions.active) Missions.active.onEnter(v);
  },
  exitVehicle(force) {
    const v = this.vehicle; if (!v) return;
    if (!force && Math.abs(v.fs) > 9) { this.hurt(12, 'queda'); }
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading), rx = -fz, rz = fx;
    let x = v.pos.x - rx * (v.M.W / 2 + 0.9), z = v.pos.z - rz * (v.M.W / 2 + 0.9);
    if (Colliders.inside(x, 1, z, 0.3)) { x = v.pos.x + rx * (v.M.W / 2 + 0.9); z = v.pos.z + rz * (v.M.W / 2 + 0.9); }
    if (Colliders.inside(x, 1, z, 0.3)) { x = v.pos.x + fx * (v.M.L / 2 + 1); z = v.pos.z + fz * (v.M.L / 2 + 1); }
    this.pos.set(x, groundY(x, z), z); this.heading = v.heading; this.vx = this.vz = 0;
    v.driver = null; v.kind = 'parked'; this.vehicle = null; this.human.group.visible = true;
    SFX.setEngine(false, 0, 0); Env.head.intensity = 0;
  },
  update(dt) {
    if (this.dead) return;
    this.fireCD -= dt; this.punchT = Math.max(0, this.punchT - dt * 3); this.aimT -= dt; this.hurtT -= dt;
    // regeneração lenta até 40%
    this.regenT -= dt; if (this.regenT <= 0 && this.health < this.maxHealth() * 0.4) this.health = Math.min(this.maxHealth() * 0.4, this.health + dt * 2);
    const locked = G.cine || G.inputLocked || Dialog.active;
    if (this.vehicle) { this.updateDriving(dt, locked); return; }
    // ---- a pé ----
    let mx = 0, mz = 0, run = false;
    if (!locked) {
      const m = Input.move(); run = Input.running();
      const fx = Math.sin(Cam.yaw), fz = Math.cos(Cam.yaw), rx = -fz, rz = fx;
      mx = fx * m.y + rx * m.x; mz = fz * m.y + rz * m.x;
    }
    const len = Math.hypot(mx, mz), aiming = this.weapon !== 'punho' && (Input.aiming() || this.aimT > 0) && !locked;
    let ts = len > 0.08 ? (run && !aiming ? 8.2 : 4.3) * Math.min(1, len) : 0;
    if (aiming) ts *= 0.6;
    const nx = len > 0.08 ? mx / len : 0, nz = len > 0.08 ? mz / len : 0;
    const acc = this.onGround ? 12 : 2.5;
    this.vx = lerp(this.vx, nx * ts, Math.min(1, dt * acc)); this.vz = lerp(this.vz, nz * ts, Math.min(1, dt * acc));
    if (aiming) this.heading = Cam.yaw;
    else if (len > 0.08) this.heading = this.heading + wrapAngle(Math.atan2(nx, nz) - this.heading) * Math.min(1, dt * 12);
    const ox = this.pos.x, oz = this.pos.z;
    this.pos.x += this.vx * dt; this.pos.z += this.vz * dt;
    Colliders.resolve(this.pos, 0.35, this.pos.y);
    this.collideVehicles();
    // pulo / gravidade
    if (!locked && Input.consume('jump') && this.onGround) { this.vy = 6.8; this.onGround = false; }
    this.vy -= 20 * dt; this.pos.y += this.vy * dt;
    const gy = groundY(this.pos.x, this.pos.z);
    if (this.pos.y <= gy) { this.pos.y = gy; this.vy = 0; this.onGround = true; } else if (this.pos.y > gy + 0.05) this.onGround = this.vy === 0;
    this.speed = Math.hypot(this.pos.x - ox, this.pos.z - oz) / Math.max(dt, 1e-4);
    G.profile.stats.distFoot += Math.min(this.speed * dt, 1);
    this.human.group.rotation.y = this.heading;
    // combate
    if (!locked) {
      if (Input.consume('weapon')) this.cycleWeapon();
      const w = WEAPONS[this.weapon];
      const firing = w.auto ? Input.fireHeld() : Input.consume('fire');
      if (firing && this.fireCD <= 0) Combat.playerFire();
    } else Input.consume('fire');
    this.human.pose(dt, this.speed, { aim: aiming && this.weapon !== 'punho', pitch: clamp(-Cam.pitch + 0.2, -0.6, 0.6), jump: !this.onGround, punch: this.punchT, gun: this.weapon !== 'punho' });
    $('crosshair').classList.toggle('hidden', !(aiming || (this.weapon !== 'punho' && Input.isLocked())) || G.cine);
  },
  cycleWeapon() {
    const order = ['punho', 'pistola', 'smg'].filter(k => k === 'punho' || (G.profile.weapons[k] && G.profile.weapons[k].owned));
    const i = order.indexOf(this.weapon); this.weapon = order[(i + 1) % order.length]; SFX.click();
  },
  collideVehicles() {
    for (const v of Vehicles.list) {
      const dx = this.pos.x - v.pos.x, dz = this.pos.z - v.pos.z; if (dx * dx + dz * dz > 49) continue;
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      const lf = dx * fx + dz * fz, ls = dx * -fz + dz * fx, hl = v.M.L / 2 + 0.35, hw = v.M.W / 2 + 0.35;
      if (Math.abs(lf) < hl && Math.abs(ls) < hw && this.pos.y < v.pos.y + v.M.H) {
        const spd = Math.hypot(v.vel.x, v.vel.z);
        if (spd > 5 && v.driver !== 'player') { this.hurt(spd * 1.6, 'atropelamento'); this.vx = v.vel.x * 0.8; this.vz = v.vel.z * 0.8; this.vy = 3; }
        const pf = hl - Math.abs(lf), ps = hw - Math.abs(ls);
        if (pf < ps) { const s = Math.sign(lf) * pf; this.pos.x += fx * s; this.pos.z += fz * s; }
        else { const s = Math.sign(ls) * ps; this.pos.x += -fz * s; this.pos.z += fx * s; }
      }
    }
  },
  updateDriving(dt, locked) {
    const v = this.vehicle;
    const inp = locked ? { throttle: 0, brake: 0.5, steer: 0, handbrake: false } : Input.drive();
    v.physics(dt, inp);
    this.pos.copy(v.pos); this.heading = v.heading;
    G.profile.stats.distCar += Math.abs(v.fs) * dt;
    const s = Math.abs(v.fs) / v.M.top, g = Math.min(4, Math.floor(s * 5)), rpm = clamp((s * 5 - g) * 0.75 + 0.25, 0.2, 1);
    SFX.setEngine(!v.dead, rpm, inp.throttle);
    if (!locked && Input.consume('horn')) { SFX.horn(); NPCs.scare(v.pos, 14); }
    if (!locked && Input.consume('radio')) { this.radio = !this.radio; UI.note(this.radio ? '📻 Rádio ligado' : '📻 Rádio desligado', 'info'); }
    Input.consume('fire'); Input.consume('jump');
    // farol do carro do jogador
    const night = Env.night > 0.3 || G.cloud > 0.7;
    Env.head.intensity = night ? 90 : 0;
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    Env.head.position.set(v.pos.x + fx * v.M.L * 0.5, v.pos.y + 0.9, v.pos.z + fz * v.M.L * 0.5);
    Env.head.target.position.set(v.pos.x + fx * 25, 0, v.pos.z + fz * 25);
    if (v.wrecked) { this.exitVehicle(true); }
  },
  /* entrar/sair e ação contextual */
  interact() {
    if (Dialog.active) return;
    if (this.vehicle) {
      const z = Interact.current; if (z && z.inCar) { z.act(); return; }
      if (Math.abs(this.vehicle.fs) < 14) this.exitVehicle(); return;
    }
    const z = Interact.current; if (z) { z.act(); return; }
  }
};

const Cam = {
  yaw: 0, pitch: 0.25, zoom: 1, lastInput: 0, cine: null, cinePos: new THREE.Vector3(), cineLook: new THREE.Vector3(), menuT: 0,
  tmp: new THREE.Vector3(), look: new THREE.Vector3(),
  rotate(dx, dy) {
    const s = 0.0025 * settings.sens;
    this.yaw -= dx * s; this.pitch = clamp(this.pitch + dy * s * (settings.invertY ? -1 : 1), -0.35, 1.25); this.lastInput = performance.now();
  },
  update(dt) {
    if (this.cine) {
      const c = this.cine; c.t += dt;
      const k = c.dur > 0 ? clamp(c.t / c.dur, 0, 1) : 1, e = k * k * (3 - 2 * k);
      camera.position.lerpVectors(c.p0, c.p1, e); this.cineLook.lerpVectors(c.l0, c.l1, e); camera.lookAt(this.cineLook);
      this.applyShake(dt); return;
    }
    const v = Player.vehicle;
    let tx, ty, tz, dist;
    const aiming = !v && Player.weapon !== 'punho' && (Input.aiming() || Player.aimT > 0);
    if (v) {
      tx = v.pos.x; ty = v.pos.y + 1.5 + v.M.H * 0.4; tz = v.pos.z;
      dist = (5.8 + v.M.L * 0.6 + Math.min(Math.abs(v.fs), 40) * 0.05) * this.zoom;
      if (performance.now() - this.lastInput > 1300 && Math.abs(v.fs) > 2) {
        const desired = v.fs > 0 ? v.heading : v.heading;
        this.yaw += wrapAngle(desired - this.yaw) * Math.min(1, dt * 2.6);
        this.pitch = lerp(this.pitch, 0.22, Math.min(1, dt * 1.5));
      }
    } else {
      tx = Player.pos.x; ty = Player.pos.y + 1.62; tz = Player.pos.z;
      dist = (aiming ? 2.9 : 4.6) * this.zoom;
    }
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    let px = tx - Math.sin(this.yaw) * cp * dist, py = ty + sp * dist, pz = tz - Math.cos(this.yaw) * cp * dist;
    if (aiming) { const rx = -Math.cos(this.yaw), rz = Math.sin(this.yaw); px += rx * 0.75; pz += rz * 0.75; tx += rx * 0.75; tz += rz * 0.75; }
    // colisão da câmera com prédios
    const steps = 16; let f = 1;
    for (let i = 1; i <= steps; i++) { const t = i / steps; const x = tx + (px - tx) * t, y = ty + (py - ty) * t, z = tz + (pz - tz) * t; if (Colliders.inside(x, y, z, 0.3)) { f = Math.max(0.12, (i - 1) / steps - 0.03); break; } }
    px = tx + (px - tx) * f; py = ty + (py - ty) * f; pz = tz + (pz - tz) * f;
    py = Math.max(py, groundY(px, pz) + 0.35);
    if (v) { camera.position.lerp(this.tmp.set(px, py, pz), Math.min(1, dt * 12)); } else camera.position.set(px, py, pz);
    this.look.set(tx, ty, tz);
    if (aiming) { this.look.x += Math.sin(this.yaw) * 10; this.look.z += Math.cos(this.yaw) * 10; this.look.y -= sp * 10 - 0.25; }
    camera.lookAt(this.look);
    this.applyShake(dt);
    this.cinePos.copy(camera.position); this.cineLook.copy(this.look);
  },
  applyShake(dt) {
    if (G.shake > 0) { camera.position.x += rand(-1, 1) * G.shake * 0.35; camera.position.y += rand(-1, 1) * G.shake * 0.25; camera.position.z += rand(-1, 1) * G.shake * 0.35; G.shake = Math.max(0, G.shake - dt * 1.8); }
  },
  setCine(p0, l0, p1, l1, dur = 0) { const V = (a) => a instanceof THREE.Vector3 ? a.clone() : new THREE.Vector3(...a); this.cine = { p0: V(p0), l0: V(l0), p1: V(p1 || p0), l1: V(l1 || l0), dur, t: 0 }; },
  clearCine() { this.cine = null; }
};

const Combat = {
  byPlayer: false, ray: new THREE.Ray(), tv: new THREE.Vector3(),
  playerFire() {
    const P = Player, w = WEAPONS[P.weapon];
    P.fireCD = w.rate; P.aimT = 1.6;
    if (P.weapon === 'punho') { this.punch(); return; }
    const wp = G.profile.weapons[P.weapon];
    if (!wp || wp.ammo <= 0) { SFX.click(); UI.note('Sem munição! Compre no Arsenal Celeste.', 'bad'); P.fireCD = 0.4; return; }
    wp.ammo--; G.profile.stats.shots++;
    P.heading = Cam.yaw; P.human.group.rotation.y = P.heading;
    const origin = camera.position.clone(), dir = new THREE.Vector3(); camera.getWorldDirection(dir);
    dir.x += rand(-1, 1) * w.spread; dir.y += rand(-1, 1) * w.spread; dir.z += rand(-1, 1) * w.spread; dir.normalize();
    // começa o raio à frente do jogador para não acertar o que está atrás
    const ahead = origin.distanceTo(P.pos) * 0.9; origin.addScaledVector(dir, ahead);
    const muzzle = new THREE.Vector3(P.pos.x + Math.sin(P.heading) * 0.7 - Math.cos(P.heading) * 0.28, P.pos.y + 1.5, P.pos.z + Math.cos(P.heading) * 0.7 + Math.sin(P.heading) * 0.28);
    this.byPlayer = true;
    const hit = this.shoot(origin, dir, w.range, w.dmg, 'player', muzzle);
    this.byPlayer = false;
    SFX.shot(P.pos, P.weapon); FX.muzzle(muzzle);
    NPCs.scare(P.pos, 45);
    Crime.commit('Disparo de arma de fogo', 1, P.pos, { chance: 0.5, quiet: true });
    if (hit && hit.kind === 'npc') { $('crosshair').classList.add('hit'); setTimeout(() => $('crosshair').classList.remove('hit'), 120); }
  },
  punch() {
    const P = Player; P.punchT = 1; SFX.click();
    const fx = Math.sin(P.heading), fz = Math.cos(P.heading);
    let best = null, bd = 2.1;
    for (const n of NPCs.list) {
      if (n.down || n.type === 'story') continue;
      const dx = n.pos.x - P.pos.x, dz = n.pos.z - P.pos.z, d = Math.hypot(dx, dz);
      if (d < bd && (dx * fx + dz * fz) / (d || 1) > 0.3) { best = n; bd = d; }
    }
    if (best) {
      SFX.punch(); best.hit(WEAPONS.punho.dmg, P.pos, 'punch');
      Crime.commit(best.type === 'cop' ? 'Agressão a policial' : 'Agressão', best.type === 'cop' ? 2 : 1, P.pos, { chance: 0.6 });
    }
    for (const e of Explosives.list) if (e.alive && dist2D(e.x, e.z, P.pos.x + fx, P.pos.z + fz) < 1.2) Explosives.hit(e, 8);
  },
  /* disparo genérico: retorna o que foi atingido */
  shoot(origin, dir, range, dmg, shooter, muzzle) {
    const wallD = Colliders.ray(origin, dir, range);
    let best = null, bd = wallD;
    this.ray.set(origin, dir);
    if (shooter !== 'npc-player-only') for (const n of NPCs.list) {
      if (n.down || n === shooter || n.type === 'story') continue;
      if (n.pos.distanceToSquared(origin) > (range + 2) ** 2) continue;
      for (const [hy, r, mult] of [[1.85, 0.2, 2], [1.3, 0.38, 1], [0.6, 0.3, 0.7]]) {
        this.tv.set(n.pos.x, n.pos.y + hy, n.pos.z);
        const d = this.raySphere(origin, dir, this.tv, r);
        if (d !== null && d < bd) { bd = d; best = { kind: 'npc', n, mult }; }
      }
    }
    for (const v of Vehicles.list) {
      if (v === Player.vehicle && shooter === 'player') continue;
      if (v.pos.distanceToSquared(origin) > (range + 6) ** 2) continue;
      const d = this.rayCar(origin, dir, v); if (d !== null && d < bd) { bd = d; best = { kind: 'car', v }; }
    }
    for (const e of Explosives.list) { if (!e.alive) continue; this.tv.set(e.x, 0.7, e.z); const d = this.raySphere(origin, dir, this.tv, 0.6); if (d !== null && d < bd) { bd = d; best = { kind: 'exp', e }; } }
    // assistência de mira (principalmente para celular)
    if (shooter === 'player' && settings.aimAssist && (!best || best.kind !== 'npc')) {
      let ang = IS_TOUCH ? 0.12 : 0.05, cand = null;
      for (const n of NPCs.list) {
        if (n.down || !(n.type === 'enemy' || n.type === 'cop' || n.hostile)) continue;
        const tx = n.pos.x - origin.x, ty = n.pos.y + 1.3 - origin.y, tz = n.pos.z - origin.z, d = Math.hypot(tx, ty, tz);
        if (d > range || d > wallD + 1) continue;
        const a = Math.acos(clamp((tx * dir.x + ty * dir.y + tz * dir.z) / d, -1, 1));
        if (a < ang) { ang = a; cand = { n, d }; }
      }
      if (cand) { bd = cand.d; best = { kind: 'npc', n: cand.n, mult: 1 }; }
    }
    const end = origin.clone().addScaledVector(dir, bd);
    if (muzzle) FX.tracer(muzzle, end);
    if (!best) { if (bd < range) FX.sparks(end, 3); return null; }
    if (best.kind === 'npc') { best.n.hit(dmg * best.mult, origin, 'shot'); if (shooter === 'player') { Crime.commit(best.n.type === 'cop' ? 'Agressão a policial' : 'Agressão armada', best.n.type === 'cop' ? 3 : 2, best.n.pos, { chance: 0.8 }); } }
    else if (best.kind === 'car') { best.v.damage(dmg * 1.3, shooter); FX.sparks(end, 4); if (shooter === 'player' && best.v.M.police) Crime.commit('Dano a viatura', 2, best.v.pos); }
    else if (best.kind === 'exp') { Explosives.hit(best.e, dmg); }
    return best;
  },
  raySphere(o, d, c, r) {
    const ox = o.x - c.x, oy = o.y - c.y, oz = o.z - c.z, b = ox * d.x + oy * d.y + oz * d.z, cc = ox * ox + oy * oy + oz * oz - r * r, h = b * b - cc;
    if (h < 0) return null; const t = -b - Math.sqrt(h); return t > 0 ? t : null;
  },
  rayCar(o, d, v) {
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    const rx = o.x - v.pos.x, rz = o.z - v.pos.z;
    const lo = [rx * -fz + rz * fx, o.y - v.pos.y, rx * fx + rz * fz], ld = [d.x * -fz + d.z * fx, d.y, d.x * fx + d.z * fz];
    const mn = [-v.M.W / 2, 0.3, -v.M.L / 2], mx = [v.M.W / 2, v.M.H, v.M.L / 2];
    let t0 = 0, t1 = 1e9;
    for (let a = 0; a < 3; a++) {
      if (Math.abs(ld[a]) < 1e-8) { if (lo[a] < mn[a] || lo[a] > mx[a]) return null; continue; }
      let ta = (mn[a] - lo[a]) / ld[a], tb = (mx[a] - lo[a]) / ld[a]; if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t0 > t1) return null;
    }
    return t0;
  },
  /* explosão: dano em área */
  blast(p, radius, dmg, src) {
    for (const v of Vehicles.list) { if (v === src) continue; const d = v.pos.distanceTo(p); if (d < radius) { v.damage(dmg * (1 - d / radius) + 50, 'blast'); v.vel.x += (v.pos.x - p.x) / (d || 1) * 6; v.vel.z += (v.pos.z - p.z) / (d || 1) * 6; } }
    for (const n of NPCs.list) { const d = n.pos.distanceTo(p); if (d < radius * 1.2 && n.type !== 'story') n.hit(200 * (1 - d / (radius * 1.2)) + 40, p, 'blast'); }
    for (const e of Explosives.list) if (e.alive && dist2D(e.x, e.z, p.x, p.z) < radius * 0.8) setTimeout(() => Explosives.hit(e, 999), 150 + Math.random() * 250);
    const pr = Player.ref(), d = Math.hypot(pr.x - p.x, pr.z - p.z);
    if (d < radius && !Player.vehicle) { Player.hurt(80 * (1 - d / radius) + 5, 'explosão'); Player.vx = (pr.x - p.x) / (d || 1) * 8; Player.vz = (pr.z - p.z) / (d || 1) * 8; Player.vy = 5; }
    NPCs.scare(p, 60);
  }
};

/* === SEÇÃO 10: NPCs — PEDESTRES, TRÂNSITO, POLÍCIA, INIMIGOS ======== */
const CHAR_DEFS = {
  marina: { name: 'Marina Vargas', look: { skin: '#e0ac85', hair: '#2a1a10', hairStyle: 'long', shirt: '#2a9d8f', pants: '#264653', shoes: '#222' } },
  dente: { name: 'Zeca "Dente"', look: { skin: '#9c6644', hair: '#111', hairStyle: 'short', shirt: '#f4a261', pants: '#3d405b', hat: 'cap', hatColor: '#e63946', shoes: '#eeeeee' } },
  bento: { name: 'Tio Bento', look: { skin: '#f1c9a5', hair: '#bbbbbb', hairStyle: 'bald', shirt: '#f2f2f2', jacket: '#6d4c41', pants: '#212121', shoes: '#3a2a1a', beard: true } },
  helena: { name: 'Detetive Helena Rocha', look: { skin: '#c68863', hair: '#111', hairStyle: 'long', shirt: '#dddddd', jacket: '#1f2937', pants: '#111827', shoes: '#111', badge: true } },
  vicente: { name: 'Vicente Calado', look: { skin: '#e0ac85', hair: '#1a1209', hairStyle: 'short', shirt: '#111111', jacket: '#0f3057', pants: '#111', shoes: '#111', glasses: true } },
  valente: { name: 'Augusto Valente', look: { skin: '#f1c9a5', hair: '#9a9a9a', hairStyle: 'short', shirt: '#f8f8f8', jacket: '#e8e2d0', pants: '#e8e2d0', shoes: '#5a3a1a' } },
  fontes: { name: 'Delegado Fontes', look: { skin: '#e0ac85', hair: '#3a2a1a', hairStyle: 'short', shirt: '#cfd8dc', jacket: '#4e4a3a', pants: '#3a382a', shoes: '#222', beard: true, badge: true } },
  zica: { name: 'Dona Zica', look: { skin: '#7a4a2e', hair: '#dddddd', hairStyle: 'long', shirt: '#9b5de5', pants: '#5a189a', shoes: '#333' } },
  nina: { name: 'Nina Turbo', look: { skin: '#f1c9a5', hair: '#d63384', hairStyle: 'short', shirt: '#111', jacket: '#7b2cbf', pants: '#222', shoes: '#eee', glasses: true } },
  arlindo: { name: 'Seu Arlindo', look: { skin: '#9c6644', hair: '#cccccc', hairStyle: 'short', shirt: '#e9c46a', pants: '#5a4a3a', shoes: '#3a2a1a', hat: 'hat', hatColor: '#c2a878' } },
  devedor: { name: 'Gaspar', look: { skin: '#e0ac85', hair: '#5a3a1a', hairStyle: 'short', shirt: '#577590', pants: '#1d3557', shoes: '#111' } },
  fujao: { name: 'Robson Ligeiro', look: { skin: '#c68863', hair: '#111', hairStyle: 'short', shirt: '#ff006e', pants: '#222', shoes: '#eee', hat: 'cap', hatColor: '#111' } },
  jorge: { name: 'Seu Jorge', look: { skin: '#7a4a2e', hair: '#333', hairStyle: 'bald', shirt: '#2a9d8f', pants: '#264653', shoes: '#111', beard: true } },
  enfermeira: { name: 'Enfermeira Clara', look: { skin: '#f1c9a5', hair: '#6b4423', hairStyle: 'long', shirt: '#ffffff', pants: '#ffffff', shoes: '#eee' } },
  contrabandista: { name: 'Marujo', look: { skin: '#c68863', hair: '#222', hairStyle: 'short', shirt: '#264653', jacket: '#1b1b1b', pants: '#333', shoes: '#111', hat: 'hat', hatColor: '#1b1b1b', beard: true } },
  capanga: { name: 'Capanga', look: { skin: '#c68863', hair: '#111', hairStyle: 'bald', shirt: '#111', jacket: '#222', pants: '#111', shoes: '#111', glasses: true } }
};
const LOOK_GANG = { mare: () => ({ skin: pick(SKINS), hair: '#111', hairStyle: 'short', shirt: '#0f3057', jacket: '#111', pants: '#1b1b1b', shoes: '#111', hat: 'bandana', hatColor: '#00a8e8' }), corvos: () => ({ skin: pick(SKINS), hair: '#111', hairStyle: pick(['short', 'bald']), shirt: '#111', jacket: '#3a0a0a', pants: '#111', shoes: '#111', hat: 'bandana', hatColor: '#c1121f', mask: Math.random() < 0.4 ? '#111' : null }), valente: () => ({ skin: pick(SKINS), hair: '#111', hairStyle: 'short', shirt: '#ffffff', jacket: '#151515', pants: '#151515', shoes: '#111', glasses: true }), police: () => ({ skin: pick(SKINS), hair: pick(HAIRS), hairStyle: 'short', shirt: '#1d3557', pants: '#14213d', shoes: '#111', hat: 'police', vest: '#2b2b2b', badge: true }), thug: () => ({ skin: pick(SKINS), hair: '#111', hairStyle: 'short', shirt: pick(['#333', '#5a189a', '#6a040f']), pants: '#111', shoes: '#111', hat: 'cap', hatColor: '#111' }) };

class NPC {
  constructor(type, look, x, z, h = 0) {
    this.type = type; this.human = new Human(look); this.look = look; scene.add(this.human.group);
    this.pos = this.human.group.position; this.pos.set(x, groundY(x, z), z); this.heading = h;
    this.hp = type === 'ped' ? 60 : 100; this.down = false; this.downT = 0; this.state = 'idle'; this.t = 0;
    this.vx = 0; this.vz = 0; this.vy = 0; this.speed = 0; this.fireT = rand(0.5, 1.5); this.alive = true;
    this.name = ''; this.group = null; this.hostile = false; this.acc = 0.3; this.dmg = 7; this.aggro = 30; this.persist = false;
    this.anim = {}; this.koCounted = false; this.ko = false;
    NPCs.list.push(this);
  }
  hit(dmg, from, kind) {
    if (this.type === 'story' || this.ko) return;
    this.hp -= dmg;
    if (kind === 'shot') FX.sparks(new THREE.Vector3(this.pos.x, this.pos.y + 1.3, this.pos.z), 2);
    if (this.hp <= 0) { this.knock(from, kind === 'blast' ? 7 : kind === 'car' ? 5 : 2, true); }
    else if (kind === 'punch' && this.type === 'ped' && Math.random() < 0.5) this.knock(from, 2, false);
    if (this.type === 'ped' && !this.down) this.flee(from, 12);
    if (this.type === 'cop' || this.type === 'enemy') { this.alerted = true; if (!this.down && kind === 'punch') this.knock(from, 1.5, false); }
  }
  knock(from, force, ko) {
    const dx = this.pos.x - from.x, dz = this.pos.z - from.z, l = Math.hypot(dx, dz) || 1;
    this.vx = dx / l * force; this.vz = dz / l * force; this.vy = force > 3 ? 3 : 0;
    this.down = true; this.downT = ko ? rand(25, 40) : rand(2.5, 4); this.state = 'down';
    if (ko && !this.ko) {
      this.ko = true;
      if (Combat.byPlayer || from === Player.pos || from === Player.ref()) { G.profile.stats.kos++; if (this.type === 'cop') G.profile.stats.copsKo++; }
      if (this.type === 'cop') Crime.commit('Policial nocauteado', 3, this.pos, { chance: 1 });
      if (this.type === 'enemy' && this.group && Missions.active) Missions.active.onKO(this);
      if (this.type === 'ped' && Math.random() < 0.6) Pickups.add('money', this.pos.x, this.pos.z, { amount: randi(5, 40), life: 30 });
      if (this.type === 'enemy' && Math.random() < 0.35) Pickups.add('ammo', this.pos.x + 0.5, this.pos.z, { life: 40 });
    }
  }
  flee(from, t) { if (this.down || this.type !== 'ped') return; this.state = 'flee'; this.t = t || 8; this.threat = { x: from.x, z: from.z }; }
  moveTo(tx, tz, spd, dt) {
    const dx = tx - this.pos.x, dz = tz - this.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.05) { this.speed = 0; return d; }
    const s = Math.min(spd, d / dt);
    this.pos.x += dx / d * s * dt; this.pos.z += dz / d * s * dt; this.speed = s;
    this.heading += wrapAngle(Math.atan2(dx, dz) - this.heading) * Math.min(1, dt * 10);
    return d;
  }
  faceTo(x, z, dt) { this.heading += wrapAngle(Math.atan2(x - this.pos.x, z - this.pos.z) - this.heading) * Math.min(1, dt * 6); }
  update(dt) {
    this.t -= dt;
    if (this.down) {
      this.pos.x += this.vx * dt; this.pos.z += this.vz * dt; this.vx *= Math.exp(-dt * 4); this.vz *= Math.exp(-dt * 4);
      this.vy -= 20 * dt; this.pos.y = Math.max(groundY(this.pos.x, this.pos.z), this.pos.y + this.vy * dt);
      Colliders.resolve(this.pos, 0.3, this.pos.y);
      this.downT -= dt;
      if (this.downT <= 0) { if (this.ko) { this.alive = false; } else { this.down = false; this.state = this.type === 'ped' ? 'flee' : 'combat'; this.t = 8; if (!this.threat) this.threat = { x: Player.pos.x, z: Player.pos.z }; } }
      this.human.pose(dt, 0, { down: true }); this.human.group.rotation.y = this.heading; return;
    }
    const ai = this.type === 'ped' ? this.aiPed : this.type === 'cop' ? this.aiCop : this.type === 'enemy' ? this.aiEnemy : this.aiStory;
    ai.call(this, dt);
    this.pos.y = groundY(this.pos.x, this.pos.z);
    if (this.type !== 'story') Colliders.resolve(this.pos, 0.3, this.pos.y);
    this.hitByCars(dt);
    this.human.group.rotation.y = this.heading;
    this.human.pose(dt, this.speed, this.anim);
  }
  hitByCars() {
    for (const v of Vehicles.list) {
      const dx = this.pos.x - v.pos.x, dz = this.pos.z - v.pos.z; if (dx * dx + dz * dz > 30) continue;
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading), lf = dx * fx + dz * fz, ls = dx * -fz + dz * fx;
      if (Math.abs(lf) < v.M.L / 2 + 0.3 && Math.abs(ls) < v.M.W / 2 + 0.3) {
        const spd = Math.hypot(v.vel.x, v.vel.z);
        if (spd > 4 && this.type !== 'story') {
          const wasDown = this.down;
          this.hp -= spd * 5; this.down = false;
          this.knock({ x: this.pos.x - v.vel.x, z: this.pos.z - v.vel.z }, spd * 0.7, this.hp <= 0);
          if (!wasDown && v.driver === 'player') { G.profile.stats.pedsHit++; Crime.commit(this.type === 'cop' ? 'Atropelamento de policial' : 'Atropelamento', this.type === 'cop' ? 3 : 1, this.pos, { chance: 0.7 }); SFX.crash(0.3); }
        } else {
          const pf = v.M.L / 2 + 0.3 - Math.abs(lf), ps = v.M.W / 2 + 0.3 - Math.abs(ls);
          if (pf < ps) { const s = Math.sign(lf) * pf; this.pos.x += fx * s; this.pos.z += fz * s; } else { const s = Math.sign(ls) * ps; this.pos.x += -fz * s; this.pos.z += fx * s; }
        }
      }
    }
  }
  /* ----- pedestre ----- */
  aiPed(dt) {
    this.anim = {};
    if (this.state === 'flee') {
      const dx = this.pos.x - this.threat.x, dz = this.pos.z - this.threat.z, d = Math.hypot(dx, dz) || 1;
      this.moveTo(this.pos.x + dx / d * 5, this.pos.z + dz / d * 5, 6.4, dt);
      if (this.t <= 0) this.resetWalk();
      return;
    }
    if (this.state === 'idle') { this.speed = 0; this.anim.talk = this.phone; if (this.t <= 0) this.state = 'walk'; return; }
    if (!this.blk) this.resetWalk();
    const tgt = this.walkTarget, d = this.moveTo(tgt.x, tgt.z, this.walkSpeed, dt);
    if (d < 0.4) {
      if (this.crossing) { this.crossing = false; this.blk = this.crossTo.blk; this.ci = this.crossTo.ci; }
      const r = blockRect(this.blk.bx, this.blk.bz);
      // talvez atravessar a rua
      if (Math.random() < 0.2) {
        const opts = [], ci = this.ci, { bx, bz } = this.blk;
        if ((ci === 0 || ci === 1) && bz > 0) opts.push({ blk: { bx, bz: bz - 1 }, ci: ci === 0 ? 3 : 2 });
        if ((ci === 2 || ci === 3) && bz < N - 1) opts.push({ blk: { bx, bz: bz + 1 }, ci: ci === 3 ? 0 : 1 });
        if ((ci === 0 || ci === 3) && bx > 0) opts.push({ blk: { bx: bx - 1, bz }, ci: ci === 0 ? 1 : 2 });
        if ((ci === 1 || ci === 2) && bx < N - 1) opts.push({ blk: { bx: bx + 1, bz }, ci: ci === 1 ? 0 : 3 });
        if (opts.length) { const o = pick(opts); this.crossing = true; this.crossTo = o; this.walkTarget = this.corner(o.blk, o.ci); return; }
      }
      if (Math.random() < 0.12) { this.state = 'idle'; this.t = rand(2, 6); this.phone = Math.random() < 0.5; }
      this.ci = (this.ci + this.dir + 4) % 4; this.walkTarget = this.corner(this.blk, this.ci);
    }
  }
  corner(blk, ci) { const r = blockRect(blk.bx, blk.bz), i = 2; return [{ x: r.x0 + i, z: r.z0 + i }, { x: r.x1 - i, z: r.z0 + i }, { x: r.x1 - i, z: r.z1 - i }, { x: r.x0 + i, z: r.z1 - i }][ci]; }
  resetWalk() {
    this.state = 'walk';
    let b = blockAt(this.pos.x, this.pos.z);
    if (!b) b = { bx: clamp(Math.floor((this.pos.x + HALF) / CELL), 0, N - 1), bz: clamp(Math.floor((this.pos.z + HALF) / CELL), 0, N - 1) };
    this.blk = b; this.dir = Math.random() < 0.5 ? 1 : -1; this.walkSpeed = rand(1.2, 1.8); this.crossing = false;
    let best = 0, bd = 1e9; for (let i = 0; i < 4; i++) { const c = this.corner(b, i), d = dist2D(c.x, c.z, this.pos.x, this.pos.z); if (d < bd) { bd = d; best = i; } }
    this.ci = best; this.walkTarget = this.corner(b, best);
  }
  /* ----- policial a pé ----- */
  aiCop(dt) {
    this.anim = { gun: Wanted.level >= 2, aim: false };
    if (Wanted.level === 0) { this.state = 'leave'; }
    if (this.state === 'leave') { this.speed = 0; this.t = Math.min(this.t, 0); if (this.pos.distanceTo(camera.position) > 50 || this.t < -25) this.alive = false; return; }
    const tgt = Player.ref(), d = dist2D(tgt.x, tgt.z, this.pos.x, this.pos.z);
    const los = d < 40 && !Colliders.blocked(this.pos.x, this.pos.z, tgt.x, tgt.z);
    if (Wanted.level >= 2 && los && d < 24) {
      this.faceTo(tgt.x, tgt.z, dt); this.anim.aim = true;
      if (d > 9) this.moveTo(tgt.x, tgt.z, 3, dt); else this.speed = 0;
      this.fireT -= dt;
      if (this.fireT <= 0) { this.fireT = rand(0.8, 1.4); this.npcFire(tgt, 0.28 + Wanted.level * 0.04, 6 + Wanted.level); }
    } else {
      this.moveTo(tgt.x, tgt.z, d > 2 ? 6.2 : 0, dt);
      if (Wanted.level === 1 && !Player.vehicle && d < 1.8 && !G.cine) { Wanted.arrestT += dt; this.anim.hands = false; this.anim.aim = true; if (Wanted.arrestT > 1.3) Fate.busted(); }
    }
  }
  npcFire(tgt, acc, dmg) {
    const from = new THREE.Vector3(this.pos.x + Math.sin(this.heading) * 0.6, this.pos.y + 1.45, this.pos.z + Math.cos(this.heading) * 0.6);
    const pr = Player.ref(), to = new THREE.Vector3(pr.x + rand(-1, 1) * (1 - acc) * 2, pr.y + 1.2 + rand(-0.5, 0.5), pr.z + rand(-1, 1) * (1 - acc) * 2);
    SFX.shot(from, 'pistol'); FX.muzzle(from); FX.tracer(from, to);
    if (Math.random() < acc * (Player.vehicle ? 1.3 : 1) * (Player.speed > 6 ? 0.6 : 1)) {
      if (Player.vehicle) Player.vehicle.damage(dmg * 4, 'npc'); else Player.hurt(dmg, 'tiro');
    }
    NPCs.scare(this.pos, 30);
  }
  /* ----- inimigo (gangues / capangas) ----- */
  aiEnemy(dt) {
    this.anim = { gun: true, aim: false };
    const tgt = Player.ref(), d = dist2D(tgt.x, tgt.z, this.pos.x, this.pos.z);
    if (!this.alerted && d < this.aggro) this.alerted = true;
    if (!this.alerted) { this.speed = 0; if (this.home) this.faceTo(this.home.lx, this.home.lz, dt); return; }
    if (G.cine) { this.speed = 0; return; }
    const los = d < 45 && !Colliders.blocked(this.pos.x, this.pos.z, tgt.x, tgt.z);
    this.strafeT = (this.strafeT || 0) - dt; if (this.strafeT <= 0) { this.strafeT = rand(1.5, 3); this.strafe = rand(-1, 1); }
    if (!los || d > 20) this.moveTo(tgt.x, tgt.z, 5.5, dt);
    else if (d < 7) { const dx = this.pos.x - tgt.x, dz = this.pos.z - tgt.z; this.moveTo(this.pos.x + dx, this.pos.z + dz, 3, dt); }
    else { const dx = tgt.x - this.pos.x, dz = tgt.z - this.pos.z; this.moveTo(this.pos.x - dz / d * this.strafe * 3, this.pos.z + dx / d * this.strafe * 3, 2, dt); }
    if (los && d < 30) {
      this.faceTo(tgt.x, tgt.z, dt); this.anim.aim = true;
      this.fireT -= dt;
      if (this.fireT <= 0) { this.fireT = rand(0.9, 1.7); this.npcFire(tgt, this.acc, this.dmg); }
    }
  }
  /* ----- personagem da história ----- */
  aiStory(dt) {
    this.anim = Object.assign({}, this.storyAnim || {});
    if (this.follow) {
      const tgt = Player.ref(), d = dist2D(tgt.x, tgt.z, this.pos.x, this.pos.z);
      if (d > 2.5) { this.moveTo(tgt.x, tgt.z, d > 8 ? 6 : 3.5, dt); Colliders.resolve(this.pos, 0.3, this.pos.y); } else this.speed = 0;
      return;
    }
    this.speed = 0;
    const pr = Player.ref();
    if (dist2D(pr.x, pr.z, this.pos.x, this.pos.z) < 9) this.faceTo(pr.x, pr.z, dt);
    else if (this.faceH !== undefined) this.heading += wrapAngle(this.faceH - this.heading) * Math.min(1, dt * 3);
  }
  dispose() { this.human.dispose(); }
}

const NPCs = {
  list: [], spawnT: 0,
  spawnPed(x, z, look) { const n = new NPC('ped', look || randomLook(), x, z, rand(0, 6)); n.resetWalk(); return n; },
  spawnStory(key, x, z, h = 0) { const d = CHAR_DEFS[key]; const n = new NPC('story', d.look, x, z, h); n.name = d.name; n.key = key; n.faceH = h; n.persist = true; return n; },
  spawnEnemy(x, z, look, opts = {}) {
    const n = new NPC('enemy', look, x, z, rand(0, 6)); n.hp = opts.hp || 100; n.acc = opts.acc || 0.28; n.dmg = opts.dmg || 7;
    n.aggro = opts.aggro || 32; n.alerted = !!opts.alerted; n.group = opts.group || null; n.persist = true; n.hostile = true;
    n.home = { lx: opts.lookX ?? x + 1, lz: opts.lookZ ?? z };
    return n;
  },
  scare(p, r) { for (const n of this.list) if (n.type === 'ped' && !n.down && n.state !== 'flee' && dist2D(n.pos.x, n.pos.z, p.x, p.z) < r) n.flee(p, rand(6, 10)); },
  update(dt) {
    const target = G.state === 'playing' ? Math.round((IS_TOUCH ? 18 : 30) * clamp(settings.traffic, 0.3, 1.5)) : 18;
    let peds = 0;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const n = this.list[i];
      const d = dist2D(n.pos.x, n.pos.z, Focus.x, Focus.z);
      if ((!n.persist && d > 150) || !n.alive) { n.dispose(); this.list.splice(i, 1); continue; }
      if (n.type === 'ped') peds++;
      if (d < 110 || n.persist) n.update(dt);
      n.human.group.visible = d < 140;
    }
    this.spawnT -= dt;
    if (peds < target && this.spawnT <= 0) {
      this.spawnT = 0.15;
      for (let k = 0; k < 6; k++) {
        const a = Math.random() * Math.PI * 2, r = rand(40, 120), x = Focus.x + Math.cos(a) * r, z = Focus.z + Math.sin(a) * r;
        const b = blockAt(x, z); if (!b) continue;
        const tp = SPECIAL[b.bx + ',' + b.bz]; if (tp === 'prison') continue;
        const rr = blockRect(b.bx, b.bz), side = randi(0, 3);
        const px = side === 0 ? rand(rr.x0 + 2, rr.x1 - 2) : side === 1 ? rr.x1 - 2 : side === 2 ? rand(rr.x0 + 2, rr.x1 - 2) : rr.x0 + 2;
        const pz = side === 0 ? rr.z0 + 2 : side === 1 ? rand(rr.z0 + 2, rr.z1 - 2) : side === 2 ? rr.z1 - 2 : rand(rr.z0 + 2, rr.z1 - 2);
        if (camera && G.state === 'playing') { const v = new THREE.Vector3(px, 1, pz).project(camera); if (Math.abs(v.x) < 1 && Math.abs(v.y) < 1 && v.z < 1 && dist2D(px, pz, Focus.x, Focus.z) < 70) continue; }
        this.spawnPed(px, pz); break;
      }
    }
  },
  clearNonPersistent() { for (const n of this.list) if (!n.persist) n.alive = false; }
};

/* ---------- Trânsito ---------- */
const Traffic = {
  spawnT: 0, cars: [],
  spawnOne(minR, maxR) {
    for (let k = 0; k < 12; k++) {
      const n = { i: randi(0, N), j: randi(0, N) }, nbs = Road.neighbors(n), b = pick(nbs);
      const pa = Road.pos(n), pb = Road.pos(b), mx = (pa.x + pb.x) / 2, mz = (pa.z + pb.z) / 2, d = dist2D(mx, mz, Focus.x, Focus.z);
      if (d < minR || d > maxR) continue;
      const rf = new RoadFollower(n, b); rf.s = rand(0, rf.segs[0].len * 0.8);
      const s = rf.sample(), cx = s.x, cz = s.z;
      if (Vehicles.list.some(v => dist2D(v.pos.x, v.pos.z, cx, cz) < 9)) continue;
      const v = new Vehicle(pick(CIV_MODELS), null, cx, cz, Math.atan2(s.dx, s.dz));
      v.kind = 'traffic'; v.driver = 'npc'; v.driverLook = randomLook(); v.ai = { rf, speed: rand(6, 10), cruise: rand(10, 14), block: 0 };
      this.cars.push(v); return v;
    }
    return null;
  },
  update(dt) {
    const target = Math.round((G.state === 'menu' ? 22 : (IS_TOUCH ? 14 : 24)) * clamp(settings.traffic, 0.2, 1.6));
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const v = this.cars[i];
      if (v.kind !== 'traffic' || !Vehicles.list.includes(v)) { this.cars.splice(i, 1); continue; }
      if (dist2D(v.pos.x, v.pos.z, Focus.x, Focus.z) > 240) { Vehicles.remove(v); this.cars.splice(i, 1); continue; }
      this.drive(v, dt);
    }
    this.spawnT -= dt;
    if (this.cars.length < target && this.spawnT <= 0) { this.spawnT = 0.3; this.spawnOne(G.state === 'menu' ? 20 : 110, 220); }
  },
  drive(v, dt) {
    const ai = v.ai, fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    let block = false;
    const look = 5 + ai.speed * 0.8;
    for (const o of Vehicles.list) {
      if (o === v) continue; const dx = o.pos.x - v.pos.x, dz = o.pos.z - v.pos.z; if (dx * dx + dz * dz > 400) continue;
      const ah = dx * fx + dz * fz, sd = Math.abs(dx * -fz + dz * fx);
      if (ah > 0 && ah < look + o.M.L / 2 && sd < 2.4) { block = true; break; }
    }
    if (!block && !Player.vehicle) { const dx = Player.pos.x - v.pos.x, dz = Player.pos.z - v.pos.z, ah = dx * fx + dz * fz, sd = Math.abs(dx * -fz + dz * fx); if (ah > 0 && ah < look && sd < 1.8) block = true; }
    if (!block) for (const n of NPCs.list) { if (n.down) continue; const dx = n.pos.x - v.pos.x, dz = n.pos.z - v.pos.z; if (dx * dx + dz * dz > 225) continue; const ah = dx * fx + dz * fz, sd = Math.abs(dx * -fz + dz * fx); if (ah > 0 && ah < look - 1 && sd < 1.6) { block = true; break; } }
    const s = ai.rf.sample(), ahead = ai.rf.sample(12);
    const turning = s.curve || ahead.curve;
    const tgt = block ? 0 : ai.cruise * (turning ? 0.55 : 1) * (1 - G.rain * 0.2);
    ai.speed = ai.speed < tgt ? Math.min(tgt, ai.speed + 4 * dt) : Math.max(tgt, ai.speed - 11 * dt);
    if (block) { ai.block += dt; if (ai.block > 2.5 && v.pos.distanceTo(Player.ref()) < 15 && (v.hornT -= dt) <= 0) { v.hornT = rand(2, 4); if (v.pos.distanceTo(camera.position) < 40) SFX.horn(); } } else ai.block = 0;
    ai.rf.advance(ai.speed * dt);
    const p = ai.rf.sample();
    v.pos.x = p.x; v.pos.z = p.z; v.pos.y = 0; v.heading = Math.atan2(p.dx, p.dz);
    v.vel.x = p.dx * ai.speed; v.vel.z = p.dz * ai.speed; v.fs = ai.speed; v.steer = p.curve ? 0.3 : 0;
  }
};

/* ---------- Colisões entre veículos ---------- */
function vehicleCollisions() {
  const L = Vehicles.list, pr = Player.ref();
  for (let i = 0; i < L.length; i++) {
    const a = L[i]; if (dist2D(a.pos.x, a.pos.z, pr.x, pr.z) > 160) continue;
    for (let j = i + 1; j < L.length; j++) {
      const b = L[j]; const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, R = (a.M.L + b.M.L) / 2 + 0.5;
      if (dx * dx + dz * dz > R * R) continue;
      const afx = Math.sin(a.heading), afz = Math.cos(a.heading), bfx = Math.sin(b.heading), bfz = Math.cos(b.heading);
      let best = null;
      for (const sa of [-1, 0, 1]) for (const sb of [-1, 0, 1]) {
        const ax = a.pos.x + afx * a.half * sa, az = a.pos.z + afz * a.half * sa, bx = b.pos.x + bfx * b.half * sb, bz = b.pos.z + bfz * b.half * sb;
        const ddx = bx - ax, ddz = bz - az, d = Math.hypot(ddx, ddz), rr = a.radius + b.radius;
        if (d < rr && (!best || rr - d > best.pen)) best = { pen: rr - d, nx: d > 1e-4 ? ddx / d : 1, nz: d > 1e-4 ? ddz / d : 0 };
      }
      if (!best) continue;
      const aKin = a.kind === 'traffic', bKin = b.kind === 'traffic';
      const ma = aKin ? 1e3 : a.mass, mb = bKin ? 1e3 : b.mass, tot = ma + mb;
      const rvx = b.vel.x - a.vel.x, rvz = b.vel.z - a.vel.z, vn = rvx * best.nx + rvz * best.nz;
      if (vn < -2.5) { if (aKin) Traffic.loosen(a); if (bKin) Traffic.loosen(b); }
      const kA = (a.kind === 'traffic') ? 0 : mb / tot, kB = (b.kind === 'traffic') ? 0 : ma / tot, ksum = (kA + kB) || 1;
      a.pos.x -= best.nx * best.pen * (kA / ksum); a.pos.z -= best.nz * best.pen * (kA / ksum);
      b.pos.x += best.nx * best.pen * (kB / ksum); b.pos.z += best.nz * best.pen * (kB / ksum);
      if (vn < 0) {
        const jimp = -(1.3) * vn / (1 / (a.kind === 'traffic' ? 1e3 : a.mass) + 1 / (b.kind === 'traffic' ? 1e3 : b.mass));
        if (a.kind !== 'traffic') { a.vel.x -= jimp / a.mass * best.nx; a.vel.z -= jimp / a.mass * best.nz; }
        if (b.kind !== 'traffic') { b.vel.x += jimp / b.mass * best.nx; b.vel.z += jimp / b.mass * best.nz; }
        const imp = -vn;
        if (imp > 3) {
          const dmg = imp * imp * 1.1;
          let da = dmg, db = dmg;
          if (a.driver === 'player' && b.tag === 'mission') { da *= 0.55; db *= 1.7; }
          if (b.driver === 'player' && a.tag === 'mission') { db *= 0.55; da *= 1.7; }
          a.damage(da, b.driver === 'player' ? 'player' : 'crash'); b.damage(db, a.driver === 'player' ? 'player' : 'crash');
          if (a.driver === 'player' || b.driver === 'player') {
            SFX.crash(imp / 25); G.shake = Math.max(G.shake, imp / 45);
            const other = a.driver === 'player' ? b : a;
            if (other.M.police && other.driver === 'cop') Crime.commit('Dano a viatura', 2, other.pos);
            else if (other.driver === 'npc' && imp > 8) Crime.commit('Colisão perigosa', 1, other.pos, { chance: 0.25, quiet: true });
          }
          if (imp > 6) FX.sparks(new THREE.Vector3((a.pos.x + b.pos.x) / 2, 0.8, (a.pos.z + b.pos.z) / 2), 8);
        }
      }
    }
  }
}
Traffic.loosen = function (v) {
  if (v.kind !== 'traffic') return; v.kind = 'loose'; v.ai = null; v.looseT = rand(1.5, 3);
};
function updateLooseCars(dt) {
  for (const v of Vehicles.list) {
    if (v.kind === 'loose' || (v.kind === 'parked' && !v.wrecked && Math.hypot(v.vel.x, v.vel.z) > 0.05) || (v.kind === 'parked' && v.wrecked)) {
      v.physics(dt, { throttle: 0, brake: 0.3, steer: 0, handbrake: v.kind !== 'loose' });
      if (v.kind === 'loose' && v.driver === 'npc') { v.looseT -= dt; if (v.looseT <= 0) { const n = NPCs.spawnPed(v.pos.x - Math.cos(v.heading) * 2.2, v.pos.z + Math.sin(v.heading) * 2.2, v.driverLook); n.flee(Player.ref(), 10); v.driver = null; v.kind = 'parked'; } }
    }
  }
}

/* ---------- Carros estacionados ---------- */
const Parked = {
  active: new Map(), t: 0,
  update(dt) {
    this.t -= dt; if (this.t > 0) return; this.t = 0.5;
    for (let i = 0; i < PARK_SPOTS.length; i++) {
      const s = PARK_SPOTS[i], d = dist2D(s.x, s.z, Focus.x, Focus.z);
      if (s.occ === undefined) s.occ = s.lot ? srand() < 0.55 : s.police ? true : s.street ? srand() < 0.45 : srand() < 0.6;
      const cur = this.active.get(i);
      if (d < 130 && !cur && s.occ && !s.taken) {
        if (Vehicles.list.some(v => dist2D(v.pos.x, v.pos.z, s.x, s.z) < 4)) continue;
        const model = s.police ? 'policia' : pick(['compacto', 'sedan', 'sedan', 'suv', 'picape', 'muscle', 'esportivo', 'compacto', 'van', 'taxi']);
        const v = new Vehicle(model, null, s.x, s.z, s.h); v.kind = 'parked'; v.spot = i; this.active.set(i, v);
      } else if (cur && d > 170) {
        if (cur.kind === 'parked' && !cur.persist && Player.vehicle !== cur) Vehicles.remove(cur);
        this.active.delete(i);
      } else if (cur && (cur.kind !== 'parked' || cur.persist)) { this.active.delete(i); s.taken = true; setTimeout(() => s.taken = false, 120000); }
    }
    // remove carros abandonados longe
    for (const v of [...Vehicles.list]) {
      if (v === Player.vehicle || v.tag || v.kind === 'traffic' || v.kind === 'police' || v.spot !== undefined && this.active.get(v.spot) === v) continue;
      if (v.kind === 'showroom') continue;
      if (dist2D(v.pos.x, v.pos.z, Focus.x, Focus.z) > (v.persist ? 400 : 220)) Vehicles.remove(v);
    }
  }
};

/* ---------- Polícia ---------- */
const Police = {
  spawnT: 0, sirenOn: false,
  cars() { return Vehicles.list.filter(v => v.kind === 'police'); },
  cops() { return NPCs.list.filter(n => n.type === 'cop' && !n.down); },
  update(dt) {
    const want = [0, 1, 2, 3, 4, 6][Wanted.level], cars = this.cars();
    this.spawnT -= dt;
    if (cars.length < want && this.spawnT <= 0) { this.spawnT = 2.5; this.spawnCar(); }
    let nearest = 1e9;
    const blink = Math.floor(performance.now() / 180) % 2;
    Vehicles.sirenR.emissiveIntensity = blink ? 4 : 0.2; Vehicles.sirenB.emissiveIntensity = blink ? 0.2 : 4;
    for (const v of cars) {
      const d = v.pos.distanceTo(Player.ref()); nearest = Math.min(nearest, d);
      if (Wanted.level === 0) {
        if (d > 150 || v.dead) { Vehicles.remove(v); continue; }
        if (v.driver === 'cop') { v.ai.mode = 'leave'; this.drive(v, dt); }
        continue;
      }
      if (v.driver === 'cop' && !v.dead) {
        if (!Player.vehicle && d < 16 && Math.abs(v.fs) < 3 && !v.ai.exited) {
          v.ai.exited = true; v.driver = null;
          for (const sd of [-1, 1]) { const c = new NPC('cop', LOOK_GANG.police(), v.pos.x - Math.cos(v.heading) * sd * 2, v.pos.z + Math.sin(v.heading) * sd * 2, v.heading); c.persist = true; c.state = 'chase'; }
          v.physics(dt, { throttle: 0, brake: 1, steer: 0, handbrake: true });
        } else this.drive(v, dt);
      } else v.physics(dt, { throttle: 0, brake: 0.5, steer: 0, handbrake: true });
    }
    SFX.setSiren(G.state === 'playing' && Wanted.level > 0 ? clamp(1 - nearest / 120, 0, 1) : 0);
    // prisão dentro do carro
    if (Wanted.level > 0 && Player.vehicle && Math.abs(Player.vehicle.fs) < 1 && !G.cine) {
      const close = cars.some(v => v.driver === 'cop' && v.pos.distanceTo(Player.vehicle.pos) < 7) || this.cops().some(c => c.pos.distanceTo(Player.vehicle.pos) < 3.5);
      if (close) { Wanted.arrestT += dt; if (Wanted.arrestT > 3) Fate.busted(); }
    }
    if (!this.cops().some(c => c.pos.distanceTo(Player.ref()) < 2.2) && !(Player.vehicle && Math.abs(Player.vehicle.fs) < 1)) Wanted.arrestT = Math.max(0, Wanted.arrestT - dt);
  },
  spawnCar() {
    const pr = Player.ref();
    for (let k = 0; k < 20; k++) {
      const n = { i: randi(0, N), j: randi(0, N) }, p = Road.pos(n), d = dist2D(p.x, p.z, pr.x, pr.z);
      if (d < 90 || d > 170) continue;
      const v = new Vehicle('policia', null, p.x + rand(-3, 3), p.z + rand(-3, 3), Math.atan2(pr.x - p.x, pr.z - p.z));
      v.kind = 'police'; v.driver = 'cop'; v.ai = { path: null, repath: 0, stuck: 0, rev: 0 };
      return v;
    }
  },
  drive(v, dt) {
    const ai = v.ai, tgtRef = Player.ref();
    let tx = tgtRef.x, tz = tgtRef.z;
    if (ai.mode === 'leave') { tx = v.pos.x + Math.sin(v.heading) * 50; tz = v.pos.z + Math.cos(v.heading) * 50; }
    const d = dist2D(tx, tz, v.pos.x, v.pos.z);
    let aimX = tx, aimZ = tz;
    if (ai.mode !== 'leave' && (d > 45 || (d > 14 && Colliders.blocked(v.pos.x, v.pos.z, tx, tz, 1)))) {
      ai.repath -= dt;
      if (!ai.path || ai.repath <= 0) { ai.path = Road.path(Road.nearest(v.pos.x, v.pos.z), Road.nearest(tx, tz)); ai.repath = 2; }
      AIDrive.trimPath(v, ai.path);
      if (ai.path.length) { const p = Road.pos(ai.path[0]); aimX = p.x; aimZ = p.z; }
    } else if (Player.vehicle) { aimX += Player.vehicle.vel.x * 0.5; aimZ += Player.vehicle.vel.z * 0.5; }
    AIDrive.steerTo(v, dt, aimX, aimZ, { stopNear: !Player.vehicle && ai.mode !== 'leave' ? 9 : 0, dist: d, max: 99 });
  }
};
/* Direção de IA com física (polícia, fugitivos, perseguidores) */
const AIDrive = {
  trimPath(v, path) {
    while (path.length > 1) {
      const p0 = Road.pos(path[0]), p1 = Road.pos(path[1]);
      const d0 = dist2D(p0.x, p0.z, v.pos.x, v.pos.z), d01 = dist2D(p0.x, p0.z, p1.x, p1.z), dc1 = dist2D(p1.x, p1.z, v.pos.x, v.pos.z);
      if (d0 < 12 || dc1 < d01 - 2) path.shift(); else break;
    }
  },
  steerTo(v, dt, ax, az, o = {}) {
    const ai = v.ai || (v.ai = {});
    const ang = Math.atan2(ax - v.pos.x, az - v.pos.z), diff = wrapAngle(ang - v.heading);
    let steer = clamp(diff * 2.2, -1, 1), throttle = 1, brake = 0;
    if (Math.abs(diff) > 1.1 && v.fs > 13) { throttle = 0; brake = 0.7; }
    if (o.stopNear) o.max = Math.min(o.max || 99, Math.max(5, (o.dist - o.stopNear) * 0.6));
    if (o.max && v.fs > o.max) { throttle = 0; if (v.fs > o.max + 4) brake = 0.6; }
    if (o.stopNear && o.dist < o.stopNear) { throttle = 0; brake = 1; if (v.fs < 0.5) brake = 0; }
    if (ai.rev > 0) { ai.rev -= dt; throttle = 0; brake = 1; steer = -steer; }
    else if (Math.abs(v.fs) < 1.5 && throttle > 0) { ai.stuck = (ai.stuck || 0) + dt; if (ai.stuck > 1.2) { ai.rev = 1.1; ai.stuck = 0; } }
    else ai.stuck = 0;
    v.physics(dt, { throttle, brake, steer, handbrake: Math.abs(diff) > 1.4 && v.fs > 10 });
  },
  /* foge seguindo um "coelho" que anda pelas ruas */
  flee(v, dt) {
    const ai = v.ai;
    if (!ai.rf) ai.rf = roadFollowerFor(v.pos.x, v.pos.z, v.heading, ai.dest || null);
    let p = ai.rf.sample(), d = dist2D(p.x, p.z, v.pos.x, v.pos.z);
    let guard = 0;
    while (d < 14 && guard++ < 40) { ai.rf.advance(2); p = ai.rf.sample(); d = dist2D(p.x, p.z, v.pos.x, v.pos.z); }
    if (d > 60) { ai.rf = roadFollowerFor(v.pos.x, v.pos.z, v.heading, ai.dest || null); p = ai.rf.sample(); }
    const nx = ai.rf.sample(25), turn = Math.abs(wrapAngle(Math.atan2(nx.dx, nx.dz) - v.heading));
    this.steerTo(v, dt, p.x, p.z, { max: turn > 0.8 ? Math.min(ai.max || 26, 15) : (ai.max || 26) });
  },
  /* persegue e bate no jogador */
  hunt(v, dt) {
    const pr = Player.ref(), d = dist2D(pr.x, pr.z, v.pos.x, v.pos.z), ai = v.ai;
    if (d > 50 || (d > 14 && Colliders.blocked(v.pos.x, v.pos.z, pr.x, pr.z, 1))) {
      ai.repath = (ai.repath || 0) - dt;
      if (!ai.path || ai.repath <= 0) { ai.path = Road.path(Road.nearest(v.pos.x, v.pos.z), Road.nearest(pr.x, pr.z)); ai.repath = 2; }
      this.trimPath(v, ai.path);
      const p = Road.pos(ai.path[0]); this.steerTo(v, dt, p.x, p.z, { max: ai.max || 40 });
    } else this.steerTo(v, dt, pr.x + (Player.vehicle ? Player.vehicle.vel.x * 0.4 : 0), pr.z + (Player.vehicle ? Player.vehicle.vel.z * 0.4 : 0), { max: ai.max || 40 });
    if (!Player.vehicle && d < 25) { ai.shootT = (ai.shootT || 1.5) - dt; if (ai.shootT <= 0) { ai.shootT = rand(1, 1.8); const fake = { pos: v.pos, heading: v.heading }; NPC.prototype.npcFire.call(fake, pr, 0.25, 6); } }
  },
  /* segue uma rota até um destino (caminhão, carro seguido) */
  cruise(v, dt) {
    const ai = v.ai;
    if (!ai.rf) ai.rf = roadFollowerFor(v.pos.x, v.pos.z, v.heading, ai.dest);
    if (ai.arrived) { v.physics(dt, { throttle: 0, brake: 1, steer: 0, handbrake: true }); return; }
    let p = ai.rf.sample(), d = dist2D(p.x, p.z, v.pos.x, v.pos.z), guard = 0;
    while (d < 12 && guard++ < 40) { ai.rf.advance(2); p = ai.rf.sample(); d = dist2D(p.x, p.z, v.pos.x, v.pos.z); }
    if (d > 50) { ai.rf = roadFollowerFor(v.pos.x, v.pos.z, v.heading, ai.dest); p = ai.rf.sample(); }
    if (ai.destPos && dist2D(ai.destPos.x, ai.destPos.z, v.pos.x, v.pos.z) < 14) { ai.arrived = true; return; }
    if (ai.rf.reached() && ai.destPos) { this.steerTo(v, dt, ai.destPos.x, ai.destPos.z, { max: 8 }); return; }
    const nx = ai.rf.sample(22), turn = Math.abs(wrapAngle(Math.atan2(nx.dx, nx.dz) - v.heading));
    // freia por obstáculos à frente
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading); let block = false;
    for (const o of Vehicles.list) { if (o === v) continue; const dx = o.pos.x - v.pos.x, dz = o.pos.z - v.pos.z; const ah = dx * fx + dz * fz, sd = Math.abs(dx * -fz + dz * fx); if (ah > 0 && ah < 9 + v.M.L / 2 && sd < 2.4) { block = true; break; } }
    if (block) { v.physics(dt, { throttle: 0, brake: 1, steer: 0, handbrake: false }); return; }
    this.steerTo(v, dt, p.x, p.z, { max: turn > 0.7 ? 9 : (ai.max || 15) });
  }
};

/* === SEÇÃO 11: SISTEMA CRIMINAL ==================================== */
const Wanted = {
  level: 0, seen: false, escapeT: 0, lastSeen: { x: 0, z: 0 }, arrestT: 0, checkT: 0, raiseCD: 0, hidden: false,
  set(l) {
    l = clamp(l, 0, 5);
    if (l > this.level) { this.escapeT = 0; const pr = Player.ref(); this.lastSeen = { x: pr.x, z: pr.z }; }
    this.level = l; if (G.profile) G.profile.stats.maxWanted = Math.max(G.profile.stats.maxWanted, l);
  },
  raise(to) { if (Missions.noPolice) return; if (to > this.level) this.set(to); else if (this.raiseCD <= 0 && this.level < 5 && to >= 2) { this.set(this.level + 1); this.raiseCD = 8; } },
  clear() { this.level = 0; this.escapeT = 0; this.arrestT = 0; },
  radius() { return 70 + this.level * 25; },
  update(dt) {
    this.raiseCD -= dt;
    if (this.level === 0) { this.hidden = false; return; }
    this.checkT -= dt;
    const pr = Player.ref();
    if (this.checkT <= 0) {
      this.checkT = 0.35; this.seen = false;
      for (const v of Police.cars()) { const d = v.pos.distanceTo(pr); if (d < 75 && (d < 18 || !Colliders.blocked(v.pos.x, v.pos.z, pr.x, pr.z))) { this.seen = true; break; } }
      if (!this.seen) for (const c of Police.cops()) { const d = c.pos.distanceTo(pr); if (d < 45 && !Colliders.blocked(c.pos.x, c.pos.z, pr.x, pr.z)) { this.seen = true; break; } }
    }
    if (this.seen) { this.lastSeen = { x: pr.x, z: pr.z }; this.escapeT = 0; }
    else {
      const outside = dist2D(pr.x, pr.z, this.lastSeen.x, this.lastSeen.z) > this.radius();
      this.escapeT += dt * (outside ? 2.2 : 0.6);
      if (this.escapeT > 9 + this.level * 3.5) {
        this.clear(); G.profile.stats.escapes++; UI.note('🚨 Você despistou a polícia!', 'good'); SFX.success();
        Stats.addXP(15); G.profile.rep += 3;
      }
    }
    this.hidden = !this.seen;
  }
};
const Crime = {
  commit(type, sev, pos, o = {}) {
    if (!G.profile || G.cine) return;
    const p = G.profile; p.crimes[type] = (p.crimes[type] || 0) + 1;
    if (!o.quiet || Math.random() < 0.2) { p.crimeLog.unshift({ d: p.day, h: G.time, t: type }); if (p.crimeLog.length > 60) p.crimeLog.length = 60; }
    p.rep += sev;
    if (Missions.noPolice) return;
    // testemunhas
    let witnessed = false;
    const copNear = Police.cars().some(v => v.pos.distanceTo(pos) < 70) || Police.cops().some(c => c.pos.distanceTo(pos) < 50);
    if (copNear) witnessed = true;
    else {
      const peds = NPCs.list.filter(n => n.type === 'ped' && !n.down && dist2D(n.pos.x, n.pos.z, pos.x, pos.z) < 30).length;
      const ch = o.chance ?? 0.6;
      if (peds > 0 && Math.random() < ch * Math.min(1, 0.4 + peds * 0.2)) witnessed = true;
      if (sev >= 3) witnessed = true;
    }
    if (witnessed) {
      const was = Wanted.level;
      setTimeout(() => { if (G.state === 'playing' || G.state === 'paused') { Wanted.raise(Math.min(5, sev)); if (Wanted.level > was && !o.quiet) UI.note(`🚨 ${type} — você está sendo procurado!`, 'bad'); } }, copNear ? 0 : 1500);
    }
  }
};
const Stats = {
  level() { return Math.floor(Math.sqrt((G.profile ? G.profile.xp : 0) / 120)) + 1; },
  xpFor(l) { return (l - 1) * (l - 1) * 120; },
  addXP(x) { const before = this.level(); G.profile.xp += x; if (this.level() > before) { UI.note(`⭐ Subiu para o nível ${this.level()}! Vida máxima aumentada.`, 'good'); SFX.success(); Player.health = Player.maxHealth(); } },
  addMoney(m) { G.profile.money += m; if (m > 0) { G.profile.stats.earned += m; SFX.cash(); } else G.profile.stats.spent -= m; },
  repTitle() { const r = G.profile.rep; return r < 20 ? 'Desconhecido' : r < 60 ? 'Ladrão de Esquina' : r < 130 ? 'Malandro Respeitado' : r < 250 ? 'Nome nas Ruas' : r < 400 ? 'Chefe do Asfalto' : 'Lenda de Porto Celeste'; },
  karmaTitle() { const k = G.profile.karma; return k >= 4 ? 'Coração de Ouro' : k >= 2 ? 'Honrado' : k >= 0 ? 'Neutro' : k >= -2 ? 'Frio' : 'Implacável'; }
};
const Fate = {
  busy: false,
  async wasted(src) {
    if (this.busy) return; this.busy = true; Player.dead = true; G.profile.stats.deaths++;
    if (Player.vehicle) Player.exitVehicle(true);
    if (Missions.active) Missions.fail('Você foi nocauteado.');
    UI.bigText('NOCAUTEADO', 'Você acordou no Hospital Celeste. (-$200)');
    G.slowmo = 2;
    await wait(3200); UI.fade(1); await wait(700);
    const loss = Math.min(G.profile.money, 200); Stats.addMoney(-loss);
    Wanted.clear(); Police.cars().forEach(v => Vehicles.remove(v)); Police.cops().forEach(c => c.alive = false);
    Player.place(PLACES.hospital.x, PLACES.hospital.z - 4, Math.PI); Player.health = Player.maxHealth(); Player.dead = false;
    Player.human.pose(0.1, 0, {}); UI.bigText(null); UI.fade(0); this.busy = false; saveGame(true);
  },
  async busted() {
    if (this.busy) return; this.busy = true; Player.dead = true; G.profile.stats.arrests++;
    if (Player.vehicle) Player.exitVehicle(true);
    if (Missions.active) Missions.fail('Você foi preso.');
    UI.bigText('PRESO', 'Fiança paga. Você perdeu parte do dinheiro e da munição.');
    Player.human.pose(0.1, 0, { hands: true });
    await wait(3000); UI.fade(1); await wait(700);
    const loss = Math.min(G.profile.money, Math.floor(G.profile.money * 0.1) + 100); Stats.addMoney(-loss);
    for (const k of ['pistola', 'smg']) G.profile.weapons[k].ammo = Math.floor(G.profile.weapons[k].ammo / 2);
    Wanted.clear(); Police.cars().forEach(v => Vehicles.remove(v)); Police.cops().forEach(c => c.alive = false);
    Player.place(PLACES.delegacia.x, PLACES.delegacia.z - 3, Math.PI); Player.dead = false;
    UI.bigText(null); UI.fade(0); this.busy = false; saveGame(true);
  }
};
const wait = (ms) => new Promise(r => setTimeout(r, ms));

/* === SEÇÃO 12: ITENS, MARCADORES E INTERAÇÕES ======================= */
const FITAS = [
  { x: -228, z: -68, t: 'Fita 1 — Voz de homem: "O carregamento muda de rota. Ordem do Barqueiro." Uma voz de mulher, abafada, responde: "Sem testemunhas."' },
  { x: 62, z: 381, t: 'Fita 2 — A mesma voz feminina: "O garoto Vargas é perfeito. Ninguém sente falta de um mecânico."' },
  { x: 378, z: 472, t: 'Fita 3 — Vicente Calado: "Sim, senhora. O Fontes cuida da papelada da polícia."' },
  { x: 146, z: 304, t: 'Fita 4 — "Valente adora câmeras. Deixe ele sorrir nas fotos. Rostos são substituíveis."' },
  { x: 70, z: -12, t: 'Fita 5 — Chiado de rádio policial: "Aqui é a unidade da Detetive R... corta isso da gravação!"' },
  { x: -396, z: -396, t: 'Fita 6 — Dente, chorando: "Eu fiz o que a senhora mandou! Agora me deixa em paz!"' },
  { x: -360, z: 40, t: 'Fita 7 — "Quando o Vargas derrubar o Valente pra mim, a cidade inteira vai me agradecer."' },
  { x: -424, z: 401, t: 'Fita 8 — A voz, nítida pela primeira vez: "Aqui é Helena Rocha. Esta gravação nunca existiu."' }
];
const Pickups = {
  list: [], mats: {},
  init() {
    const m = (c, e) => new THREE.MeshStandardMaterial({ color: c, emissive: e || c, emissiveIntensity: 0.6, roughness: 0.4 });
    this.mats = { money: m(0x2ecc71), health: m(0xffffff, 0xff4040), armor: m(0x3a8dde), ammo: m(0x8a6a3a, 0x553a1a), fita: m(0x111111, 0xffd36b), bag: m(0x5a4a2a, 0x806020), item: m(0xffd36b), livro: m(0x7a1a1a, 0xff3030) };
    this.geos = { money: new THREE.BoxGeometry(0.5, 0.3, 0.3), health: new THREE.BoxGeometry(0.55, 0.55, 0.55), armor: new THREE.BoxGeometry(0.5, 0.6, 0.2), ammo: new THREE.BoxGeometry(0.5, 0.3, 0.35), fita: new THREE.BoxGeometry(0.5, 0.32, 0.08), bag: new THREE.BoxGeometry(0.6, 0.5, 0.4), item: new THREE.OctahedronGeometry(0.4), livro: new THREE.BoxGeometry(0.45, 0.12, 0.6) };
    // fixos
    this.add('health', PLACES.hospital.x + 8, PLACES.hospital.z, { respawn: 60 });
    this.add('health', PLACES.parque.x + 6, PLACES.parque.z + 6, { respawn: 90 });
    this.add('armor', PLACES.delegacia.x + 14, PLACES.delegacia.z, { respawn: 90 });
    this.add('armor', PLACES.armazem.x - 14, PLACES.armazem.z + 20, { respawn: 120 });
    this.add('health', PLACES.oficina.x + 4, PLACES.oficina.z + 6, { respawn: 60 });
    FITAS.forEach((f, i) => { if (!G.profile.fitas.includes(i)) this.add('fita', f.x, f.z, { fita: i }); });
  },
  add(kind, x, z, o = {}) {
    const mesh = new THREE.Mesh(this.geos[kind] || this.geos.item, this.mats[kind] || this.mats.item);
    mesh.position.set(x, groundY(x, z) + 0.8, z); scene.add(mesh);
    const p = Object.assign({ kind, x, z, mesh, alive: true, t: Math.random() * 6 }, o); this.list.push(p); return p;
  },
  remove(p) { scene.remove(p.mesh); const i = this.list.indexOf(p); if (i >= 0) this.list.splice(i, 1); },
  clearFitas() { for (const p of [...this.list]) if (p.kind === 'fita') this.remove(p); },
  update(dt) {
    const pr = Player.ref();
    for (const p of [...this.list]) {
      p.t += dt; if (p.life !== undefined) { p.life -= dt; if (p.life <= 0) { this.remove(p); continue; } }
      if (!p.alive) { p.respawnT -= dt; if (p.respawnT <= 0) { p.alive = true; p.mesh.visible = true; } continue; }
      p.mesh.rotation.y += dt * 2; p.mesh.position.y = groundY(p.x, p.z) + 0.8 + Math.sin(p.t * 3) * 0.15;
      const r = Player.vehicle ? (p.kind === 'fita' || p.carOk ? 3 : 0) : 1.4;
      if (r && dist2D(pr.x, pr.z, p.x, p.z) < r && !Player.dead) this.collect(p);
    }
  },
  collect(p) {
    const P = G.profile;
    switch (p.kind) {
      case 'money': Stats.addMoney(p.amount || 20); UI.note(`+${fmtMoney(p.amount || 20)}`, 'good'); break;
      case 'health': if (Player.health >= Player.maxHealth()) return; Player.health = Player.maxHealth(); UI.note('✚ Vida restaurada', 'good'); SFX.pickup(); break;
      case 'armor': if (Player.armor >= 100) return; Player.armor = 100; UI.note('🛡 Colete equipado', 'good'); SFX.pickup(); break;
      case 'ammo': { const k = P.weapons.smg.owned ? 'smg' : 'pistola'; if (!P.weapons[k].owned) { Stats.addMoney(30); break; } P.weapons[k].ammo += k === 'smg' ? 40 : 15; UI.note(`+ munição (${WEAPONS[k].name})`, 'good'); SFX.pickup(); break; }
      case 'fita': {
        P.fitas.push(p.fita); SFX.success(); Stats.addXP(40);
        Dialog.play([['narr', FITAS[p.fita].t], ['narr', `Fitas encontradas: ${P.fitas.length}/8.` + (P.fitas.length === 8 ? ' Você tem todas as fitas. A verdade inteira está nas suas mãos.' : '')]], { cine: false });
        saveGame(true); break;
      }
      default: SFX.pickup(); if (p.onCollect) p.onCollect();
    }
    if (p.respawn) { p.alive = false; p.mesh.visible = false; p.respawnT = p.respawn; } else this.remove(p);
    p.collected = true;
  }
};
const Markers = {
  beams: [], arrows: [], tmp: [],
  init() {
    this.beamGeo = new THREE.CylinderGeometry(1.3, 1.3, 70, 16, 1, true); this.beamGeo.translate(0, 35, 0);
    this.ringGeo = new THREE.RingGeometry(2.2, 2.7, 32); this.ringGeo.rotateX(-Math.PI / 2);
    this.arrowGeo = new THREE.ConeGeometry(0.45, 0.9, 4); this.arrowGeo.rotateX(Math.PI);
  },
  mat(color, op = 0.35) { return new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }); },
  /* lista: [{x,z,color,small}] ou {ent} para seta sobre algo */
  set(list) {
    while (this.beams.length < list.length) { const g = new THREE.Group(); const m = this.mat(0xffd36b); const b = new THREE.Mesh(this.beamGeo, m), r = new THREE.Mesh(this.ringGeo, this.mat(0xffd36b, 0.8)); g.add(b, r); g.userData = { b, r }; scene.add(g); this.beams.push(g); }
    this.beams.forEach((g, i) => {
      const it = list[i]; g.visible = !!it; if (!it) return;
      const ent = it.ent, x = ent ? ent.pos.x : it.x, z = ent ? ent.pos.z : it.z;
      g.position.set(x, groundY(x, z) + 0.05, z);
      g.userData.b.material.color.set(it.color || 0xffd36b); g.userData.r.material.color.set(it.color || 0xffd36b);
      const s = it.small ? 0.6 : it.big ? 3 : 1; g.scale.set(s, it.ent ? 0.12 : 1, s); g.userData.b.material.opacity = it.ent ? 0.5 : 0.3;
      g.userData.r.visible = !it.ent;
    });
  },
  update(t) { for (const g of this.beams) if (g.visible) { g.userData.r.rotation.y = t; g.userData.r.scale.setScalar(1 + Math.sin(t * 3) * 0.08); } }
};
const Interact = {
  current: null, t: 0,
  zones() {
    const P = PLACES, z = [];
    z.push({ p: P.roupas, r: 3, label: 'Entrar na Moda Celeste (roupas)', act: () => Shops.clothes() });
    z.push({ p: P.concessionaria, r: 3, label: 'Entrar na Celeste Motors (veículos)', act: () => Shops.dealer() });
    z.push({ p: P.arsenal, r: 3, label: 'Entrar no Arsenal Celeste', act: () => Shops.arsenal() });
    z.push({ p: P.hospital, r: 3, label: 'Tratamento médico ($150)', act: () => Shops.hospital() });
    z.push({ p: P.oficina, r: 3, label: 'Descansar e salvar o jogo', act: () => { Player.health = Math.max(Player.health, Player.maxHealth()); saveGame(); } });
    z.push({ p: P.garagem, r: 4, label: 'Abrir a garagem', act: () => Shops.garage(), foot: true });
    z.push({ p: P.garagem, r: 7, label: 'Oficina: pintura, melhorias e garagem', act: () => Shops.workshop(), inCar: true });
    return z;
  },
  update() {
    let best = null;
    if (!Dialog.active && !G.cine && !Player.dead) {
      if (Missions.active) best = Missions.active.interactZone();
      const pr = Player.ref();
      if (!best) for (const z of (this._z || (this._z = this.zones()))) {
        if (Player.vehicle ? !z.inCar : z.inCar) continue;
        if (dist2D(pr.x, pr.z, z.p.x, z.p.z) < z.r) { if (Player.vehicle && Math.abs(Player.vehicle.fs) > 3) continue; best = z; break; }
      }
      if (!best && !Player.vehicle) {
        let bv = null, bd = 3.4;
        for (const v of Vehicles.list) { if (v.wrecked || v.kind === 'showroom') continue; const d = dist2D(v.pos.x, v.pos.z, Player.pos.x, Player.pos.z) - v.M.L * 0.25; if (d < bd) { bd = d; bv = v; } }
        if (bv) best = { label: (bv.locked ? '🔒 ' : '') + 'Entrar no veículo — ' + bv.M.name + (bv.driver === 'npc' ? ' (roubar)' : ''), act: () => Player.enterVehicle(bv) };
      }
    }
    this.current = best;
    const el = $('hud-prompt');
    if (best && best.label) { el.innerHTML = `<kbd>${IS_TOUCH ? 'AÇÃO' : 'E'}</kbd>${best.label}`; el.classList.remove('hidden'); } else el.classList.add('hidden');
  }
};

/* === SEÇÃO 13: DIÁLOGOS E CENAS ==================================== */
const NAMES = { narr: '', radio: 'Rádio da Polícia', tel: 'Telefone' };
function charName(k) { if (k === 'leo') return G.profile.name; if (CHAR_DEFS[k]) return CHAR_DEFS[k].name; return NAMES[k] !== undefined ? NAMES[k] : k; }
function firstName() { return (G.profile.name || 'Léo').split(' ')[0]; }
function txt(s) { return String(s).replace(/\{nome\}/g, firstName()).replace(/\{nomeCompleto\}/g, G.profile.name); }
const Dialog = {
  active: false, lines: [], idx: 0, resolve: null, typing: false, full: '', shown: 0, choices: null, opts: {}, timer: 0, speakerEnt: null,
  play(lines, opts = {}) {
    return new Promise((res) => {
      if (this.active && this.resolve) { const r = this.resolve; this.resolve = null; r(-1); }
      this.active = true; this.lines = lines.filter(Boolean); this.idx = 0; this.resolve = res; this.opts = opts; this.choices = opts.choices || null;
      if (opts.cine !== false) { G.cine = true; document.body.classList.add('cine'); }
      Subs.stop(); $('dialog').classList.remove('hidden');
      if (!this.lines.length) { this.showChoices(); return; }
      this.show();
    });
  },
  entFor(who) {
    if (who === 'leo') return Player.vehicle ? null : { pos: Player.pos, heading: Player.heading, human: Player.human };
    const R = Missions.active; if (R && R.npcs[who] && !R.npcs[who].hiddenNpc) return R.npcs[who];
    return NPCs.list.find(n => n.type === 'story' && n.key === who && !n.hiddenNpc) || null;
  },
  show() {
    const [who, text] = this.lines[this.idx];
    $('dlg-name').textContent = charName(who) + (this.opts.phone && who !== 'leo' && who !== 'narr' ? ' (telefone)' : '');
    $('dlg-name').style.display = who === 'narr' ? 'none' : '';
    this.full = txt(text); this.shown = 0; this.typing = true; $('dlg-text').textContent = ''; $('dlg-choices').innerHTML = '';
    $('dlg-text').style.fontStyle = who === 'narr' ? 'italic' : 'normal';
    $('dlg-hint').style.display = '';
    // câmera
    if (G.cine && this.opts.cine !== false) {
      const sp = this.entFor(who), other = who === 'leo' ? this.otherEnt() : this.entFor('leo');
      if (sp) {
        const s = sp.pos; let ox, oz;
        if (other && dist2D(other.pos.x, other.pos.z, s.x, s.z) < 12) { const dx = other.pos.x - s.x, dz = other.pos.z - s.z, l = Math.hypot(dx, dz) || 1; ox = s.x + dx / l * (l + 1.4) + (-dz / l) * 0.9; oz = s.z + dz / l * (l + 1.4) + (dx / l) * 0.9; sp.heading = Math.atan2(dx, dz); if (sp.human) sp.human.group.rotation.y = sp.heading; if (other.human && other !== sp) { other.heading = Math.atan2(-dx, -dz); other.human.group.rotation.y = other.heading; if (other === this.entFor('leo')) Player.heading = other.heading; } }
        else { ox = s.x + Math.sin(sp.heading) * 3; oz = s.z + Math.cos(sp.heading) * 3; }
        const gy = groundY(s.x, s.z);
        Cam.setCine([ox, gy + 1.75, oz], [s.x, gy + 1.68, s.z], [ox + (ox - s.x) * 0.08, gy + 1.78, oz + (oz - s.z) * 0.08], null, 4);
      }
    }
    if (this.speakerEnt && this.speakerEnt.storyAnim) this.speakerEnt.storyAnim.talk = false;
    const ent = this.entFor(who); this.speakerEnt = ent && ent.storyAnim !== undefined ? ent : null;
    if (ent && ent.type === 'story') { ent.storyAnim = ent.storyAnim || {}; ent.storyAnim.talk = true; this.speakerEnt = ent; }
  },
  otherEnt() { const R = Missions.active; if (R) { let best = null, bd = 12; for (const k in R.npcs) { const n = R.npcs[k]; if (n.hiddenNpc) continue; const d = dist2D(n.pos.x, n.pos.z, Player.pos.x, Player.pos.z); if (d < bd) { bd = d; best = n; } } return best; } return null; },
  update(dt) {
    if (!this.active || !this.typing) return;
    this.shown += dt * 55; const n = Math.floor(this.shown);
    $('dlg-text').textContent = this.full.slice(0, n);
    if (n >= this.full.length) { this.typing = false; if (this.idx === this.lines.length - 1 && this.choices) this.showChoices(); }
  },
  advance() {
    if (!this.active) return;
    if (this.typing) { this.typing = false; $('dlg-text').textContent = this.full; if (this.idx === this.lines.length - 1 && this.choices) this.showChoices(); return; }
    if (this.choices && this.idx >= this.lines.length - 1) return;
    SFX.click(); this.idx++;
    if (this.idx >= this.lines.length) this.finish(-1); else this.show();
  },
  showChoices() {
    const box = $('dlg-choices'); box.innerHTML = ''; $('dlg-hint').style.display = 'none';
    if (!this.lines.length) { $('dlg-name').textContent = 'Decisão'; $('dlg-name').style.display = ''; $('dlg-text').textContent = ''; }
    this.choices.forEach((c, i) => { const b = document.createElement('button'); b.className = 'choice'; b.innerHTML = `<span class="k">${i + 1}</span>${txt(c)}`; b.onclick = (e) => { e.stopPropagation(); this.choose(i); }; box.appendChild(b); });
  },
  choose(i) { if (!this.choices || i < 0 || i >= this.choices.length || this.typing) return; SFX.click(); this.finish(i); },
  finish(ix) {
    if (this.speakerEnt && this.speakerEnt.storyAnim) this.speakerEnt.storyAnim.talk = false;
    this.active = false; $('dialog').classList.add('hidden');
    if (this.opts.cine !== false && !Cutscene.active) { G.cine = false; document.body.classList.remove('cine'); Cam.clearCine(); }
    const r = this.resolve; this.resolve = null; if (r) r(ix);
  }
};
/* Legendas que não bloqueiam (conversas dirigindo) */
const Subs = {
  q: [], t: 0, on: false,
  play(lines) { this.q = lines.slice(); this.t = 0; this.next(); },
  next() {
    if (Dialog.active) return;
    const l = this.q.shift(); if (!l) { this.stop(); return; }
    this.on = true; $('dialog').classList.remove('hidden'); $('dlg-name').style.display = l[0] === 'narr' ? 'none' : '';
    $('dlg-name').textContent = charName(l[0]); $('dlg-text').textContent = txt(l[1]); $('dlg-text').style.fontStyle = 'normal'; $('dlg-choices').innerHTML = ''; $('dlg-hint').style.display = 'none';
    this.t = 2 + txt(l[1]).length * 0.045;
  },
  stop() { this.q = []; if (this.on && !Dialog.active) $('dialog').classList.add('hidden'); this.on = false; },
  update(dt) { if (!this.on || Dialog.active) return; this.t -= dt; if (this.t <= 0) this.next(); }
};
const Cutscene = {
  active: false, skip: false,
  async play(shots) {
    this.active = true; G.cine = true; document.body.classList.add('cine'); this.skip = false;
    for (const s of shots) {
      if (s.fn) s.fn();
      Cam.setCine(s.from, s.look, s.to || s.from, s.lookTo || s.look, s.dur);
      if (s.text) { $('banner').classList.remove('hidden', 'fail'); $('banner').querySelector('.b1').textContent = s.title || ''; $('banner').querySelector('.b2').textContent = txt(s.text); }
      else if (!s.keepText) $('banner').classList.add('hidden');
      let t = 0; this.skip = false;
      while (t < s.dur && !this.skip) { await wait(50); t += 0.05; }
    }
    $('banner').classList.add('hidden');
    this.active = false; G.cine = false; document.body.classList.remove('cine'); Cam.clearCine();
  }
};

/* === SEÇÃO 14: MISSÕES ============================================== */
function loc(a) {
  if (!a) return { x: 0, z: 0 };
  if (Array.isArray(a)) return { x: a[0], z: a[1] };
  if (typeof a === 'string') { const p = PLACES[a]; return p ? { x: p.x, z: p.z } : { x: 0, z: 0 }; }
  if (a.place) { const p = PLACES[a.place]; return { x: p.x + (a.dx || 0), z: p.z + (a.dz || 0) }; }
  return { x: a.x, z: a.z };
}
class Run {
  constructor(def) {
    this.def = def; this.steps = def.make ? def.make() : def.steps; this.i = -1;
    this.ents = {}; this.npcs = {}; this.enemies = []; this.pickups = []; this.timer = null; this.s = null; this.st = {};
    this.safePos = loc(def.start); this.target = null; this.passenger = null; this.lostT = 0; this.reward = 0;
  }
  next() {
    if (Missions.active !== this) return;
    this.clearStep();
    this.i++;
    if (this.i >= this.steps.length) { Missions.complete(); return; }
    let s = this.steps[this.i]; if (typeof s === 'function') s = s(this);
    if (!s || (s.if && !s.if(this))) { this.next(); return; }
    this.s = s; this.st = {}; this.lostT = 0;
    try { this.initStep(s); } catch (e) { console.error('Erro na etapa', this.def.id, this.i, e); this.next(); }
  }
  async_(p) { const idx = this.i; Promise.resolve(p).then(() => { if (Missions.active === this && this.i === idx) this.next(); }); }
  clearStep() { this.target = null; this.st = {}; UI.targetBar(null); }
  spawn(sp) {
    for (const n of sp.npcs || []) { const p = loc(n.at); const e = NPCs.spawnStory(n.char, p.x, p.z, n.h || 0); if (n.anim) e.storyAnim = Object.assign({}, n.anim); this.npcs[n.id || n.char] = e; }
    for (const c of sp.cars || []) {
      const p = loc(c.at);
      for (const v of [...Vehicles.list]) if (v !== Player.vehicle && !v.tag && dist2D(v.pos.x, v.pos.z, p.x, p.z) < 5) Vehicles.remove(v);
      const v = new Vehicle(c.model, c.color, p.x, p.z, c.h || 0); v.tag = 'mission'; v.kind = 'mission'; v.persist = true;
      if (c.locked) v.locked = true; if (c.hp) { v.hp = v.maxHp = c.hp; } if (c.free) v.tag = 'mission-free'; if (c.driver) v.driver = 'mission'; if (c.noExplode) v.noExplode = true;
      if (c.ai) v.ai = Object.assign({}, c.ai, c.ai.dest ? { dest: Road.nearest(loc(c.ai.dest).x, loc(c.ai.dest).z), destPos: loc(c.ai.dest) } : {});
      if (c.invuln) v.invuln = true;
      this.ents[c.id] = v;
    }
    for (const g of sp.enemies || []) {
      const p = loc(g.at);
      for (let i = 0; i < (g.n || 1); i++) {
        const a = (i / (g.n || 1)) * Math.PI * 2 + rand(-0.3, 0.3), r = g.n > 1 ? rand(1.5, g.spread || 6) : 0;
        let x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
        if (Colliders.inside(x, 1, z, 0.4)) { x = p.x; z = p.z; }
        const e = NPCs.spawnEnemy(x, z, (LOOK_GANG[g.look || 'corvos'])(), { group: g.group, alerted: g.alerted, hp: g.hp, acc: g.acc, dmg: g.dmg, aggro: g.aggro, lookX: p.x + (g.faceX || 0), lookZ: p.z + (g.faceZ || 0) });
        this.enemies.push(e);
      }
    }
  }
  initStep(s) {
    const st = this.st;
    if (s.spawn) this.spawn(s.spawn);
    UI.objective(s.text ? txt(s.text) : '');
    if (s.time) this.timer = s.time; else if (!s.keepTimer) { this.timer = null; UI.timer(null); }
    if (s.subs) Subs.play(s.subs);
    if (s.wanted !== undefined) Wanted.set(s.wanted);
    switch (s.t) {
      case 'dialog': {
        const lines = typeof s.lines === 'function' ? s.lines(this) : s.lines;
        const choices = typeof s.choices === 'function' ? s.choices(this) : s.choices;
        this.async_(Dialog.play(lines, { choices: choices && choices.map(c => c.text), cine: s.cine !== false && !s.phone, phone: s.phone }).then(ix => {
          if (choices && ix >= 0) { const c = choices[ix]; if (c.karma) G.profile.karma += c.karma; if (c.flags) Object.assign(G.profile.flags, c.flags); if (c.fn) c.fn(this); if (c.karma) UI.note(c.karma > 0 ? '⚖ Sua conduta melhorou.' : '⚖ Sua conduta piorou.', c.karma > 0 ? 'good' : 'bad'); }
        }));
        break;
      }
      case 'cutscene': this.async_(Cutscene.play(typeof s.shots === 'function' ? s.shots(this) : s.shots)); break;
      case 'func': this.async_(s.fn(this)); break;
      case 'wait': this.async_(wait(s.time * 1000)); break;
      case 'goto': st.p = loc(typeof s.at === 'function' ? s.at(this) : s.at); this.target = st.p; break;
      case 'talk': st.npc = this.npcs[s.npc]; this.target = st.npc ? st.npc.pos : null; break;
      case 'enter': this.target = this.ents[s.car] ? this.ents[s.car].pos : null; break;
      case 'chase': {
        const v = this.ents[s.car]; if (!v) { this.next(); return; }
        v.invuln = false; v.ai = Object.assign(v.ai || {}, { mode: s.mode || 'flee', max: s.max || 24 }); if (s.dest) { v.ai.dest = Road.nearest(loc(s.dest).x, loc(s.dest).z); v.ai.rf = null; }
        if (s.stopAt !== undefined) v.noExplode = true; v.driver = 'mission'; this.target = v.pos; st.v = v; break;
      }
      case 'follow': { const v = this.ents[s.car]; const dp = loc(s.dest); v.ai = { mode: 'cruise', dest: Road.nearest(dp.x, dp.z), destPos: dp, max: s.max || 14 }; v.driver = 'mission'; st.v = v; this.target = v.pos; break; }
      case 'kill': st.group = s.group; break;
      case 'inspect': st.pts = s.points.map(p => Object.assign({}, p, { p: loc(p.at), done: false })); break;
      case 'collect': {
        const at = typeof s.items === 'function' ? s.items(this) : s.items;
        st.items = at.map(a => { const p = loc(a); const it = Pickups.add(s.kind || 'item', p.x, p.z, { carOk: !!s.carOk }); this.pickups.push(it); return it; });
        break;
      }
      case 'race': st.k = 0; st.cps = s.cps.map(loc); this.target = st.cps[0]; st.start = G.elapsed; break;
      case 'deliver': st.p = loc(s.at); this.target = st.p; break;
      case 'getModel': break;
      case 'destroy': break;
      case 'escape': if (s.stars) Wanted.set(Math.max(Wanted.level, s.stars)); break;
      case 'survive': st.t = s.dur; if (s.stars) Wanted.set(Math.max(Wanted.level, s.stars)); break;
      case 'ending': this.async_(Ending.run(this)); break;
    }
  }
  interactZone() {
    const s = this.s; if (!s || Dialog.active) return null;
    const pr = Player.ref();
    if (s.t === 'inspect' && !Player.vehicle) {
      for (const p of this.st.pts) if (!p.done && dist2D(pr.x, pr.z, p.p.x, p.p.z) < 2.6) return { label: p.label || 'Investigar', act: () => { p.done = true; SFX.pickup(); if (p.text) Dialog.play([[p.who || 'leo', p.text]], { cine: false }); } };
    }
    if (s.t === 'talk' && this.st.npc && !Player.vehicle && dist2D(pr.x, pr.z, this.st.npc.pos.x, this.st.npc.pos.z) < 3) return { label: 'Falar com ' + this.st.npc.name, act: () => { this.st.talked = true; } };
    return null;
  }
  onEnter(v) { if (this.s && this.s.t === 'enter' && v === this.ents[this.s.car]) this.st.entered = true; }
  onKO() { }
  playerIn(id) { return Player.vehicle && (id === true ? true : Player.vehicle === this.ents[id]); }
  update(dt) {
    const s = this.s; if (!s) return;
    // IA dos veículos da missão
    for (const k in this.ents) {
      const v = this.ents[k]; if (!v.ai || !v.ai.mode || v.dead || v.driver === 'player' || v.stopped) { if (v.stopped || (v.dead && v.driver !== 'player')) v.physics(dt, { throttle: 0, brake: 1, steer: 0, handbrake: true }); continue; }
      if (v.ai.mode === 'flee') AIDrive.flee(v, dt); else if (v.ai.mode === 'hunt') AIDrive.hunt(v, dt); else if (v.ai.mode === 'cruise') AIDrive.cruise(v, dt); else if (v.ai.mode === 'idle') v.physics(dt, { throttle: 0, brake: 1, steer: 0, handbrake: true });
    }
    if (this.passenger && this.passenger.hiddenNpc && !Player.vehicle) { const n = this.passenger; n.hiddenNpc = false; n.human.group.visible = true; n.pos.set(Player.pos.x + 1.2, Player.pos.y, Player.pos.z); }
    if (G.cine || Dialog.active) return;
    if (this.timer !== null) {
      this.timer -= dt; UI.timer(this.timer);
      if (this.timer <= 0) { this.timer = null; UI.timer(null); if (s.timeOk) { this.next(); return; } Missions.fail(s.timeFail || 'O tempo acabou.'); return; }
    }
    for (const id of (this.def.protect || []).concat(s.protect || [])) { const v = this.ents[id]; if (v && v.dead && !v.noExplode) { Missions.fail(`O veículo (${v.M.name}) foi destruído.`); return; } }
    const pr = Player.ref(), st = this.st;
    switch (s.t) {
      case 'goto': {
        let ok = dist2D(pr.x, pr.z, st.p.x, st.p.z) < (s.r || 6);
        if (s.car === true && !Player.vehicle) { ok = false; UI.objective(txt(s.carText || 'Entre em um <b>veículo</b>.')); }
        else if (typeof s.car === 'string' && !this.playerIn(s.car)) { ok = false; UI.objective('Volte para o <b>' + (this.ents[s.car] ? this.ents[s.car].M.name : 'veículo') + '</b>.'); this.target = this.ents[s.car] ? this.ents[s.car].pos : st.p; if (this.ents[s.car] && this.ents[s.car].dead) { Missions.fail('O veículo foi destruído.'); return; } }
        else if (s.onFoot && Player.vehicle) { ok = false; UI.objective(txt(s.text) + ' <i>(a pé)</i>'); this.target = st.p; }
        else { UI.objective(txt(s.text || '')); this.target = st.p; }
        if (s.with) {
          const n = this.npcs[s.with];
          if (n && !n.hiddenNpc) {
            n.follow = true;
            if (Player.vehicle && dist2D(n.pos.x, n.pos.z, Player.vehicle.pos.x, Player.vehicle.pos.z) < 7) { n.hiddenNpc = true; n.human.group.visible = false; this.passenger = n; UI.note(`${n.name} entrou no carro.`, 'info'); }
            if (Player.vehicle && !n.hiddenNpc) { ok = false; UI.objective(`Espere ${n.name} entrar no veículo.`); this.target = n.pos; }
            if (!Player.vehicle && dist2D(n.pos.x, n.pos.z, pr.x, pr.z) > 4) ok = false;
          } else if (n && n.hiddenNpc) { n.pos.copy(pr); }
        }
        if (ok && s.slow && Player.vehicle && Math.abs(Player.vehicle.fs) > 6) { ok = false; UI.objective('Pare o veículo.'); }
        if (ok) { if (s.with && this.npcs[s.with]) { const n = this.npcs[s.with]; n.follow = false; n.hiddenNpc = false; n.human.group.visible = true; const ex = Player.ref(); n.pos.set(ex.x + 2, groundY(ex.x + 2, ex.z), ex.z); } this.next(); }
        break;
      }
      case 'talk': if (st.talked) this.next(); break;
      case 'enter': { const v = this.ents[s.car]; if (!v || v.wrecked) { Missions.fail('O veículo foi destruído.'); return; } if (Player.vehicle === v) { if (s.passenger && this.npcs[s.passenger]) { const n = this.npcs[s.passenger]; n.hiddenNpc = true; n.human.group.visible = false; n.follow = false; } this.next(); } break; }
      case 'chase': {
        const v = st.v; UI.targetBar(s.label || v.M.name, v.hp / v.maxHp);
        const d = dist2D(pr.x, pr.z, v.pos.x, v.pos.z);
        if (d > (s.lose || 280)) { this.lostT += dt; if (this.lostT > 4) { Missions.fail('O alvo escapou.'); return; } } else this.lostT = 0;
        if (s.stopAt !== undefined && v.hp <= v.maxHp * s.stopAt) { v.stopped = true; v.ai.mode = null; v.driver = null; v.hp = Math.max(v.hp, 1); v.dead = false; v.burning = 0; UI.note(`${s.label || v.M.name}: parado!`, 'good'); this.next(); return; }
        if (s.stopAt === undefined && v.dead) { G.slowmo = 1.2; this.next(); return; }
        break;
      }
      case 'follow': {
        const v = st.v, d = dist2D(pr.x, pr.z, v.pos.x, v.pos.z);
        UI.targetBar(`Distância: ${Math.round(d)} m`, clamp(1 - d / (s.far || 100), 0, 1));
        if (d > (s.far || 100)) { this.lostT += dt; UI.objective('<b>Você está perdendo o alvo!</b> Aproxime-se.'); if (this.lostT > 7) { Missions.fail('Você perdeu o alvo de vista.'); return; } }
        else if (s.near && d < s.near) { this.lostT += dt; UI.objective('<b>Perto demais!</b> Mantenha distância.'); if (this.lostT > 3) { Missions.fail('Ele percebeu que estava sendo seguido!'); return; } }
        else { this.lostT = Math.max(0, this.lostT - dt); UI.objective(txt(s.text)); }
        if (v.dead) { Missions.fail('O alvo foi destruído.'); return; }
        if (v.ai.arrived) { v.ai.mode = 'idle'; this.next(); }
        break;
      }
      case 'kill': {
        const left = this.enemies.filter(e => e.group === st.group && !e.ko && e.alive).length;
        UI.objective(txt(s.text) + ` <b>(${left} restante${left === 1 ? '' : 's'})</b>`);
        let nearest = null, nd = 1e9; for (const e of this.enemies) if (e.group === st.group && !e.ko) { const d = dist2D(pr.x, pr.z, e.pos.x, e.pos.z); if (d < nd) { nd = d; nearest = e; } }
        this.target = nearest && nd > 30 ? nearest.pos : null;
        if (left === 0) this.next();
        break;
      }
      case 'inspect': {
        const left = st.pts.filter(p => !p.done);
        UI.objective(txt(s.text) + (st.pts.length > 1 ? ` <b>(${st.pts.length - left.length}/${st.pts.length})</b>` : ''));
        let best = null, bd = 1e9; for (const p of left) { const d = dist2D(pr.x, pr.z, p.p.x, p.p.z); if (d < bd) { bd = d; best = p; } }
        this.target = best ? best.p : null;
        if (!left.length && !Dialog.active) this.next();
        break;
      }
      case 'collect': {
        const left = st.items.filter(i => !i.collected);
        UI.objective(txt(s.text) + (st.items.length > 1 ? ` <b>(${st.items.length - left.length}/${st.items.length})</b>` : ''));
        let best = null, bd = 1e9; for (const p of left) { const d = dist2D(pr.x, pr.z, p.x, p.z); if (d < bd) { bd = d; best = p; } }
        this.target = best ? { x: best.x, z: best.z } : null;
        if (!left.length) this.next();
        break;
      }
      case 'race': {
        const cp = st.cps[st.k];
        if (!Player.vehicle) { UI.objective('Volte para um <b>veículo</b>!'); }
        else UI.objective(`${txt(s.text)} <b>(${st.k}/${st.cps.length})</b>`);
        this.target = cp;
        if (Player.vehicle && dist2D(pr.x, pr.z, cp.x, cp.z) < 11) { st.k++; SFX.pickup(); if (st.k >= st.cps.length) { st.timeUsed = G.elapsed - st.start; this.lastRaceTime = st.timeUsed; this.next(); } else this.target = st.cps[st.k]; }
        break;
      }
      case 'deliver': {
        const inOk = s.car ? this.playerIn(s.car) : true;
        if (!inOk) { const v = this.ents[s.car]; UI.objective('Volte para o <b>' + (v ? v.M.name : 'veículo') + '</b>.'); this.target = v ? v.pos : st.p; if (v && v.dead) { Missions.fail('O veículo foi destruído.'); return; } break; }
        UI.objective(txt(s.text)); this.target = st.p;
        if (dist2D(pr.x, pr.z, st.p.x, st.p.z) < (s.r || 7)) {
          const v = Player.vehicle;
          if (s.minHp && v && v.hp / v.maxHp < s.minHp) { Missions.fail('O veículo chegou danificado demais.'); return; }
          if (v && Math.abs(v.fs) > 5) { UI.objective('Pare o veículo.'); break; }
          this.next();
        }
        break;
      }
      case 'getModel': {
        UI.objective(txt(s.text));
        if (Player.vehicle && Player.vehicle.key === s.model && !Player.vehicle.wrecked) { this.ents.got = Player.vehicle; Player.vehicle.tag = 'mission'; this.next(); }
        break;
      }
      case 'destroy': {
        const left = s.cars.filter(id => this.ents[id] && !this.ents[id].dead);
        UI.objective(txt(s.text) + ` <b>(${s.cars.length - left.length}/${s.cars.length})</b>`);
        const v = this.ents[left[0]]; if (v) { UI.targetBar(v.M.name, v.hp / v.maxHp); this.target = v.pos; }
        if (!left.length) { G.slowmo = 1.2; this.next(); }
        break;
      }
      case 'escape': UI.objective(Wanted.level > 0 ? txt(s.text || 'Despiste a <b>polícia</b>.') : ''); this.target = null; if (Wanted.level === 0) this.next(); break;
      case 'survive': st.t -= dt; UI.objective(txt(s.text) + ` <b>${fmtTime(st.t)}</b>`); if (st.t <= 0) this.next(); break;
    }
  }
  markerList() {
    const s = this.s, out = []; if (!s || G.cine) return out;
    const st = this.st;
    if (s.t === 'goto' || s.t === 'deliver') { if (this.target === st.p) out.push({ x: st.p.x, z: st.p.z, color: 0xffd36b }); if (s.with && this.npcs[s.with] && !this.npcs[s.with].hiddenNpc) out.push({ ent: this.npcs[s.with], color: 0x5ad8ff }); }
    if (s.t === 'talk' && st.npc) out.push({ ent: st.npc, color: 0xffd36b });
    if (s.t === 'enter' && this.ents[s.car]) out.push({ ent: this.ents[s.car], color: 0x5ad8ff });
    if ((s.t === 'chase' || s.t === 'follow') && st.v) out.push({ ent: st.v, color: 0xff5a3a });
    if (s.t === 'destroy') for (const id of s.cars) if (this.ents[id] && !this.ents[id].dead) out.push({ ent: this.ents[id], color: 0xff5a3a });
    if (s.t === 'inspect') for (const p of st.pts) if (!p.done) out.push({ x: p.p.x, z: p.p.z, color: 0x7dff9b, small: true });
    if (s.t === 'race' && st.cps[st.k]) { const c = st.cps[st.k]; out.push({ x: c.x, z: c.z, color: 0xd27aff, big: true }); }
    if (s.t === 'kill') for (const e of this.enemies) if (e.group === st.group && !e.ko && e.alive) out.push({ ent: e, color: 0xff3030 });
    return out;
  }
  cleanup(success) {
    Subs.stop(); UI.targetBar(null); UI.timer(null); UI.objective('');
    for (const k in this.npcs) { const n = this.npcs[k]; n.alive = false; n.persist = false; }
    for (const e of this.enemies) { e.persist = false; if (!e.ko) e.alive = false; }
    for (const p of this.pickups) if (!p.collected) Pickups.remove(p);
    for (const k in this.ents) {
      const v = this.ents[k]; if (!Vehicles.list.includes(v)) continue;
      if (v === Player.vehicle) { v.tag = null; v.kind = 'player'; v.ai = null; continue; }
      if (this.def.keepCars && this.def.keepCars.includes(k) && success) { v.tag = null; v.kind = 'parked'; v.ai = null; v.driver = null; v.locked = false; continue; }
      Vehicles.remove(v);
    }
    G.forcedWeather = null; Missions.noPolice = false; Missions.godMode = false; Player.human.group.visible = !Player.vehicle;
  }
}

const Missions = {
  active: null, noPolice: false, godMode: false, completeBusy: false,
  done(id) { return G.profile.done.includes(id); },
  nextMain() { return MAIN.find(m => !this.done(m.id)) || null; },
  available() {
    const out = []; const nm = this.nextMain(); if (nm) out.push(nm);
    for (const s of SIDE) { if (s.once && this.done(s.id)) continue; if (s.req && !this.done(s.req)) continue; out.push(s); }
    return out;
  },
  start(def) {
    if (this.active) return;
    Subs.stop();
    const run = new Run(def); this.active = run; G.profile.lastMission = def.id;
    UI.banner(def.title, def.main ? 'Missão principal' : def.kind || 'Missão secundária');
    SFX.click();
    run.next();
  },
  update(dt) {
    if (this.active) { this.active.update(dt); if (this.active) Markers.set(this.active.markerList()); return; }
    // marcadores de início
    const list = [], pr = Player.ref();
    for (const d of this.available()) {
      const p = loc(d.start); list.push({ x: p.x, z: p.z, color: d.main ? 0xffd36b : d.color || 0x5ad8ff });
      if (!G.cine && !Dialog.active && !Player.dead && dist2D(pr.x, pr.z, p.x, p.z) < (Player.vehicle ? 4.5 : 2.6) && (!Player.vehicle || Math.abs(Player.vehicle.fs) < 3) && !this.cooldown) {
        if (Wanted.level > 0) { if (!this.wantWarn) { UI.note('Despiste a polícia antes de começar uma missão.', 'bad'); this.wantWarn = true; setTimeout(() => this.wantWarn = false, 5000); } continue; }
        this.start(d); break;
      }
    }
    Markers.set(list);
  },
  fail(reason) {
    const R = this.active; if (!R) return;
    this.active = null; R.cleanup(false);
    UI.banner('MISSÃO FALHOU', reason, true); SFX.fail();
    this.cooldown = true; setTimeout(() => this.cooldown = false, 4000);
  },
  abort() { const R = this.active; if (!R) return; this.active = null; R.cleanup(false); },
  restart() {
    const R = this.active; if (!R) return; const def = R.def; this.abort(); Wanted.clear();
    const p = loc(def.start); Player.place(p.x + 3, p.z + 1, 0); this.start(def);
  },
  complete() {
    const R = this.active; if (!R) return; const def = R.def;
    this.active = null; R.cleanup(true);
    const rw = typeof def.reward === 'function' ? def.reward(R) : (def.reward || {});
    const money = (rw.money || 0) + (R.reward || 0);
    if (money) Stats.addMoney(money);
    if (rw.xp) Stats.addXP(rw.xp); if (rw.rep) G.profile.rep += rw.rep;
    if (!def.repeat && !G.profile.done.includes(def.id)) G.profile.done.push(def.id);
    if (def.onDone) def.onDone(R);
    if (def.ending) return;
    UI.banner(def.repeat ? 'TRABALHO CONCLUÍDO' : 'MISSÃO CONCLUÍDA', money ? `+${fmtMoney(money)}` + (rw.xp ? `  •  +${rw.xp} XP` : '') : '');
    SFX.success();
    this.cooldown = true; setTimeout(() => this.cooldown = false, 3000);
    const nm = this.nextMain();
    if (def.main && nm) setTimeout(() => UI.note(`📍 Nova missão disponível: <b>${nm.title}</b> (marcador amarelo no mapa)`, 'info'), 2500);
    const newSide = SIDE.filter(s => s.req === def.id);
    for (const s of newSide) setTimeout(() => UI.note(`📍 Desbloqueado: <b>${s.title}</b>`, 'info'), 4000);
    saveGame(true);
  }
};

/* ---------- Atalhos para escrever missões ---------- */
const D = (lines, choices, extra) => Object.assign({ t: 'dialog', lines, choices }, extra || {});
const PH = (lines, choices) => ({ t: 'dialog', lines, choices, phone: true });
const F = (fn) => ({ t: 'func', fn });
const IFF = (cond, step) => Object.assign({}, step, { if: cond });
const flag = (k) => () => !!G.profile.flags[k];
const nflag = (k) => () => !G.profile.flags[k];
function setStorm() { G.forcedWeather = 'tempestade'; G.cloud = 1; G.rain = 1; G.time = 22; }

/* ---------- HISTÓRIA PRINCIPAL (15 missões) ---------- */
const MAIN = [
  {
    id: 'm1', main: true, title: 'De Volta às Ruas', start: 'presidio', desc: 'Cinco anos depois, as portas do presídio se abrem.', reward: { money: 500, xp: 100, rep: 5 },
    steps: [
      F(() => { G.time = 7.2; G.weather = 'limpo'; G.cloud = 0; G.rain = 0; }),
      { t: 'cutscene', shots: [
        { from: [-330, 40, -300], look: [-360, 0, -360], to: [-345, 25, -315], dur: 4, title: 'PORTO CELESTE', text: 'Cinco anos atrás, {nomeCompleto} foi preso por um roubo que não planejou.' },
        { from: [-352, 3, -318], look: [-360, 2, -330], to: [-356, 2.2, -322], dur: 3.5, text: 'Hoje, as portas do Presídio Estadual se abrem.' }
      ] },
      { t: 'func', fn: (R) => { R.spawn({ npcs: [{ char: 'dente', at: [-356, -322], h: Math.PI }], cars: [{ id: 'carDente', model: 'sedan', color: '#6b8e23', at: [-345, -316], h: Math.PI / 2, free: true }] }); } },
      D([
        ['dente', 'Olha ele aí! Cinco anos, irmão. CINCO ANOS! Achei que tu ia sair de lá de bengala.'],
        ['leo', 'Dente. Pensei que ninguém viria.'],
        ['dente', 'E deixar meu parceiro pegar ônibus? Nunca. A Marina tá te esperando na oficina.'],
        ['leo', 'Como ela está?'],
        ['dente', 'Firme. Mas a coisa tá feia, {nome}. Ela mesma te conta. Pega a direção, eu tô sem carteira... de novo.']
      ]),
      { t: 'enter', car: 'carDente', passenger: 'dente', text: 'Entre no <b>carro do Dente</b> (aproxime-se e aperte <b>E</b>).' },
      { t: 'goto', at: 'garagem', r: 8, car: 'carDente', text: 'Dirija até a <b>Oficina Vargas</b> (siga a linha do GPS no mini-mapa).', subs: [
        ['dente', 'A cidade mudou. O Valente tá construindo prédio em tudo que é canto.'],
        ['leo', 'Valente... o empresário?'],
        ['dente', 'Esse mesmo. Vai sair candidato a prefeito. Diz que vai "limpar" Porto Celeste.'],
        ['dente', 'Dica de amigo: W acelera, S freia e dá ré, Espaço puxa o freio de mão.'],
        ['dente', 'E se a polícia aparecer, some da vista deles até as estrelas sumirem.']
      ] },
      F((R) => { const v = R.ents.carDente; if (Player.vehicle === v) Player.exitVehicle(true); const d = R.npcs.dente; d.hiddenNpc = false; d.human.group.visible = true; d.pos.set(Player.pos.x + 1.5, 0.2, Player.pos.z + 1); R.spawn({ npcs: [{ char: 'marina', at: [-203, 106], h: Math.PI }] }); }),
      D([
        ['marina', '{nome}!'],
        ['marina', 'Você tá mais magro... e mais velho.'],
        ['leo', 'E você tá a cara do pai.'],
        ['marina', 'Não brinca. Escuta... eu fiz besteira. Peguei dinheiro com o Tio Bento pra manter a oficina aberta.'],
        ['marina', 'Cinquenta mil. Com os juros, virou uma bola de neve. Se eu não pagar, ele fica com a oficina.'],
        ['leo', 'Então a gente paga.'],
        ['dente', 'Com que dinheiro, irmão? Tu acabou de sair do xilindró.'],
        ['leo', 'Vou dar um jeito. Sempre dou.'],
        ['marina', 'É exatamente isso que me preocupa.'],
        ['narr', 'Dica: a Oficina Vargas é sua casa. Aperte E na porta para salvar, e entre com um carro no pátio para guardá-lo ou melhorá-lo.']
      ])
    ]
  },
  {
    id: 'm2', main: true, title: 'Juros Altos', start: 'bar', desc: 'Tio Bento quer o dinheiro dele.', reward: { money: 1500, xp: 150, rep: 10 },
    steps: [
      F((R) => R.spawn({ npcs: [{ char: 'bento', at: [-320, -145.5], h: Math.PI }, { id: 'cap1', char: 'capanga', at: [-324, -146], h: Math.PI }, { id: 'cap2', char: 'capanga', at: [-316, -146], h: Math.PI }] })),
      D([
        ['bento', 'Ora, ora. O filho do Raul Vargas. Saiu da gaiola, passarinho?'],
        ['leo', 'Vim falar da dívida da Marina.'],
        ['bento', 'Dívida da FAMÍLIA, meu jovem. Cinquenta mil, e subindo.'],
        ['bento', 'Mas eu sou um homem razoável. Tenho três clientes atrasados. Cobre pra mim e eu congelo os juros da sua irmã.'],
        ['leo', 'Só isso?'],
        ['bento', 'Só isso. E não volte de mãos vazias.']
      ]),
      { t: 'goto', at: [-120, -150], r: 4, text: 'Cobre o primeiro devedor: <b>Gaspar</b>, no centro.', spawn: { npcs: [{ id: 'gaspar', char: 'devedor', at: [-120, -150.5], h: Math.PI }] } },
      D([['devedor', 'Eu sei, eu sei! Toma, tá aqui. Tudo certinho. Fala pro Bento que eu não quero confusão.'], ['leo', 'Viu? Não doeu nada.']]),
      { t: 'goto', at: [-280, 10], r: 5, text: 'Cobre o segundo devedor: <b>Robson Ligeiro</b>, no bairro residencial.', spawn: { npcs: [{ id: 'robson', char: 'fujao', at: [-280, 10.5], h: Math.PI }], cars: [{ id: 'carRobson', model: 'muscle', color: '#ff006e', at: [-262, 4], h: Math.PI / 2 }] } },
      D([['fujao', 'Bento te mandou? Ha! Então vem buscar, ex-presidiário!']]),
      F((R) => { const n = R.npcs.robson; n.hiddenNpc = true; n.human.group.visible = false; const v = R.ents.carRobson; v.driver = 'mission'; }),
      { t: 'chase', car: 'carRobson', stopAt: 0.45, max: 21, label: 'Carro do Robson', text: 'O <b>Robson</b> está fugindo! Bata no carro dele até ele parar.', spawn: { cars: [{ id: 'carLeo2', model: 'compacto', at: [-300, 4], h: Math.PI / 2, free: true }] } },
      F((R) => { const v = R.ents.carRobson, n = R.npcs.robson; n.hiddenNpc = false; n.human.group.visible = true; n.pos.set(v.pos.x - Math.cos(v.heading) * 2.3, groundY(v.pos.x, v.pos.z), v.pos.z + Math.sin(v.heading) * 2.3); n.storyAnim = { hands: true }; }),
      { t: 'talk', npc: 'robson', text: 'Fale com o <b>Robson</b>.' },
      D([['fujao', 'Tá bom, tá bom! Leva essa grana e me deixa em paz! Você é louco!'], ['leo', 'Me chamam de muita coisa.']]),
      { t: 'goto', at: [-40, -150], r: 4, text: 'Cobre o último devedor: <b>Seu Arlindo</b>, da banca de frutas.', spawn: { npcs: [{ char: 'arlindo', at: [-40, -150.5], h: Math.PI }] } },
      D([
        ['arlindo', 'Moço... eu não tenho. O Bento triplicou a dívida da minha banca.'],
        ['arlindo', 'Se o senhor levar o que eu tenho no bolso, minha neta não come essa semana.']
      ], [
        { text: 'Pegar o dinheiro mesmo assim. Negócios são negócios.', karma: -1, flags: { m2_took: true } },
        { text: 'Guarde seu dinheiro. Eu pago essa parte do meu bolso. (-$300)', karma: 1, flags: { m2_paid: true }, fn: () => Stats.addMoney(-Math.min(300, G.profile.money)) }
      ]),
      (R) => D(G.profile.flags.m2_paid ? [['arlindo', 'Deus te pague, meu filho. Porto Celeste ainda tem gente boa.']] : [['arlindo', '...Leva. Leva tudo. Igualzinho a eles.']]),
      { t: 'goto', at: 'bar', r: 4, text: 'Volte ao <b>Bar do Bento</b>.' },
      (R) => D([
        G.profile.flags.m2_took ? ['bento', 'Assim que eu gosto! Você tem o sangue do seu pai, Vargas.'] : ['bento', 'Pagou a parte do velho do próprio bolso? Coração mole não dura nessa cidade, Vargas.'],
        ['bento', 'Os juros da Marina estão congelados. Por enquanto.'],
        ['bento', 'E vá ver o Dente. Ele anda metido em corridas no Posto Estrela, perto da Zona Norte.']
      ])
    ]
  },
  {
    id: 'm3', main: true, title: 'Corrida Clandestina', start: 'posto2', desc: 'Dinheiro rápido no asfalto.', reward: { money: 2000, xp: 150, rep: 10 },
    steps: [
      F((R) => R.spawn({ npcs: [{ char: 'dente', at: [196, -298], h: 0 }, { char: 'nina', at: [204, -298], h: 0 }], cars: [{ id: 'trovao', model: 'muscle', color: '#f4a261', at: [186, -316], h: Math.PI / 2, free: true }] })),
      D([
        ['dente', '{nome}! Essa é a Nina Turbo, a rainha do asfalto de Porto Celeste.'],
        ['nina', 'Então esse é o famoso Vargas. Dizem que você dirigia como ninguém antes de ir em cana.'],
        ['leo', 'Dizem muita coisa.'],
        ['nina', 'A aposta é dois mil. Passe por todos os pontos de controle antes do tempo acabar e o prêmio é seu.'],
        ['dente', 'Pega o meu Trovão V8. Ele é mais rápido do que parece. Só não amassa, por favor.']
      ]),
      { t: 'enter', car: 'trovao', text: 'Entre no <b>Trovão V8</b>.' },
      { t: 'race', time: 88, cps: [[240, -320], [320, -320], [320, -160], [160, -160], [160, 0], [0, 0], [0, -160], [0, -240], [160, -240], [200, -244]], text: 'Corrida! Passe pelos <b>pontos de controle</b> roxos.', timeFail: 'Você perdeu a corrida.' },
      F((R) => { if (Player.vehicle) Player.exitVehicle(true); R.npcs.dente.pos.set(Player.pos.x + 2, 0, Player.pos.z + 1); R.npcs.nina.pos.set(Player.pos.x - 2, 0, Player.pos.z + 1); }),
      D([['nina', 'Nada mal pra um ex-presidiário. Tá aqui os dois mil.'], ['nina', 'Quando quiser revanche, me procura. Tenho outros circuitos pela cidade.'], ['dente', 'Eu falei! O Vargas voltou!']])
    ]
  },
  {
    id: 'm4', main: true, title: 'Encomenda Especial', start: 'bar', desc: 'Um carro de luxo na porta do homem mais poderoso da cidade.', reward: { money: 4000, xp: 200, rep: 15 },
    steps: [
      F((R) => R.spawn({ npcs: [{ char: 'bento', at: [-320, -145.5], h: Math.PI }] })),
      D([
        ['bento', 'Tenho um cliente exigente. Ele quer um Fúria GT. Tem um no estacionamento da Torre Valente.'],
        ['leo', 'Roubar um carro na porta do homem mais poderoso da cidade?'],
        ['bento', 'Por isso eu pago bem. Leve até o Armazém 7, no porto. Sem arranhões.']
      ]),
      { t: 'goto', at: 'valentePark', r: 14, text: 'Vá até o <b>estacionamento da Torre Valente</b>.', spawn: { cars: [{ id: 'furia', model: 'esportivo', color: '#c1121f', at: [36.5, -61], h: 0 }] } },
      { t: 'enter', car: 'furia', text: 'Roube o <b>Fúria GT</b> vermelho.' },
      F(() => { Wanted.set(2); UI.note('🚨 O alarme disparou!', 'bad'); }),
      { t: 'escape', text: 'O alarme disparou! <b>Despiste a polícia</b>.' },
      { t: 'deliver', car: 'furia', at: 'armazem', r: 7, minHp: 0.45, text: 'Entregue o <b>Fúria GT</b> no <b>Armazém 7</b>, no porto. Cuidado com a lataria!' },
      F((R) => { if (Player.vehicle) Player.exitVehicle(true); R.spawn({ npcs: [{ char: 'vicente', at: [40, 362], h: Math.PI }, { id: 'g1', char: 'capanga', at: [36, 364], h: Math.PI }, { id: 'g2', char: 'capanga', at: [44, 364], h: Math.PI }] }); }),
      D([
        ['vicente', 'Pontual. O Bento disse que você era bom.'],
        ['leo', 'E você é...?'],
        ['vicente', 'Vicente Calado. Eu trabalho para gente que não gosta de perguntas.'],
        ['vicente', 'A Maré tem os olhos no porto inteiro, Vargas. E agora tem os olhos em você.'],
        ['vicente', 'Se quiser ganhar dinheiro de verdade, me procure. E leve isso. As ruas não são mais as mesmas.'],
        ['narr', 'Você recebeu uma PISTOLA com 60 balas. Aperte Q para trocar de arma e clique para atirar.'],
        ['leo', '(A Maré... O caminhão que me fizeram roubar cinco anos atrás também era da Maré.)']
      ]),
      F(() => { const w = G.profile.weapons.pistola; w.owned = true; w.ammo += 60; Player.weapon = 'pistola'; })
    ]
  },
  {
    id: 'm5', main: true, title: 'A Detetive', start: 'oficina', desc: 'Alguém andou fazendo perguntas sobre você.', reward: { money: 2500, xp: 200, rep: 10 },
    steps: [
      F((R) => R.spawn({ npcs: [{ char: 'helena', at: [-214, 94], h: 0 }, { char: 'marina', at: [-206, 95], h: 0 }] })),
      D([
        ['helena', '{nomeCompleto}. Detetive Helena Rocha, Divisão de Crime Organizado.'],
        ['leo', 'Eu já tô de saída, detetive. Não fiz nada.'],
        ['helena', 'Um Fúria GT do estacionamento do Valente, entregue no Armazém 7. Quer que eu continue?'],
        ['marina', '{nome}... do que ela está falando?'],
        ['helena', 'Eu não quero você. Eu quero a Maré. E a Maré confia em gente como você.'],
        ['helena', 'Seja meus olhos lá dentro. Em troca, eu esqueço o carro... e seguro o Bento longe da sua irmã.']
      ], [
        { text: 'Fechado. Mas do meu jeito.', karma: 1, flags: { informante: true } },
        { text: 'Eu não sou dedo-duro. Arranja outro.', karma: -1, flags: { informante: false } }
      ]),
      (R) => D(G.profile.flags.informante ? [['helena', 'Sabia que você era esperto. Comece pelo porto: dizem que tem contêineres da Maré com documentação falsa.']] : [['helena', 'Pense bem, Vargas. Quando a maré subir, você vai precisar de um bote.'], ['helena', 'Mesmo assim, vá até o porto e veja com seus próprios olhos o que eles fazem.']]),
      { t: 'inspect', text: 'Investigue as atividades da Maré no <b>porto</b>.', points: [
        { at: [-40, 330], label: 'Examinar o lacre do contêiner', text: 'Um lacre com o desenho de uma onda: a marca da Maré. O mesmo símbolo do caminhão de cinco anos atrás.' },
        { at: [100, 330], label: 'Ler o manifesto de carga', text: 'Manifesto: "peças automotivas". Mas as caixas abertas têm armas e maços de dinheiro.' },
        { at: [200, 404], label: 'Observar o barco', text: 'Um barco descarregando no escuro. Na lateral do casco: "GRUPO VALENTE LOGÍSTICA".' }
      ] },
      { t: 'kill', group: 'p5', text: 'Você foi visto! Derrube os <b>capangas da Maré</b>.', spawn: { enemies: [{ group: 'p5', look: 'mare', at: [215, 398], n: 3, spread: 5, alerted: true }] } },
      (R) => PH(G.profile.flags.informante ? [['helena', 'Grupo Valente Logística? Isso é grande, {nome}. Muito grande. Fique quieto por enquanto.']] : [['leo', '(Valente Logística... O "salvador" da cidade metido com a Maré?)']])
    ]
  },
  {
    id: 'm6', main: true, title: 'Carga Noturna', start: 'armazemFrente', desc: 'Vicente tem um trabalho de escolta.', reward: { money: 5000, xp: 250, rep: 15 }, protect: ['caminhao'],
    steps: [
      F((R) => R.spawn({ npcs: [{ char: 'vicente', at: [40, 333], h: Math.PI }], cars: [{ id: 'caminhao', model: 'caminhao', at: [104, 396], h: -Math.PI / 2, invuln: false, hp: 3500 }, { id: 'carM6', model: 'sedan', color: '#2c3e50', at: [20, 324], h: Math.PI / 2, free: true }] })),
      D([
        ['vicente', 'Tenho um caminhão saindo com carga especial. Os Corvos andam de olho nas nossas entregas.'],
        ['vicente', 'Siga o caminhão de longe até o depósito na Zona Oeste. Se os Corvos aparecerem, você resolve.'],
        ['leo', 'E se eu recusar?'],
        ['vicente', 'Ninguém recusa a Maré duas vezes, Vargas.']
      ]),
      { t: 'goto', car: true, at: [40, 324], r: 60, text: 'Pegue o <b>carro</b> e prepare-se para seguir o caminhão.' },
      { t: 'follow', car: 'caminhao', dest: [-270, 240], far: 110, text: 'Siga o <b>caminhão</b> da Maré até o depósito.', max: 13 },
      { t: 'kill', group: 'c6', text: 'Emboscada dos <b>Corvos</b>! Proteja o caminhão.', spawn: { enemies: [{ group: 'c6', look: 'corvos', at: [-250, 232], n: 3, spread: 6, alerted: true }, { group: 'c6', look: 'corvos', at: [-290, 246], n: 3, spread: 5, alerted: true }] } },
      PH([['vicente', 'Bom trabalho. Você acabou de começar uma guerra com os Corvos, sabia?'], ['leo', 'Eles começaram.']])
    ]
  },
  {
    id: 'm7', main: true, title: 'Fogo Cruzado', start: 'parque', desc: 'Os Corvos querem vingança.', reward: { money: 3000, xp: 250, rep: 15 }, tense: true,
    steps: [
      F((R) => R.spawn({ npcs: [{ char: 'dente', at: [-200, -52], h: Math.PI }], cars: [{ id: 'carM7', model: 'muscle', color: '#264653', at: [-190, -76], h: Math.PI / 2, free: true }] })),
      D([['dente', '{nome}! A Marina me ligou, os Corvos estão cercando a oficina!'], ['dente', 'Pega o carro! Vai, vai, VAI!']]),
      { t: 'goto', at: 'garagem', r: 18, time: 85, text: 'Corra para a <b>Oficina Vargas</b>!' },
      { t: 'kill', group: 'c7', text: 'Derrube os <b>Corvos</b> que atacam a oficina.', spawn: { enemies: [{ group: 'c7', look: 'corvos', at: [-200, 100], n: 4, spread: 7, alerted: true }, { group: 'c7', look: 'corvos', at: [-185, 86], n: 2, spread: 3, alerted: true }], npcs: [{ char: 'marina', at: [-200, 114], h: Math.PI }] } },
      { t: 'chase', car: 'lider', label: 'Chefe dos Corvos', max: 25, text: 'O <b>chefe dos Corvos</b> está fugindo! Destrua o carro dele.', spawn: { cars: [{ id: 'lider', model: 'muscle', color: '#3a0a0a', at: [-170, 84], h: Math.PI / 2, hp: 800 }] } },
      { t: 'goto', at: 'garagem', r: 8, text: 'Volte para ver a <b>Marina</b>.' },
      D([
        ['marina', 'Eles queriam saber onde você estava. Disseram que você mexeu com quem não devia.'],
        ['leo', 'Acabou, Marina. Ninguém mais encosta em você.'],
        ['marina', 'Você disse isso cinco anos atrás também. E depois foi preso.']
      ])
    ]
  },
  {
    id: 'm8', main: true, title: 'Cicatrizes', start: 'oficina', desc: 'Marina encontrou algo nas coisas do pai.', reward: { money: 1000, xp: 300, rep: 10 },
    steps: [
      F((R) => R.spawn({ npcs: [{ char: 'marina', at: [-206, 95], h: 0 }] })),
      D([
        ['marina', 'Achei isso nas coisas do pai. Ele guardava tudo.'],
        ['marina', 'É uma cópia do relatório do roubo do caminhão. Aquele de cinco anos atrás. Tem anotações à mão.'],
        ['leo', 'O pai morreu um ano antes disso, Marina.'],
        ['marina', 'Então quem escreveu "o garoto foi entregue" na margem, {nome}?']
      ]),
      { t: 'inspect', text: 'Investigue o local do antigo roubo, perto do <b>Posto Estrela</b> da Zona Sul.', points: [
        { at: [-130, 170], label: 'Examinar o asfalto', text: 'Marcas antigas de frenagem e um poste ainda torto. Foi aqui que o caminhão parou naquela noite.' },
        { at: [-100, 230], label: 'Falar com o dono da loja', text: 'O dono da loja guardou a gravação da câmera de segurança. "Ninguém nunca veio buscar", ele diz.' },
        { at: [-150, 200], label: 'Assistir à gravação', text: 'Na gravação: um homem de boné vermelho fala ao telefone minutos antes da polícia chegar. É o Dente.' }
      ] },
      { t: 'goto', at: [-200, -47], r: 4, text: 'Encontre o <b>Dente</b> no Parque Central.', spawn: { npcs: [{ char: 'dente', at: [-200, -52], h: Math.PI }] } },
      D([
        ['leo', 'Cinco anos, Dente. Você estava lá. Você chamou a polícia.'],
        ['dente', '{nome}... eu... eu devia dinheiro pra Maré. Eles iam me matar.'],
        ['dente', 'Me deram uma saída: entregar o caminhão errado. E você junto. Eu juro que achei que você ia pegar um ano, no máximo.'],
        ['leo', 'Você me buscou na porta da cadeia sorrindo.'],
        ['dente', 'Porque eu passei cinco anos tentando pagar essa conta! Faz o que tu quiser comigo. Eu mereço.']
      ], [
        { text: 'Você vai viver. E vai me ajudar a derrubar a Maré.', karma: 1, flags: { dente_spared: true } },
        { text: 'Entregar o Dente para o Tio Bento. Ele que pague a dívida.', karma: -2, flags: { dente_spared: false, dente_given: true } }
      ]),
      (R) => D(G.profile.flags.dente_spared ? [['dente', 'Obrigado, irmão. Eu não vou te decepcionar de novo. Juro.'], ['dente', 'Tem mais uma coisa... quem me procurou naquela noite não foi o Vicente. Foi alguém de cima. Nunca vi o rosto.']] : [['narr', 'Dois capangas do Bento chegam e levam o Dente pelo braço.'], ['dente', '{nome}... me perdoa...'], ['leo', 'Tarde demais.']])
    ]
  },
  {
    id: 'm9', main: true, title: 'Linha Direta', start: 'parque', desc: 'Helena precisa de ouvidos dentro da Maré.', reward: { money: 4000, xp: 300, rep: 15 },
    steps: [
      F((R) => R.spawn({ npcs: [{ char: 'helena', at: [-198, -52], h: Math.PI }], cars: [
        { id: 'alvo1', model: 'suv', color: '#0f3057', at: [275, 38], h: 0, locked: true },
        { id: 'alvo2', model: 'suv', color: '#0f3057', at: [270, -166.5], h: Math.PI / 2, locked: true },
        { id: 'alvo3', model: 'suv', color: '#0f3057', at: [-300, -153.4], h: -Math.PI / 2, locked: true }
      ] })),
      (R) => D([
        G.profile.flags.informante ? ['helena', 'Bom te ver inteiro, {nome}. Tenho um trabalho delicado.'] : ['helena', 'Você recusou meu acordo. Mas a Maré vai te descartar assim que não precisar mais de você.'],
        ['helena', 'Três carros da Maré estão estacionados pela cidade. Coloque estes grampos neles.'],
        ['helena', 'Rápido e discreto, antes dos donos voltarem. Eu só contei sobre isso para pouquíssimas pessoas.']
      ]),
      { t: 'inspect', time: 190, text: 'Coloque os <b>grampos</b> nos carros da Maré.', points: [
        { at: [277, 38], label: 'Instalar grampo', text: 'Grampo instalado no primeiro carro.' },
        { at: [270, -164], label: 'Instalar grampo', text: 'Grampo instalado no segundo carro.' },
        { at: [-300, -151], label: 'Instalar grampo', text: 'Grampo instalado no terceiro carro.' }
      ] },
      PH([['radio', 'Atenção todas as unidades: suspeito mexendo em veículos na Zona Oeste. Descrição bate com {nomeCompleto}. Abordagem autorizada.'], ['leo', 'Alguém me entregou!']]),
      { t: 'escape', stars: 3, text: 'Alguém te entregou! <b>Despiste a polícia</b>.' },
      PH([['helena', 'Isso era sigiloso. Só três pessoas sabiam dessa operação.'], ['helena', 'Tem um rato na delegacia, {nome}. E eu vou descobrir quem é.'], ['narr', 'A SUBMETRALHADORA agora está à venda no Arsenal Celeste.']])
    ]
  },
  {
    id: 'm10', main: true, title: 'O Delegado', start: 'delegacia', desc: 'Siga o dinheiro. Siga o delegado.', reward: { money: 3500, xp: 300, rep: 15 },
    steps: [
      PH([['helena', 'Você está na frente da delegacia? Ótimo. O Delegado Fontes vai sair agora.'], ['helena', 'Ele era o único, além de mim, que sabia dos grampos. Siga o carro dele. E não deixe ele te ver.']]),
      { t: 'goto', car: true, at: 'delegacia', r: 40, text: 'Pegue um <b>carro</b> para seguir o delegado.', spawn: { cars: [{ id: 'fontesCar', model: 'sedan', color: '#3a3a2a', at: [100, -244], h: -Math.PI / 2 }, { id: 'carM10', model: 'compacto', at: [140, -244], h: -Math.PI / 2, free: true }] } },
      { t: 'follow', car: 'fontesCar', dest: [-200, -76], far: 110, near: 7, text: 'Siga o <b>carro do Delegado Fontes</b> sem chegar perto demais.', max: 13 },
      F((R) => { R.ents.fontesCar.ai.mode = 'idle'; R.spawn({ npcs: [{ char: 'fontes', at: [-204, -30], h: Math.PI / 2 }, { char: 'vicente', at: [-197, -30], h: -Math.PI / 2 }] }); }),
      { t: 'inspect', text: 'Esconda-se nos arbustos e <b>fotografe o encontro</b>.', points: [{ at: [-186, -18], label: 'Fotografar o encontro', text: 'Clique. Delegado Fontes e Vicente Calado, juntos, à luz do dia.' }] },
      D([
        ['vicente', 'O Barqueiro está irritado, Fontes. Os grampos quase nos pegaram.'],
        ['fontes', 'Eu resolvi. A Rocha não sabe de nada... ainda.'],
        ['vicente', 'E o Vargas?'],
        ['fontes', 'Deixa o garoto fazer o serviço sujo. Depois a gente arquiva ele de novo, como da primeira vez.'],
        ['vicente', 'Ei... tem alguém ali nos arbustos!']
      ]),
      { t: 'escape', stars: 2, text: 'Você foi descoberto! <b>Fuja e despiste a polícia</b>.', spawn: { enemies: [{ group: 'e10', look: 'mare', at: [-195, -22], n: 3, spread: 4, alerted: true }] } },
      PH([['helena', 'Fontes... trabalhando para o Barqueiro. Eu confiei nele por dez anos.'], ['helena', 'Guarde essa foto como se fosse a sua vida, {nome}. Porque é.']])
    ]
  },
  {
    id: 'm11', main: true, title: 'O Cofre do Porto', start: 'armazemFrente', desc: 'O maior roubo da sua vida.', reward: { money: 6000, xp: 350, rep: 25 }, tense: true,
    steps: [
      F((R) => R.spawn({ npcs: [{ char: 'vicente', at: [40, 333], h: Math.PI }], cars: [{ id: 'carM11', model: 'suv', color: '#111', at: [20, 324], h: Math.PI / 2, free: true, hp: 2400 }] })),
      D([
        ['vicente', 'O Barqueiro quer um favor especial. O carro-forte do Banco Celeste leva o dinheiro do porto toda semana.'],
        ['vicente', 'Pare o carro-forte, pegue os malotes e traga pra cá.'],
        ['leo', 'Esse dinheiro não é do Valente? Por que o Barqueiro quer roubar o próprio porto?'],
        ['vicente', 'Você faz perguntas demais, Vargas. Isso costuma encurtar a vida das pessoas.']
      ]),
      { t: 'chase', car: 'forte', stopAt: 0.4, max: 19, label: 'Carro-Forte', text: 'Intercepte o <b>carro-forte</b> na avenida do porto e bata até ele parar.', spawn: { cars: [{ id: 'forte', model: 'blindado', at: [-150, 404], h: Math.PI / 2, hp: 1800 }] } },
      F(() => { Wanted.set(4); UI.note('🚨 Os guardas acionaram o alarme!', 'bad'); }),
      { t: 'collect', kind: 'bag', carOk: true, items: (R) => { const v = R.ents.forte; return [[v.pos.x + 3, v.pos.z + 2], [v.pos.x - 3, v.pos.z - 2], [v.pos.x + 1, v.pos.z - 4]]; }, text: 'Pegue os <b>malotes</b> de dinheiro.' },
      { t: 'escape', text: 'Despiste a <b>polícia</b> com o dinheiro.' },
      { t: 'goto', at: 'armazem', r: 7, text: 'Leve os malotes para o <b>Armazém 7</b>.', spawn: { npcs: [{ char: 'vicente', id: 'vic2', at: [40, 362], h: Math.PI }] } },
      D([['vicente', 'Três malotes. Deixa eu contar...']], [
        { text: 'Entregar tudo para a Maré.', flags: { m11_trust: true } },
        { text: 'Esconder um malote para a Marina pagar o Bento. (+$15.000)', karma: -1, flags: { m11_skim: true }, fn: () => Stats.addMoney(15000) }
      ]),
      (R) => D(G.profile.flags.m11_skim ? [['vicente', '...Hm. Achei que seriam quatro. Deve ser coisa da minha cabeça.']] : [['vicente', 'Tudo certo. O Barqueiro vai gostar de você, Vargas.']])
    ]
  },
  {
    id: 'm12', main: true, title: 'A Queda de Vicente', start: 'armazemFrente', desc: 'Vicente quer conversar. Sozinho.', reward: { money: 5000, xp: 350, rep: 20 }, tense: true,
    steps: [
      { t: 'goto', at: 'armazem', r: 6, onFoot: true, text: 'Entre no <b>Armazém 7</b>.', spawn: { npcs: [{ char: 'vicente', at: [40, 368], h: Math.PI }], cars: [{ id: 'vicCar', model: 'suv', color: '#0f3057', at: [52, 376], h: Math.PI, hp: 1600 }] } },
      (R) => D([
        ['vicente', 'Alguém anda falando com a polícia, Vargas. E você é o único novo aqui.'],
        G.profile.flags.informante ? ['vicente', 'A Rocha te visita muito, não é? Achou que a gente não ia perceber?'] : (G.profile.flags.m11_skim ? ['vicente', 'E sumiu um malote. Coincidência?'] : ['vicente', 'Não importa se foi você. Alguém tem que pagar.']),
        ['vicente', 'Matem ele.']
      ]),
      { t: 'kill', group: 'e12', text: 'É uma <b>emboscada</b>! Derrube os capangas.', spawn: { enemies: [{ group: 'e12', look: 'mare', at: [30, 372], n: 3, spread: 4, alerted: true, hp: 110 }, { group: 'e12', look: 'mare', at: [55, 355], n: 3, spread: 4, alerted: true, hp: 110 }] } },
      F((R) => { const n = R.npcs.vicente; n.hiddenNpc = true; n.human.group.visible = false; const v = R.ents.vicCar; v.pos.set(40, 0.2, 352); v.heading = Math.PI; }),
      { t: 'chase', car: 'vicCar', stopAt: 0.3, max: 25, label: 'Vicente Calado', text: 'O <b>Vicente</b> está fugindo! Pare o carro dele.' },
      F((R) => { const v = R.ents.vicCar, n = R.npcs.vicente; n.hiddenNpc = false; n.human.group.visible = true; n.pos.set(v.pos.x - Math.cos(v.heading) * 2.3, 0.2, v.pos.z + Math.sin(v.heading) * 2.3); n.storyAnim = { hands: true }; }),
      { t: 'talk', npc: 'vicente', text: 'Confronte o <b>Vicente</b>.' },
      D([
        ['vicente', 'Você não entende... Você não tem ideia de com quem está mexendo!'],
        ['leo', 'Então me diz. Quem é o Barqueiro?'],
        ['vicente', 'Valente. Augusto Valente! Ele compra a polícia, o porto, os jornais... e vai comprar a eleição.'],
        ['vicente', 'O livro-caixa da Maré, com todos os nomes, fica no cofre da Torre Valente.'],
        ['vicente', 'E agora ele vai atrás da sua irmã. Você matou a galinha dos ovos de ouro, Vargas.']
      ], [
        { text: 'Entregar o Vicente para a Detetive Helena.', karma: 1, flags: { vicente_preso: true } },
        { text: 'Deixar o Vicente fugir. Ele já falou o que eu precisava.', karma: -1, flags: { vicente_livre: true } }
      ]),
      (R) => G.profile.flags.vicente_preso ? PH([['helena', 'Vicente Calado sob custódia. Você fez a coisa certa, {nome}.'], ['helena', 'Agora tome cuidado. Quando o Valente souber, ele vai reagir.']]) : D([['vicente', 'Você vai se arrepender de ter me deixado vivo.'], ['narr', 'Vicente some entre os contêineres.']])
    ]
  },
  {
    id: 'm13', main: true, title: 'Sequestro', start: 'oficina', desc: 'A oficina está silenciosa demais.', reward: { money: 3000, xp: 400, rep: 20 }, tense: true,
    steps: [
      (R) => G.profile.flags.dente_spared ? F((R2) => R2.spawn({ npcs: [{ char: 'dente', at: [-206, 95], h: 0, anim: { hands: false } }] })) : null,
      (R) => G.profile.flags.dente_spared ? D([['dente', '{nome}! Levaram ela! Os homens do Valente levaram a Marina!'], ['dente', 'Eu tentei segurar, juro que tentei...']]) : D([['narr', 'A porta da oficina está arrombada. Ferramentas pelo chão. Nem sinal da Marina.']]),
      PH([['valente', 'Senhor Vargas. Augusto Valente. Que prazer finalmente falar com você.'], ['valente', 'Tenho algo seu. Você tem algo meu: tudo o que o Vicente contou.'], ['valente', 'Venha ao Ferro-Velho dos Corvos. Os Corvos agora trabalham para mim. Tudo em Porto Celeste trabalha para mim.']]),
      { t: 'goto', at: 'corvos', r: 14, time: 130, text: 'Vá ao <b>Ferro-Velho dos Corvos</b> e resgate a Marina!' },
      { t: 'kill', group: 'e13', text: 'Derrube os <b>capangas</b> no ferro-velho.', spawn: { enemies: [{ group: 'e13', look: 'corvos', at: [110, 270], n: 4, spread: 6, aggro: 40 }, { group: 'e13', look: 'valente', at: [130, 290], n: 4, spread: 6, aggro: 40, hp: 120 }], npcs: [{ char: 'marina', at: [120, 295], h: Math.PI, anim: { hands: true } }] } },
      { t: 'talk', npc: 'marina', text: 'Liberte a <b>Marina</b>.' },
      F((R) => { R.npcs.marina.storyAnim = {}; }),
      D([['marina', 'Eu sabia que você vinha.'], ['leo', 'Sempre.'], ['marina', 'Eu... eu tô sangrando, {nome}. Me tira daqui.']]),
      { t: 'goto', at: 'hospital', r: 9, car: true, with: 'marina', time: 150, text: 'Leve a <b>Marina</b> ao <b>Hospital</b>! Cuidado com os carros do Valente.', spawn: { cars: [{ id: 'cac1', model: 'suv', color: '#111', at: [100, 244], h: -Math.PI / 2, ai: { mode: 'hunt', max: 30 }, hp: 900 }, { id: 'cac2', model: 'suv', color: '#111', at: [150, 236], h: -Math.PI / 2, ai: { mode: 'hunt', max: 28 }, hp: 900 }, { id: 'carM13', model: 'sedan', at: [124, 244], h: Math.PI / 2, free: true }] } },
      F((R) => { const n = R.npcs.marina; n.follow = false; }),
      D([['marina', '{nome}... promete que isso acaba.'], ['leo', 'Prometo. Dessa vez, eu prometo.']])
    ]
  },
  {
    id: 'm14', main: true, title: 'O Livro-Caixa', start: 'hospital', desc: 'Todos os nomes. Todas as provas.', reward: { money: 5000, xp: 400, rep: 25 }, tense: true,
    steps: [
      F((R) => R.spawn({ npcs: [{ char: 'helena', at: [-116, -306], h: Math.PI }].concat(G.profile.flags.dente_spared ? [{ char: 'dente', at: [-124, -306], h: Math.PI }] : []) })),
      (R) => D([
        ['helena', 'A Marina vai ficar bem. Agora escute: o livro-caixa sai da Torre Valente hoje, num furgão, para o barco do Valente.'],
        ['helena', 'Se pegarmos esse livro, temos todos os nomes. Valente, Fontes, juízes, vereadores...'],
        G.profile.flags.dente_spared ? ['dente', 'Eu vou na frente e distraio a segurança. Vai ter menos gente pra você enfrentar.'] : ['helena', 'Você vai sozinho. A segurança do Valente é pesada.']
      ]),
      { t: 'goto', at: 'valente', r: 30, text: 'Vá até a <b>Torre Valente</b>.' },
      (R) => ({ t: 'kill', group: 'e14', text: 'Derrube a <b>segurança do Valente</b>.', spawn: { enemies: [{ group: 'e14', look: 'valente', at: [40, -56], n: G.profile.flags.dente_spared ? 4 : 7, spread: 9, aggro: 45, hp: 110, acc: 0.3 }] } }),
      { t: 'inspect', text: 'Acesse o <b>terminal da portaria</b>.', points: [{ at: [40, -51], label: 'Hackear o terminal', text: 'Rota do furgão: Avenida Central, sentido leste. Saída: AGORA.' }] },
      { t: 'chase', car: 'furgao', stopAt: 0.4, max: 22, label: 'Furgão do Livro-Caixa', text: 'Pare o <b>furgão</b> com o livro-caixa!', spawn: { cars: [{ id: 'furgao', model: 'van', color: '#111', at: [60, -76], h: Math.PI / 2, hp: 1700 }, { id: 'carM14', model: 'muscle', at: [20, -84], h: -Math.PI / 2, free: true }] } },
      { t: 'collect', kind: 'livro', carOk: false, items: (R) => { const v = R.ents.furgao; return [[v.pos.x - Math.cos(v.heading) * 2.5, v.pos.z + Math.sin(v.heading) * 2.5]]; }, text: 'Pegue o <b>livro-caixa</b> no furgão.' },
      (R) => ({ t: 'escape', stars: G.profile.flags.dente_spared ? 2 : 3, text: 'O Fontes mandou a polícia atrás de você! <b>Despiste-os</b>.' }),
      PH([['helena', 'Você conseguiu! Com esse livro, o Valente cai.'], ['helena', 'Mas ele vai tentar fugir pelo porto. Precisamos pegá-lo em flagrante.'], ['helena', 'Descanse. Quando estiver pronto, me encontre na oficina. Vai ser uma noite longa.']])
    ]
  },
  {
    id: 'm15', main: true, title: 'A Última Maré', start: 'oficina', desc: 'Uma tempestade se aproxima de Porto Celeste.', reward: { xp: 1000, rep: 50 }, tense: true, ending: true,
    steps: [
      F(() => { setStorm(); }),
      F((R) => R.spawn({ npcs: [{ char: 'marina', at: [-207, 95], h: 0 }, { char: 'helena', at: [-200, 96], h: 0 }].concat(G.profile.flags.dente_spared ? [{ char: 'dente', at: [-214, 95], h: 0 }] : []), cars: [{ id: 'heroi', model: 'muscle', color: '#111111', at: [-186, 84], h: Math.PI / 2, free: true, hp: 1600 }] })),
      (R) => D([
        ['helena', 'O Valente sabe que perdeu o livro. Ele vai fugir hoje, de barco, pelo Farol da Ponta.'],
        ['helena', 'O Fontes colocou metade da polícia na rua para escoltá-lo. Oficialmente, VOCÊ é o procurado.'],
        ['marina', '{nome}, você não precisa fazer isso.'],
        ['leo', 'Preciso. Se ele fugir, a Maré volta. Ela sempre volta.'],
        G.profile.flags.dente_spared ? ['dente', 'Eu vou com você até onde der. Devo isso a você, irmão.'] : ['marina', 'Então volta vivo. É uma ordem.'],
        ['narr', 'Use o Trovão V8 preparado na frente da oficina.']
      ]),
      { t: 'cutscene', shots: [
        { from: [110, 60, -160], look: [40, 80, -30], to: [80, 30, -130], dur: 4, title: 'A ÚLTIMA MARÉ', text: 'Torre Valente — 22h. A tempestade cai sobre Porto Celeste.' },
        { from: [10, 4, -100], look: [40, 1, -76], to: [20, 3, -92], dur: 3.5, text: 'Um comboio blindado se prepara para levar Augusto Valente até o porto.' }
      ] },
      { t: 'goto', at: 'valente', r: 50, car: true, time: 120, text: 'Intercepte o <b>comboio do Valente</b> na Torre Valente!' },
      F((R) => {
        R.spawn({ cars: [
          { id: 'limo', model: 'limo', at: [30, -76], h: Math.PI / 2, invuln: true, hp: 1800, ai: { mode: 'flee', max: 17, dest: 'farol' } },
          { id: 'esc1', model: 'suv', color: '#111', at: [14, -76], h: Math.PI / 2, hp: 750, ai: { mode: 'hunt', max: 32 } },
          { id: 'esc2', model: 'suv', color: '#111', at: [46, -76], h: Math.PI / 2, hp: 750, ai: { mode: 'hunt', max: 30 } }
        ] });
        R.ents.limo.driver = 'mission'; R.ents.esc1.driver = 'mission'; R.ents.esc2.driver = 'mission'; Wanted.set(3);
      }),
      { t: 'destroy', cars: ['esc1', 'esc2'], text: 'Destrua os <b>carros de escolta</b> do Valente.' },
      IFF(flag('dente_spared'), D([
        ['dente', '{nome}! Os homens do Fontes me encurralaram no Posto Estrela da Zona Sul!'],
        ['dente', 'Eles encheram o posto de gasolina... vão explodir tudo comigo dentro!'],
        ['helena', 'Se você voltar, o Valente chega ao porto! Decida, {nome}!']
      ], [
        { text: 'Salvar o Dente. Ninguém mais fica pra trás.', flags: { dente_saved: true } },
        { text: 'Seguir o Valente. Não dá pra perder ele agora.', flags: { dente_saved: false } }
      ], { phone: true, cine: false })),
      IFF(flag('dente_saved'), { t: 'goto', at: 'posto1', r: 22, time: 80, car: true, text: 'Corra para o <b>Posto Estrela</b> e salve o Dente!' }),
      IFF(flag('dente_saved'), { t: 'kill', group: 'e15a', text: 'Derrube os <b>homens do Fontes</b> no posto!', spawn: { enemies: [{ group: 'e15a', look: 'valente', at: [-120, 186], n: 5, spread: 8, alerted: true, hp: 110 }], npcs: [{ char: 'dente', at: [-112, 210], h: Math.PI, anim: { hands: true } }] } }),
      IFF(flag('dente_saved'), { t: 'talk', npc: 'dente', text: 'Solte o <b>Dente</b> — rápido!' }),
      IFF(flag('dente_saved'), { t: 'cutscene', shots: [
        { from: [-150, 6, 150], look: [-120, 2, 196], dur: 1.2, fn: () => { G.slowmo = 3; }, text: '"CORRE!"' },
        { from: [-150, 6, 150], look: [-120, 4, 196], to: [-160, 12, 140], dur: 3, fn: () => { for (const e of Explosives.list) if (dist2D(e.x, e.z, -120, 196) < 15) Explosives.hit(e, 999); FX.explosion(new THREE.Vector3(-120, 5, 196), 2.2); }, text: 'O Posto Estrela vai pelos ares — com vocês dois do lado de fora.' }
      ] }),
      IFF(flag('dente_saved'), D([['dente', 'Eu te devo a vida duas vezes agora, irmão.'], ['helena', 'O Valente está chegando ao porto! Ainda dá tempo, {nome}!']], null, { phone: true, cine: false })),
      IFF(flag('dente_saved'), F((R) => { const v = R.ents.limo; v.pos.set(120, 0, 396); v.heading = Math.PI / 2; v.vel.x = v.vel.z = 0; v.ai.rf = null; Wanted.set(4); })),
      (R) => G.profile.flags.dente_spared && !G.profile.flags.dente_saved ? PH([['dente', 'Tudo bem, irmão... vai... pega ele...'], ['narr', 'A linha fica muda.']]) : null,
      F((R) => { Wanted.set(4); const v = R.ents.limo; v.invuln = false; }),
      { t: 'chase', car: 'limo', stopAt: 0.02, max: 24, dest: 'farol', lose: 400, label: 'Limusine do Valente', text: 'Detenha a <b>limusine do Valente</b>!' },
      { t: 'cutscene', shots: [
        { from: [340, 30, 380], look: [360, 2, 440], to: [350, 14, 400], dur: 3.5, fn: () => { Env.lightning = 1; SFX.thunder(); Wanted.set(3); }, text: 'Valente abandona a limusine e corre para o píer do farol.' }
      ] },
      { t: 'kill', group: 'e15b', text: 'Abra caminho até o <b>píer</b>!', spawn: { enemies: [{ group: 'e15b', look: 'valente', at: [360, 404], n: 3, spread: 7, alerted: true, hp: 120, acc: 0.3 }, { group: 'e15b', look: 'valente', at: [360, 430], n: 3, spread: 6, alerted: true, hp: 120, acc: 0.3 }] } },
      { t: 'goto', at: 'farol', r: 6, onFoot: true, text: 'Alcance o <b>Valente</b> no farol!' },
      { t: 'cutscene', shots: [
        { from: [372, 4, 440], look: [392, 1, 452], dur: 1.5, text: 'O barco de fuga do Valente espera no escuro...' },
        { from: [372, 4, 440], look: [392, 2, 452], to: [376, 9, 430], dur: 3.5, fn: () => { G.slowmo = 3; FX.explosion(new THREE.Vector3(392, 1, 452), 2.5); setTimeout(() => FX.explosion(new THREE.Vector3(394, 2, 448), 1.6), 400); World.boat.visible = false; }, text: '...até que um tiro vindo da escuridão acerta o tanque de combustível.' }
      ] },
      F((R) => R.spawn({ npcs: [{ char: 'valente', at: [360, 459.5], h: Math.PI, anim: { hands: true } }, { char: 'helena', at: [354, 448], h: 0.6 }] })),
      (R) => {
        const secret = G.profile.fitas.length >= 8 && G.profile.flags.dente_spared && G.profile.flags.dente_saved && G.profile.karma >= 3;
        const ch = [
          { text: 'Entregar o Valente e o livro-caixa para a Helena.', fn: () => { R.endingChoice = 'entregar'; } },
          { text: 'Ficar com a fortuna do Barqueiro e assumir o porto.', fn: () => { R.endingChoice = 'fortuna'; } }
        ];
        if (secret) ch.push({ text: 'Tocar as 8 fitas no rádio da polícia.', fn: () => { R.endingChoice = 'fitas'; } });
        return D([
          ['valente', 'Acabou, garoto? Você acha que me derrubar muda alguma coisa?'],
          ['leo', 'Muda pra mim.'],
          ['valente', 'Eu sou só o rosto, Vargas. Os prédios, a campanha, as fotos... alguém precisava sorrir para as câmeras.'],
          ['valente', 'O Barqueiro nunca fui eu. Quem você acha que atirou no meu barco?'],
          ['helena', 'Ele está delirando. {nome}, me entregue o livro-caixa. Agora. Acabou.']
        ], ch);
      },
      { t: 'ending' }
    ]
  }
];

/* ---------- MISSÕES SECUNDÁRIAS E TRABALHOS ---------- */
const DELIVERY_DESTS = ['bar', 'hospital', 'delegacia', 'valente', 'parque', 'posto1', 'posto2', 'concessionaria', 'arsenal', 'roupas', 'estacionamento', 'armazemFrente', 'corvos', 'oficina', 'presidio'];
const CHOP_MODELS = ['sedan', 'suv', 'picape', 'muscle', 'esportivo', 'van', 'compacto', 'taxi'];
const RACES = [
  { id: 'r1', title: 'Corrida: Circuito Norte', start: { place: 'posto2', dx: -12, dz: -12 }, car: 'muscle', carAt: [186, -316], h: Math.PI / 2, time: 82, prize: 2500, cps: [[240, -320], [320, -320], [320, -160], [160, -160], [160, 0], [0, 0], [0, -160], [0, -240], [160, -240], [200, -244]] },
  { id: 'r2', title: 'Corrida: Volta do Centro', start: 'estacionamento', car: 'esportivo', carAt: [266, 4], h: Math.PI / 2, time: 78, prize: 3500, cps: [[320, 0], [400, 0], [400, -320], [240, -320], [240, -80], [80, -80], [80, 80], [240, 80], [280, 4]] },
  { id: 'r3', title: 'Corrida: Rota do Porto', start: { place: 'armazemFrente', dx: 20 }, car: 'esportivo', carAt: [76, 324], h: Math.PI / 2, time: 100, prize: 5000, cps: [[160, 320], [160, 160], [-80, 160], [-80, 320], [-320, 320], [-320, 400], [320, 400], [320, 320], [60, 324]] }
];
const SIDE = [
  {
    id: 's_entregas', title: 'Entregas Rápidas', kind: 'Trabalho', start: 'entregas', repeat: true, req: 'm2', color: 0x7dff9b, desc: 'Entregue encomendas pela cidade dentro do prazo.',
    make() {
      const key = pick(DELIVERY_DESTS), dp = PLACES[key], o = PLACES.entregas, dd = dist2D(o.x, o.z, dp.x, dp.z);
      const time = Math.round(dd / 11 + 28), pay = Math.round(dd * 1.7 + 180);
      return [
        F((R) => { R.pay = pay; R.spawn({ npcs: [{ char: 'jorge', at: [o.x + 3, o.z], h: Math.PI }], cars: [{ id: 'van', model: 'van', color: '#2a9d8f', at: [o.x - 10, o.z - 6], h: Math.PI / 2, free: true }] }); }),
        D([['jorge', `Encomenda urgente para ${dp.label}! Pagamento: ${fmtMoney(pay)}.`], ['jorge', 'A van tá ali. E não amassa a mercadoria, que o cliente reclama!']]),
        { t: 'enter', car: 'van', text: 'Entre na <b>van de entregas</b>.' },
        { t: 'deliver', car: 'van', at: key, r: 9, time, minHp: 0.4, text: `Entregue a encomenda em <b>${dp.label}</b>.` },
        F((R) => { R.reward = R.pay; G.profile.stats.deliveries++; })
      ];
    },
    reward: { xp: 40, rep: 1 }
  },
  {
    id: 's_desmanche', title: 'Desmanche da Marina', kind: 'Trabalho', start: { place: 'oficina', dx: 18 }, repeat: true, req: 'm5', color: 0x7dff9b, desc: 'Encontre o modelo de carro pedido e traga para a oficina.',
    make() {
      const model = pick(CHOP_MODELS), M = CAR_MODELS[model], pay = 900 + Math.round(M.hp * 0.8 + (M.price || 8000) * 0.06);
      return [
        F((R) => { R.pay = pay; R.spawn({ npcs: [{ char: 'marina', at: [loc(this.start).x + 2, loc(this.start).z], h: Math.PI }] }); }),
        D([['marina', `Tenho um cliente querendo peças de um ${M.name}. Paga ${fmtMoney(pay)}.`], ['marina', 'Traz um pra cá, inteiro de preferência. E não me conta de onde veio.']]),
        { t: 'getModel', model, text: `Encontre e pegue um <b>${M.name}</b> (procure no trânsito ou estacionado).` },
        { t: 'deliver', car: 'got', at: 'garagem', r: 7, minHp: 0.5, text: `Leve o <b>${M.name}</b> para a <b>Oficina Vargas</b>.` },
        F((R) => { const v = R.ents.got; v.owned = false; if (Player.vehicle === v) Player.exitVehicle(true); R.reward = Math.round(R.pay * (0.6 + 0.4 * v.hp / v.maxHp)); G.profile.stats.chops++; })
      ];
    },
    reward: { xp: 50, rep: 3 }
  },
  ...RACES.map(r => ({
    id: r.id, title: r.title, kind: 'Corrida', start: r.start, repeat: true, req: 'm3', color: 0xd27aff, desc: `Prêmio: ${fmtMoney(r.prize)} (metade nas revanches).`,
    make() {
      return [
        F((R) => R.spawn({ npcs: [{ char: 'nina', at: [loc(r.start).x + 2, loc(r.start).z], h: Math.PI }], cars: [{ id: 'rc', model: r.car, color: pick(['#7b2cbf', '#e63946', '#118ab2', '#ffb703']), at: r.carAt, h: r.h, free: true }] })),
        D([['nina', `${r.title}. Tempo limite: ${r.time} segundos. Carro emprestado, devolve inteiro!`]]),
        { t: 'enter', car: 'rc', text: 'Entre no <b>carro de corrida</b>.' },
        { t: 'race', time: r.time, cps: r.cps, text: 'Passe pelos <b>pontos de controle</b>.', timeFail: 'Tempo esgotado! Você perdeu a corrida.' },
        F((R) => { const first = !(G.profile.flags['won_' + r.id]); G.profile.flags['won_' + r.id] = true; R.reward = first ? r.prize : Math.round(r.prize / 2); G.profile.stats.races++; UI.note(`🏁 Tempo: ${R.lastRaceTime ? R.lastRaceTime.toFixed(1) : '?'} s`, 'info'); })
      ];
    },
    reward: { xp: 60, rep: 4 }
  })),
  {
    id: 's_zica', title: 'A Van da Dona Zica', kind: 'Missão secundária', start: [-360, 90], once: true, req: 'm2', desc: 'Uma senhora precisa de ajuda.', reward: { money: 800, xp: 120, rep: 2 },
    steps: [
      F((R) => R.spawn({ npcs: [{ char: 'zica', at: [-360, 91], h: Math.PI }] })),
      D([['zica', 'Meu filho, pelo amor de Deus! Roubaram a van da minha floricultura!'], ['zica', 'Foram uns moleques dos Corvos. Saíram em direção à avenida agorinha!']]),
      { t: 'chase', car: 'vanZica', stopAt: 0.45, max: 18, label: 'Van da Dona Zica', text: 'Recupere a <b>van da Dona Zica</b> (bata até ela parar).', spawn: { cars: [{ id: 'vanZica', model: 'van', color: '#ff99c8', at: [-330, 84], h: Math.PI / 2, hp: 1500 }, { id: 'carZ', model: 'compacto', at: [-380, 84], h: Math.PI / 2, free: true }] } },
      F((R) => { const v = R.ents.vanZica; R.spawn({ enemies: [{ group: 'z', look: 'corvos', at: [v.pos.x + 2.5, v.pos.z + 2.5], n: 2, spread: 3, alerted: true, hp: 60, acc: 0.15 }] }); }),
      { t: 'kill', group: 'z', text: 'Os ladrões saíram da van! <b>Derrube-os</b>.' },
      { t: 'enter', car: 'vanZica', text: 'Entre na <b>van</b>.' },
      { t: 'deliver', car: 'vanZica', at: [-360, 84], r: 9, text: 'Devolva a van para a <b>Dona Zica</b>.' },
      F((R) => { if (Player.vehicle) Player.exitVehicle(true); }),
      D([['zica', 'Você é um anjo! Toma, não é muito, mas é de coração.']], null),
      F(() => { G.profile.karma += 1; UI.note('⚖ Sua conduta melhorou.', 'good'); })
    ]
  },
  {
    id: 's_justica', title: 'Justiceiro do Parque', kind: 'Missão secundária', start: { place: 'hospital', dx: -16 }, once: true, req: 'm4', desc: 'Assaltantes aterrorizam o Parque Central.', reward: { money: 1200, xp: 150, rep: 3 },
    steps: [
      F((R) => R.spawn({ npcs: [{ char: 'enfermeira', at: [loc({ place: 'hospital', dx: -16 }).x, -309], h: Math.PI }] })),
      D([['enfermeira', 'Ei, você! Toda noite chegam três ou quatro feridos do Parque Central. Uma gangue assalta quem passa por lá.'], ['enfermeira', 'A polícia não faz nada. Alguém precisa fazer.']]),
      { t: 'goto', at: 'parque', r: 25, text: 'Vá até o <b>Parque Central</b>.' },
      { t: 'kill', group: 'j', text: 'Derrube os <b>assaltantes</b>.', spawn: { enemies: [{ group: 'j', look: 'thug', at: [-190, -30], n: 4, spread: 7, alerted: true, hp: 80, acc: 0.2 }] } },
      F(() => { G.profile.karma += 1; UI.note('⚖ Sua conduta melhorou. O parque está seguro.', 'good'); })
    ]
  },
  {
    id: 's_contrabando', title: 'Carga do Marujo', kind: 'Missão secundária', start: 'pier', once: true, req: 'm6', desc: 'Um contrabandista oferece dinheiro fácil.', reward: { xp: 150, rep: 6 },
    steps: [
      F((R) => R.spawn({ npcs: [{ char: 'contrabandista', at: [366, 414], h: Math.PI }], cars: [{ id: 'cargo', model: 'picape', color: '#3a3a3a', at: [350, 404], h: -Math.PI / 2, free: true }] })),
      D([['contrabandista', 'Psst. Você é o Vargas, não é? Tenho uma picape cheia de... mercadoria.'], ['contrabandista', 'Leve até o Estacionamento Central. Cinco mil na mão. A polícia pode chiar um pouquinho.']]),
      { t: 'enter', car: 'cargo', text: 'Entre na <b>picape</b>.' },
      F(() => { Wanted.set(2); }),
      { t: 'escape', text: 'A polícia está de olho na carga. <b>Despiste-os</b>.' },
      { t: 'goto', at: 'estacionamento', r: 12, car: 'cargo', text: 'Leve a picape ao <b>Estacionamento Central</b>.' },
      D([['narr', 'Você abre a lona da caçamba. São caixas de remédios roubados do Hospital Celeste.']], [
        { text: 'Entregar ao comprador. Dinheiro é dinheiro. (+$5.000)', karma: -1, fn: (R) => { R.reward = 5000; } },
        { text: 'Devolver os remédios ao hospital. (+$1.000 de recompensa)', karma: 1, fn: (R) => { R.reward = 1000; } }
      ])
    ]
  }
];

/* ---------- FINAIS ---------- */
const Ending = {
  async run(R) {
    const p = G.profile, c = R.endingChoice || 'entregar';
    let type = 'bad', variant = 'fortuna';
    if (c === 'fitas') type = 'secret';
    else if (c === 'entregar') { if (p.karma >= 0) type = 'good'; else { type = 'bad'; variant = 'karma'; } }
    await Cutscene.play([{ from: [350, 6, 470], look: [360, 3, 460], to: [330, 40, 480], dur: 4, fn: () => { G.slowmo = 0; }, text: type === 'secret' ? 'As fitas começam a tocar em todos os rádios da polícia...' : type === 'good' ? 'As sirenes se aproximam. Dessa vez, não vêm atrás de você.' : 'A tempestade engole o farol.' }]);
    this.show(type, variant);
  },
  show(type, variant) {
    const p = G.profile, n = firstName();
    const T = {
      good: { tag: 'Final Bom', title: 'Maré Baixa', text: `Augusto Valente foi preso naquela noite, diante das câmeras de toda a cidade. O livro-caixa derrubou vereadores, empresários e o Delegado Fontes.\n\nA Detetive Helena Rocha virou heroína — e, meses depois, Comissária-Geral de Porto Celeste.\n\nCom o dinheiro limpo das recompensas, ${n} e Marina reabriram a Oficina Vargas. Pela primeira vez, ninguém batia à porta cobrando nada.\n\nÀs vezes, de madrugada, ${n} olha para o farol e lembra do que Valente disse: "O Barqueiro nunca fui eu."\n\nMas isso é problema para outro dia. Hoje, a maré está baixa.` },
      bad: variant === 'karma'
        ? { tag: 'Final Ruim', title: 'Afogado', text: `Ninguém acreditou num ex-presidiário com a ficha de ${n}. Helena ficou com o livro-caixa — e com o crédito.\n\nNa manhã seguinte, o mandado de prisão tinha o nome de ${n}: roubo, agressão, associação criminosa. Tudo verdade.\n\nMarina vendeu a oficina para pagar o advogado. "Você prometeu que isso acabava", ela disse, do outro lado do vidro.\n\nEle não teve resposta. Lá fora, a maré subia outra vez.` }
        : { tag: 'Final Ruim', title: 'Afogado', text: `${n} ficou com a fortuna do Barqueiro e com as chaves do porto.\n\nMarina foi embora sem se despedir. O Dente nunca mais atendeu o telefone.\n\nTrês semanas depois, a polícia invadiu a Oficina Vargas. Helena Rocha tinha tudo: cada crime, cada nome, cada foto. "A Maré precisava de um novo rosto", ela disse, "e de um novo culpado."\n\n${n} voltou para a mesma cela de cinco anos atrás. Dessa vez, ninguém veio buscá-lo.` },
      secret: { tag: 'Final Secreto', title: 'A Verdadeira Maré', text: `As fitas tocaram em todos os rádios da polícia de Porto Celeste. A voz era inconfundível: Helena Rocha, cinco anos atrás, dando a ordem — "Mandem o garoto Vargas no lugar do caminhão certo."\n\nHelena era o Barqueiro. Valente era só o rosto. Fontes, o capacho. Vicente, o soldado. Ela usou ${n} para derrubar cada um deles e herdar o porto inteiro.\n\nOs policiais que cercavam o farol abaixaram as armas... e as apontaram para ela.\n\nDente, vivo graças a ${n}, entregou cópias das fitas a todos os jornais. Valente testemunhou. Helena foi condenada à prisão perpétua.\n\nAo amanhecer, um pequeno barco deixou o cais com Marina, Dente e ${n} a bordo. Nenhum deles olhou para trás.\n\nPela primeira vez na história de Porto Celeste, a maré não voltou.` }
    }[type];
    const key = type === 'bad' ? 'bad_' + variant : type;
    if (!p.endings.includes(key)) p.endings.push(key);
    p.completed = true;
    if (!p.done.includes('m15')) p.done.push('m15');
    G.forcedWeather = null; Wanted.clear(); Police.cars().forEach(v => Vehicles.remove(v)); Police.cops().forEach(c => c.alive = false);
    Player.place(PLACES.oficina.x, PLACES.oficina.z + 2, 0); G.time = 9;
    setTimeout(() => saveGame(true), 300);
    G.state = 'ending'; UI.showHUD(false); if (document.pointerLockElement) document.exitPointerLock();
    $('end-tag').textContent = T.tag; $('end-title').textContent = T.title; $('end-text').textContent = T.text;
    const s = p.stats, found = p.endings.length;
    $('end-stats').innerHTML = [`Missões: ${p.done.filter(d => d.startsWith('m')).length}/15`, `Dinheiro: ${fmtMoney(p.money)}`, `Fitas: ${p.fitas.length}/8`, `Conduta: ${Stats.karmaTitle()} (${p.karma >= 0 ? '+' : ''}${p.karma})`, `Finais descobertos: ${found}/4`, `Tempo de jogo: ${Math.floor(s.playTime / 60)} min`].map(x => `<span class="pill gold">${x}</span>`).join('');
    $('ending').classList.remove('hidden'); SFX.success();
  }
};

/* === SEÇÃO 15: INTERFACE — HUD, MINI-MAPA, GPS, PAINÉIS ============= */
const UI = {
  mapCanvas: null, mini: null, mctx: null, hudT: 0, gps: [], gpsT: 0, lastObj: '', bannerT: null,
  init() {
    this.buildMap();
    this.mini = $('minimap'); this.mctx = this.mini.getContext('2d');
    $('panel-close').onclick = () => Panel.close();
    $('dialog').addEventListener('click', () => { if (Dialog.active) Dialog.advance(); });
  },
  buildMap() {
    const S = 900, c = document.createElement('canvas'); c.width = S; c.height = S; const g = c.getContext('2d');
    const X = (x) => x + 450, Z = (z) => z + 450;
    g.fillStyle = '#2b4a2a'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#41454c'; g.fillRect(X(-430), Z(-431), 860, 840);
    g.fillStyle = '#1d4b6b'; g.fillRect(0, Z(SEA_Z), S, S - Z(SEA_Z));
    for (const b of MAPDRAW.blocks) { g.fillStyle = b.c; g.fillRect(X(b.x0), Z(b.z0), b.x1 - b.x0, b.z1 - b.z0); }
    for (const r of MAPDRAW.rects) { g.fillStyle = r.c; g.fillRect(X(r.x0), Z(r.z0), r.x1 - r.x0, r.z1 - r.z0); }
    for (const d of MAPDRAW.dots) { g.fillStyle = d.c; g.beginPath(); g.arc(X(d.x), Z(d.z), d.r, 0, 7); g.fill(); }
    g.strokeStyle = 'rgba(216,178,58,0.35)'; g.lineWidth = 1;
    for (let i = 0; i <= N; i++) { g.beginPath(); g.moveTo(X(np(i)), Z(-400)); g.lineTo(X(np(i)), Z(400)); g.stroke(); g.beginPath(); g.moveTo(X(-400), Z(np(i))); g.lineTo(X(400), Z(np(i))); g.stroke(); }
    this.mapCanvas = c;
  },
  showHUD(b) { $('hud').classList.toggle('hidden', !b); $('mobile').classList.toggle('hidden', !(b && IS_TOUCH)); },
  note(html, type = '') {
    const d = document.createElement('div'); d.className = 'note ' + type; d.innerHTML = html; const box = $('notify'); box.appendChild(d);
    while (box.children.length > 5) box.removeChild(box.firstChild);
    setTimeout(() => { d.style.transition = 'opacity .5s'; d.style.opacity = 0; setTimeout(() => d.remove(), 500); }, 4800);
  },
  banner(t1, t2, fail) {
    const b = $('banner'); b.classList.remove('hidden'); b.classList.toggle('fail', !!fail);
    b.querySelector('.b1').textContent = t1; b.querySelector('.b2').textContent = t2 || '';
    clearTimeout(this.bannerT); this.bannerT = setTimeout(() => { if (!Cutscene.active) b.classList.add('hidden'); }, 3800);
  },
  bigText(t, s) { const b = $('bigtext'); if (!t) { b.classList.add('hidden'); return; } b.classList.remove('hidden'); b.querySelector('.t').textContent = t; b.querySelector('.s').textContent = s || ''; },
  objective(h) { if (h !== this.lastObj) { $('hud-objective').innerHTML = h; this.lastObj = h; } },
  timer(t) { const el = $('hud-timer'); if (t === null || t === undefined) { el.classList.add('hidden'); return; } el.classList.remove('hidden'); el.textContent = fmtTime(t); el.classList.toggle('low', t < 15); },
  targetBar(name, f) { const el = $('hud-target'); if (!name) { el.classList.add('hidden'); return; } el.classList.remove('hidden'); $('hud-target-name').textContent = name; $('hud-target-fill').style.width = (clamp(f, 0, 1) * 100) + '%'; },
  fade(v) { $('fade').style.opacity = v; },
  update(dt) {
    this.hudT -= dt;
    this.drawMinimap(dt);
    const showClick = G.state === 'playing' && !IS_TOUCH && !Input.noLock && !Input.locked && !G.cine && !Dialog.active && !Panel.open;
    $('click-play').classList.toggle('hidden', !showClick);
    $('hud-objective').style.opacity = (Dialog.active || Subs.on) ? 0 : 1;
    if (this.hudT > 0) return; this.hudT = 0.1;
    const p = G.profile;
    $('hud-money').textContent = fmtMoney(p.money);
    let st = ''; for (let i = 1; i <= 5; i++) st += `<span class="${i <= Wanted.level ? 'on' : 'off'}">★</span>`;
    $('hud-stars').innerHTML = st; $('hud-stars').classList.toggle('blink', Wanted.level > 0 && Wanted.hidden);
    const h = Math.floor(G.time), m = Math.floor((G.time - h) * 60), w = G.forcedWeather || G.weather;
    const icon = w === 'tempestade' ? '⛈' : w === 'chuva' ? '🌧' : w === 'nublado' ? '☁' : (G.time > 6 && G.time < 19 ? '☀' : '🌙');
    $('hud-clock').textContent = `Dia ${p.day} • ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} ${icon}`;
    const W = WEAPONS[Player.weapon]; const wp = p.weapons[Player.weapon];
    $('hud-weapon').textContent = Player.weapon === 'punho' ? '👊 Punhos' : `🔫 ${W.name}  ${wp.ammo}`;
    const L = Stats.level(), x0 = Stats.xpFor(L), x1 = Stats.xpFor(L + 1);
    $('hud-level').textContent = `Nível ${L} • ${Stats.repTitle()} • XP ${p.xp - x0}/${x1 - x0}`;
    $('bar-health').firstElementChild.style.width = (Player.health / Player.maxHealth() * 100) + '%';
    $('bar-armor').firstElementChild.style.width = Player.armor + '%';
    const v = Player.vehicle;
    $('hud-speed').classList.toggle('hidden', !v);
    if (v) { $('hud-kmh').textContent = Math.round(Math.abs(v.fs) * 3.6); $('hud-carname').textContent = v.M.name; $('hud-carhp').style.width = (v.hp / v.maxHp * 100) + '%'; }
    if (IS_TOUCH) { $('m-jump').textContent = v ? 'FREIO' : 'PULAR'; $('m-fire').style.display = v ? 'none' : ''; $('m-run').style.display = v ? 'none' : ''; $('m-weapon').style.display = v ? 'none' : ''; $('m-act').innerHTML = v ? 'E<br>SAIR' : 'E<br>AÇÃO'; }
  },
  gpsTarget() {
    const R = Missions.active;
    if (R && R.target) return R.target;
    if (G.waypoint) return G.waypoint;
    return null;
  },
  drawMinimap(dt) {
    const c = this.mctx, W = this.mini.width, H = this.mini.height, cx = W / 2, cy = H / 2;
    const pr = Player.ref(), spd = Player.spd(), scale = clamp(1.1 - spd * 0.012, 0.6, 1.1);
    const rot = Cam.yaw - Math.PI;
    c.save(); c.clearRect(0, 0, W, H);
    c.beginPath(); c.arc(cx, cy, W / 2, 0, 7); c.clip();
    c.fillStyle = '#1d4b6b'; c.fillRect(0, 0, W, H);
    c.translate(cx, cy); c.rotate(rot); c.scale(scale, scale);
    c.drawImage(this.mapCanvas, -(pr.x + 450), -(pr.z + 450));
    // raio de busca policial
    if (Wanted.level > 0) { c.strokeStyle = Wanted.hidden ? 'rgba(255,80,80,0.5)' : 'rgba(80,140,255,0.6)'; c.lineWidth = 3 / scale; c.beginPath(); c.arc(Wanted.lastSeen.x - pr.x, Wanted.lastSeen.z - pr.z, Wanted.radius(), 0, 7); c.stroke(); }
    // rota do GPS
    this.gpsT -= dt; const tgt = this.gpsTarget();
    if (tgt && this.gpsT <= 0) { this.gpsT = 0.6; const path = Road.path(Road.nearest(pr.x, pr.z), Road.nearest(tgt.x, tgt.z)).map(n => Road.pos(n)); this.gps = [{ x: pr.x, z: pr.z }, ...path, { x: tgt.x, z: tgt.z }]; }
    if (!tgt) this.gps = [];
    if (this.gps.length > 1) {
      c.strokeStyle = Missions.active ? '#ffd84a' : '#d27aff'; c.lineWidth = 5 / scale; c.lineJoin = 'round'; c.beginPath();
      c.moveTo(pr.x - pr.x, pr.z - pr.z); for (let i = 1; i < this.gps.length; i++) c.lineTo(this.gps[i].x - pr.x, this.gps[i].z - pr.z); c.stroke();
    }
    c.restore();
    const toMini = (x, z, clampEdge) => {
      const dx = (x - pr.x) * scale, dz = (z - pr.z) * scale, cs = Math.cos(rot), sn = Math.sin(rot);
      let sx = dx * cs - dz * sn, sy = dx * sn + dz * cs; const d = Math.hypot(sx, sy), lim = W / 2 - 9;
      if (d > lim) { if (!clampEdge) return null; sx = sx / d * lim; sy = sy / d * lim; }
      return [cx + sx, cy + sy];
    };
    const dot = (x, z, col, r = 4, edge = false, label) => { const p = toMini(x, z, edge); if (!p) return; c.fillStyle = col; c.strokeStyle = '#000'; c.lineWidth = 1.5; c.beginPath(); c.arc(p[0], p[1], r, 0, 7); c.fill(); c.stroke(); if (label) { c.fillStyle = '#000'; c.font = 'bold 9px Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(label, p[0], p[1] + 0.5); } };
    // lugares
    for (const k of ['oficina', 'roupas', 'concessionaria', 'arsenal', 'hospital', 'delegacia', 'entregas']) { const P = PLACES[k]; dot(P.x, P.z, P.color, 4); }
    // missões disponíveis
    if (!Missions.active) for (const d of Missions.available()) { const p = loc(d.start); dot(p.x, p.z, d.main ? '#ffd84a' : '#' + (d.color || 0x5ad8ff).toString(16).padStart(6, '0'), 6, d.main, d.main ? '!' : '•'); }
    // inimigos, polícia
    const blink = Math.floor(performance.now() / 250) % 2;
    for (const v of Police.cars()) dot(v.pos.x, v.pos.z, blink ? '#ff3030' : '#3060ff', 4);
    for (const n of NPCs.list) { if (n.ko) continue; if (n.type === 'enemy' && n.alerted) dot(n.pos.x, n.pos.z, '#ff3030', 3); else if (n.type === 'cop') dot(n.pos.x, n.pos.z, '#5a8aff', 3); }
    if (Missions.active) for (const m of Missions.active.markerList()) { const x = m.ent ? m.ent.pos.x : m.x, z = m.ent ? m.ent.pos.z : m.z; dot(x, z, '#' + new THREE.Color(m.color || 0xffd36b).getHexString(), 5, true); }
    if (G.waypoint && !Missions.active) dot(G.waypoint.x, G.waypoint.z, '#d27aff', 5, true, 'W');
    for (const p of Pickups.list) if (p.kind === 'fita' && dist2D(p.x, p.z, pr.x, pr.z) < 30) dot(p.x, p.z, '#ffd36b', 3);
    // jogador
    c.save(); c.translate(cx, cy); c.rotate(rot - Player.heading);
    c.fillStyle = '#ffffff'; c.strokeStyle = '#000'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, 9); c.lineTo(6, -6); c.lineTo(0, -2); c.lineTo(-6, -6); c.closePath(); c.fill(); c.stroke();
    c.restore();
    // norte
    const n = toMini(pr.x, pr.z - 1000, true); c.fillStyle = '#fff'; c.font = 'bold 13px Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.strokeStyle = '#000'; c.lineWidth = 3; c.strokeText('N', n[0], n[1]); c.fillText('N', n[0], n[1]);
  }
};

/* ---------- Painel genérico ---------- */
const Panel = {
  open: false, from: null, onClose: null,
  show(title, html, opts = {}) {
    this.open = true; this.onClose = opts.onClose || null; this.from = G.state;
    $('panel-title').textContent = title; $('panel-body').innerHTML = html; $('panel').classList.remove('hidden');
    if (G.state === 'playing') { G.state = 'paused'; this.resumeTo = 'playing'; } else this.resumeTo = null;
    if (document.pointerLockElement) document.exitPointerLock();
    $('click-play').classList.add('hidden');
  },
  body() { return $('panel-body'); },
  close() {
    if (!this.open) return; this.open = false; $('panel').classList.add('hidden');
    if (this.onClose) this.onClose();
    if (this.resumeTo === 'playing' && G.state === 'paused' && $('menu-pause').classList.contains('hidden')) { G.state = 'playing'; Input.requestLock(); }
    SFX.click();
  }
};
function btn(label, onclick, cls = '', disabled = false) { const id = 'b' + Math.random().toString(36).slice(2, 9); setTimeout(() => { const el = document.getElementById(id); if (el) el.onclick = (e) => { e.stopPropagation(); onclick(); }; }, 0); return `<button class="btn ${cls}" id="${id}" ${disabled ? 'disabled' : ''}>${label}</button>`; }
function pay(cost) { if (G.profile.money < cost) { UI.note('Dinheiro insuficiente.', 'bad'); SFX.fail(); return false; } Stats.addMoney(-cost); SFX.cash(); return true; }

/* === SEÇÃO 12b: LOJAS, GARAGEM E OFICINA ============================ */
const CLOTHES = {
  shirt: { label: 'Camisas', items: [['Branca básica', '#d8d8d8', 0], ['Preta', '#1b1b1b', 80], ['Vermelha', '#c0392b', 90], ['Azul royal', '#2471a3', 90], ['Verde-água', '#16a085', 90], ['Amarela canarinho', '#f1c40f', 110], ['Roxa', '#8e44ad', 110], ['Laranja neon', '#ff7f11', 130], ['Rosa choque', '#ff4fa3', 130]] },
  jacket: { label: 'Jaquetas', items: [['Sem jaqueta', 'none', 0], ['Couro marrom', '#3b2a1e', 0], ['Couro preto', '#151515', 450], ['Jeans', '#2a4a7a', 300], ['Esportiva vermelha', '#b3001b', 350], ['Corta-vento verde', '#2d6a4f', 380], ['Terno grafite', '#2b2f36', 900], ['Terno branco', '#e8e2d0', 1200]] },
  pants: { label: 'Calças', items: [['Jeans escuro', '#2b3446', 0], ['Preta', '#111111', 100], ['Cáqui', '#a68a64', 120], ['Cinza', '#6b6b6b', 100], ['Branca', '#e8e8e8', 150], ['Vinho', '#5a1a24', 150]] },
  shoes: { label: 'Calçados', items: [['Preto', '#1a1a1a', 0], ['Branco', '#eeeeee', 120], ['Marrom', '#5a3a1a', 140], ['Vermelho', '#b3001b', 160]] },
  hat: { label: 'Chapéus', items: [['Sem chapéu', 'none', 0], ['Boné', 'cap', 60], ['Chapéu', 'hat', 180]] },
  hatColor: { label: 'Cor do chapéu', items: [['Preto', '#222222', 0], ['Vermelho', '#c1121f', 0], ['Azul', '#1d3557', 0], ['Branco', '#eeeeee', 0], ['Bege', '#c2a878', 0]] },
  glasses: { label: 'Óculos', items: [['Sem óculos', false, 0], ['Óculos escuros', true, 100]] }
};
const PAINTS = ['#c0392b', '#111111', '#ecf0f1', '#2471a3', '#1e8449', '#f1c40f', '#8e44ad', '#e67e22', '#7f8c8d', '#ff4fa3', '#0b3d2e', '#5a1a24', '#d4af37', '#00b4d8'];
const UPG = { engine: { name: 'Motor', costs: [2500, 6000, 12000], desc: 'Mais aceleração e velocidade' }, brakes: { name: 'Freios', costs: [1200, 3000, 6000], desc: 'Frenagem mais forte' }, armor: { name: 'Blindagem', costs: [3000, 7000, 14000], desc: 'Menos dano em batidas e tiros' } };
const Shops = {
  clothes(tab = 'shirt') {
    const p = G.profile, cat = CLOTHES[tab];
    const owned = p.owned[tab] || (p.owned[tab] = []);
    let h = `<div class="tabs">${Object.keys(CLOTHES).map(k => btn(CLOTHES[k].label, () => this.clothes(k), k === tab ? '' : 'sec')).join('')}</div><div class="grid">`;
    for (const [name, val, price] of cat.items) {
      const has = price === 0 || owned.includes(val), eq = p.clothes[tab] === val;
      const sw = typeof val === 'string' && val.startsWith('#') ? `<span class="swatch" style="background:${val}"></span> ` : '';
      h += `<div class="card ${eq ? 'sel' : ''}"><div class="ct">${sw}${name}</div><div class="cd">${has ? 'Comprado' : fmtMoney(price)}</div>${eq ? '<span class="pill ok">Vestindo</span>' : btn(has ? 'Vestir' : 'Comprar', () => { if (!has && !pay(price)) return; if (!has) owned.push(val); p.clothes[tab] = val; Player.refreshLook(); this.clothes(tab); })}</div>`;
    }
    h += `</div><p style="margin-top:12px;color:#9fb0d3">Dinheiro: <b>${fmtMoney(p.money)}</b>. Suas roupas aparecem no personagem imediatamente.</p>`;
    if (Panel.open) { Panel.body().innerHTML = h; } else Panel.show('Moda Celeste', h);
  },
  dealer() {
    const p = G.profile; let h = `<p>Escolha um veículo. Ele será entregue na rua em frente à loja. <b>Guarde na garagem da Oficina</b> para mantê-lo seguro.</p><div class="grid" style="margin-top:10px">`;
    for (const k of ['compacto', 'sedan', 'picape', 'suv', 'muscle', 'esportivo']) {
      const M = CAR_MODELS[k];
      h += `<div class="card"><div class="ct">${M.name}</div><div class="cd">Velocidade ${Math.round(M.top * 3.6)} km/h • Aceleração ${M.acc} • Resistência ${M.hp}</div><div class="row"><b>${fmtMoney(M.price)}</b> ${btn('Comprar', () => { if (!pay(M.price)) return; const s = PLACES.concessionaria.spawn; const v = new Vehicle(k, pick(PAINTS), s.x, s.z, s.h); v.owned = true; v.persist = true; Panel.close(); UI.note(`🚗 ${M.name} comprado! Ele está na rua, em frente à loja.`, 'good'); G.waypoint = null; })}</div></div>`;
    }
    Panel.show('Celeste Motors', h + '</div>');
  },
  arsenal() {
    const p = G.profile, W = p.weapons; const unlockedP = Missions.done('m4'), unlockedS = Missions.done('m9');
    const item = (name, desc, price, ok, fn, lockMsg) => `<div class="card"><div class="ct">${name}</div><div class="cd">${desc}</div><div class="row"><b>${fmtMoney(price)}</b> ${ok ? btn('Comprar', () => { if (pay(price)) { fn(); this.arsenal(); } }) : `<span class="pill bad">${lockMsg}</span>`}</div></div>`;
    let h = `<p>Munição: Pistola <b>${W.pistola.ammo}</b> • Submetralhadora <b>${W.smg.ammo}</b> • Colete <b>${Math.round(Player.armor)}%</b></p><div class="grid" style="margin-top:10px">`;
    h += item('Pistola', 'Precisa e confiável. Inclui 30 balas.', 1500, unlockedP && !W.pistola.owned, () => { W.pistola.owned = true; W.pistola.ammo += 30; }, W.pistola.owned ? 'Você já tem' : 'Libera na missão 4');
    h += item('Balas de pistola (30)', 'Munição para a pistola.', 150, W.pistola.owned, () => W.pistola.ammo += 30, 'Precisa da pistola');
    h += item('Submetralhadora', 'Disparo automático. Inclui 60 balas.', 5000, unlockedS && !W.smg.owned, () => { W.smg.owned = true; W.smg.ammo += 60; }, W.smg.owned ? 'Você já tem' : 'Libera na missão 9');
    h += item('Balas de submetralhadora (60)', 'Munição automática.', 300, W.smg.owned, () => W.smg.ammo += 60, 'Precisa da submetralhadora');
    h += item('Colete à prova de balas', 'Armadura 100%.', 600, Player.armor < 100, () => Player.armor = 100, 'Colete cheio');
    h += item('Kit médico', 'Recupera toda a vida.', 250, Player.health < Player.maxHealth(), () => Player.health = Player.maxHealth(), 'Vida cheia');
    Panel.show('Arsenal Celeste', h + '</div><p style="margin-top:10px;color:#9fb0d3">Aperte Q para trocar de arma. Clique (ou botão ATIRAR) para disparar. Botão direito mira.</p>');
  },
  hospital() {
    if (Player.health >= Player.maxHealth()) { UI.note('Você já está com a saúde completa.', 'info'); return; }
    if (pay(150)) { Player.health = Player.maxHealth(); UI.note('✚ Tratamento concluído.', 'good'); }
  },
  garage() {
    const p = G.profile;
    let h = `<p>Vagas: <b>${p.garage.length}/6</b>. Carros retirados aparecem na rua em frente à oficina. Se você abandonar um carro seu, ele é rebocado de volta para cá.</p><div class="grid" style="margin-top:10px">`;
    if (!p.garage.length) h += '<div class="card"><div class="ct">Garagem vazia</div><div class="cd">Entre no pátio da oficina com um carro para guardá-lo.</div></div>';
    p.garage.forEach((e, i) => {
      const M = CAR_MODELS[e.model];
      h += `<div class="card"><div class="ct"><span class="swatch" style="background:${e.color};width:18px;height:18px;vertical-align:middle"></span> ${M.name}</div><div class="cd">Motor ${e.upg.engine} • Freios ${e.upg.brakes} • Blindagem ${e.upg.armor}</div>${btn('Retirar', () => {
        const s = PLACES.garagem.spawn; for (const v of [...Vehicles.list]) if (dist2D(v.pos.x, v.pos.z, s.x, s.z) < 5 && v !== Player.vehicle) Vehicles.remove(v);
        const v = new Vehicle(e.model, e.color, s.x, s.z, s.h); v.upg = Object.assign({}, e.upg); v.owned = true; v.persist = true; p.garage.splice(i, 1); Panel.close(); UI.note(`🔧 ${M.name} está na rua, em frente à oficina.`, 'good'); saveGame(true);
      })}</div>`;
    });
    Panel.show('Garagem — Oficina Vargas', h + '</div>');
  },
  workshop(tab = 'pintura') {
    const v = Player.vehicle; if (!v) return;
    const p = G.profile, rep = Math.ceil((1 - v.hp / v.maxHp) * 900);
    let h = `<div class="tabs">${btn('Pintura', () => this.workshop('pintura'), tab === 'pintura' ? '' : 'sec')}${btn('Melhorias', () => this.workshop('melhorias'), tab === 'melhorias' ? '' : 'sec')}${btn('Reparo e serviços', () => this.workshop('servicos'), tab === 'servicos' ? '' : 'sec')}</div>`;
    h += `<p><b>${v.M.name}</b> • Lataria ${Math.round(v.hp / v.maxHp * 100)}% • Dinheiro ${fmtMoney(p.money)}</p>`;
    if (v.M.police || v.key === 'blindado' || v.key === 'limo' || v.key === 'caminhao') h += '<p style="color:#ff9a7a">Este veículo é especial demais para ser modificado ou guardado.</p>';
    else if (tab === 'pintura') {
      h += `<p>Pintura nova: <b>$300</b></p><div class="row">${PAINTS.map(c => `<span class="swatch ${c === v.color ? 'sel' : ''}" data-c="${c}" style="background:${c}"></span>`).join('')}</div>`;
      setTimeout(() => document.querySelectorAll('#panel-body .swatch[data-c]').forEach(s => s.onclick = () => { if (s.dataset.c === v.color) return; if (pay(300)) { v.repaint(s.dataset.c); this.workshop('pintura'); } }), 0);
    } else if (tab === 'melhorias') {
      h += '<div class="grid">';
      for (const k in UPG) {
        const lv = v.upg[k], U = UPG[k], next = U.costs[lv];
        h += `<div class="card"><div class="ct">${U.name} — nível ${lv}/3</div><div class="cd">${U.desc}</div>${lv >= 3 ? '<span class="pill ok">Máximo</span>' : btn(`Melhorar (${fmtMoney(next)})`, () => { if (pay(next)) { v.upg[k]++; this.workshop('melhorias'); } })}</div>`;
      }
      h += '</div>';
    } else {
      h += `<div class="grid"><div class="card"><div class="ct">Reparo completo</div><div class="cd">Deixa a lataria nova.</div>${rep <= 0 ? '<span class="pill ok">Sem danos</span>' : btn(`Reparar (${fmtMoney(rep)})`, () => { if (pay(rep)) { v.hp = v.maxHp; v.dead = false; v.burning = 0; this.workshop('servicos'); } })}</div>`;
      h += `<div class="card"><div class="ct">Placa fria + pintura</div><div class="cd">Some do radar da polícia.</div>${Wanted.level > 0 && !Missions.active ? btn('Limpar procurado ($800)', () => { if (pay(800)) { Wanted.clear(); v.repaint(pick(PAINTS)); UI.note('A polícia perdeu seu rastro.', 'good'); this.workshop('servicos'); } }) : `<span class="pill">${Missions.active ? 'Indisponível em missão' : 'Você não está sendo procurado'}</span>`}</div>`;
      h += `<div class="card"><div class="ct">Guardar na garagem</div><div class="cd">Vagas ${p.garage.length}/6</div>${p.garage.length >= 6 ? '<span class="pill bad">Garagem cheia</span>' : Missions.active ? '<span class="pill">Indisponível em missão</span>' : btn('Guardar este carro', () => { p.garage.push({ model: v.key, color: v.color, upg: Object.assign({}, v.upg) }); Player.exitVehicle(true); v.owned = false; Vehicles.remove(v); Panel.close(); UI.note('🔧 Carro guardado na garagem.', 'good'); saveGame(true); })}</div></div>`;
    }
    if (Panel.open) Panel.body().innerHTML = h; else Panel.show('Oficina Vargas', h);
  }
};

/* ---------- Mapa completo ---------- */
function openMap() {
  Panel.show('Mapa de Porto Celeste', '<canvas id="bigmap" width="900" height="900"></canvas><p style="margin-top:8px;color:#9fb0d3">Clique no mapa para marcar um destino no GPS (clique de novo perto dele para remover). Amarelo = missão principal • Azul = secundária • Verde = trabalhos • Roxo = corridas.</p>');
  const cv = $('bigmap'), g = cv.getContext('2d');
  const draw = () => {
    g.drawImage(UI.mapCanvas, 0, 0);
    const X = (x) => x + 450, Z = (z) => z + 450;
    g.font = 'bold 12px Arial'; g.textAlign = 'left'; g.textBaseline = 'middle';
    for (const k in PLACES) { const P = PLACES[k]; if (!P.icon || ['valentePark', 'armazemFrente', 'corvosDentro', 'pier', 'garagem'].includes(k)) continue; g.fillStyle = P.color || '#fff'; g.beginPath(); g.arc(X(P.x), Z(P.z), 5, 0, 7); g.fill(); g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 3; g.strokeText(P.label, X(P.x) + 8, Z(P.z)); g.fillText(P.label, X(P.x) + 8, Z(P.z)); }
    for (const d of Missions.available()) { const p = loc(d.start); g.fillStyle = d.main ? '#ffd84a' : '#' + (d.color || 0x5ad8ff).toString(16).padStart(6, '0'); g.beginPath(); g.arc(X(p.x), Z(p.z), 9, 0, 7); g.fill(); g.fillStyle = '#000'; g.textAlign = 'center'; g.fillText(d.main ? '!' : '•', X(p.x), Z(p.z) + 1); g.textAlign = 'left'; }
    if (G.waypoint) { g.strokeStyle = '#d27aff'; g.lineWidth = 3; g.beginPath(); g.arc(X(G.waypoint.x), Z(G.waypoint.z), 10, 0, 7); g.stroke(); }
    const pr = Player.ref(); g.save(); g.translate(X(pr.x), Z(pr.z)); g.rotate(-Player.heading + Math.PI); g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -11); g.lineTo(8, 8); g.lineTo(0, 3); g.lineTo(-8, 8); g.closePath(); g.fill(); g.stroke(); g.restore();
  };
  draw();
  cv.onclick = (e) => {
    const r = cv.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 900 - 450, z = (e.clientY - r.top) / r.height * 900 - 450;
    if (G.waypoint && dist2D(G.waypoint.x, G.waypoint.z, x, z) < 25) G.waypoint = null; else { G.waypoint = { x, z }; UI.note('📍 Destino marcado no GPS.', 'info'); }
    draw();
  };
}

/* ---------- Perfil criminal ---------- */
function openProfile() {
  const p = G.profile, s = p.stats, L = Stats.level();
  const crimes = Object.entries(p.crimes).sort((a, b) => b[1] - a[1]);
  const log = p.crimeLog.slice(0, 12).map(c => `<tr><td>Dia ${c.d}, ${String(Math.floor(c.h)).padStart(2, '0')}:${String(Math.floor((c.h % 1) * 60)).padStart(2, '0')}</td><td>${c.t}</td></tr>`).join('');
  const mainDone = MAIN.filter(m => Missions.done(m.id));
  const row = (a, b) => `<tr><td>${a}</td><td>${b}</td></tr>`;
  const h = `
  <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(290px,1fr))">
    <div class="card"><div class="ct" style="font-size:20px">${p.name}</div><div class="cd">Ficha criminal nº ${(p.name.length * 7919 % 90000) + 10000}</div>
      <table class="stat-table">${row('Nível', L)}${row('Experiência', p.xp + ' XP')}${row('Dinheiro', fmtMoney(p.money))}${row('Reputação', `${Stats.repTitle()} (${p.rep})`)}${row('Conduta', `${Stats.karmaTitle()} (${p.karma >= 0 ? '+' : ''}${p.karma})`)}${row('Nível de procurado', '★'.repeat(Wanted.level) || 'Nenhum')}${row('Procurado máximo', '★'.repeat(s.maxWanted) || '—')}${row('Fitas secretas', p.fitas.length + '/8')}</table></div>
    <div class="card"><div class="ct">Estatísticas</div><table class="stat-table">
      ${row('Tempo de jogo', Math.floor(s.playTime / 60) + ' min')}${row('Distância a pé', (s.distFoot / 1000).toFixed(1) + ' km')}${row('Distância dirigindo', (s.distCar / 1000).toFixed(1) + ' km')}${row('Carros roubados', s.carsStolen)}${row('Fugas da polícia', s.escapes)}${row('Prisões', s.arrests)}${row('Nocautes sofridos', s.deaths)}${row('Inimigos nocauteados', s.kos)}${row('Policiais nocauteados', s.copsKo)}${row('Atropelamentos', s.pedsHit)}${row('Disparos', s.shots)}${row('Explosões', s.explosions)}${row('Entregas feitas', s.deliveries)}${row('Corridas vencidas', s.races)}${row('Carros desmanchados', s.chops)}${row('Dinheiro ganho', fmtMoney(s.earned))}</table></div>
  </div>
  <h3>Histórico de crimes (fictícios)</h3>
  ${crimes.length ? `<div class="row">${crimes.map(([t, n]) => `<span class="pill bad">${t}: ${n}</span>`).join('')}</div><table class="stat-table" style="margin-top:8px">${log}</table>` : '<p>Ficha limpa... por enquanto.</p>'}
  <h3>Missões concluídas (${mainDone.length}/15)</h3>
  <div class="row">${mainDone.map(m => `<span class="pill ok">✔ ${m.title}</span>`).join('') || '<span class="pill">Nenhuma ainda</span>'}</div>
  <h3>Finais descobertos (${p.endings.length}/4)</h3>
  <div class="row">${['good', 'bad_fortuna', 'bad_karma', 'secret'].map(k => `<span class="pill ${p.endings.includes(k) ? 'gold' : ''}">${p.endings.includes(k) ? { good: 'Maré Baixa (bom)', bad_fortuna: 'Afogado — fortuna (ruim)', bad_karma: 'Afogado — conduta (ruim)', secret: 'A Verdadeira Maré (secreto)' }[k] : '???'}</span>`).join('')}</div>`;
  Panel.show('Perfil Criminal', h);
}
function openMissions() {
  const nm = Missions.nextMain();
  let h = '<h3>História principal</h3><div class="grid">';
  for (const m of MAIN) {
    const done = Missions.done(m.id), cur = nm === m;
    h += `<div class="card ${cur ? 'sel' : ''}"><div class="ct">${done ? '✔' : cur ? '►' : '🔒'} ${MAIN.indexOf(m) + 1}. ${cur || done ? m.title : '???'}</div><div class="cd">${cur || done ? m.desc : 'Continue a história para desbloquear.'}</div>${cur && !Missions.active ? btn('Marcar no GPS', () => { G.waypoint = loc(m.start); Panel.close(); UI.note('📍 Missão marcada no GPS.', 'info'); }) : ''}</div>`;
  }
  h += '</div><h3>Secundárias, trabalhos e corridas</h3><div class="grid">';
  for (const s of SIDE) {
    const locked = s.req && !Missions.done(s.req), done = s.once && Missions.done(s.id);
    h += `<div class="card"><div class="ct">${done ? '✔' : locked ? '🔒' : '•'} ${s.title} <span class="pill">${s.kind}</span></div><div class="cd">${locked ? 'Desbloqueia ao avançar na história (' + (MAIN.find(m => m.id === s.req) || {}).title + ').' : s.desc}</div>${!locked && !done && !Missions.active ? btn('Marcar no GPS', () => { G.waypoint = loc(s.start); Panel.close(); UI.note('📍 Marcado no GPS.', 'info'); }) : ''}</div>`;
  }
  h += `</div><h3>Fitas secretas: ${G.profile.fitas.length}/8</h3><p style="color:#9fb0d3">Há 8 fitas cassete escondidas pela cidade, em lugares que ninguém costuma ir: cantos de parques, bordas da cidade, pátios e píeres. Elas brilham em dourado. Dizem que quem juntar todas, ajudar os amigos e agir com honra pode descobrir a verdade sobre o Barqueiro...</p>`;
  Panel.show('Missões', h);
}
function openSettings(onClose) {
  const s = settings;
  const range = (k, min, max, step, label, fmt) => `<div class="set-row"><span>${label}</span><span><input type="range" min="${min}" max="${max}" step="${step}" value="${s[k]}" data-k="${k}"> <b id="v_${k}">${fmt ? fmt(s[k]) : s[k]}</b></span></div>`;
  const h = `<h3>Áudio</h3>
    ${range('master', 0, 1, 0.05, 'Volume geral', v => Math.round(v * 100) + '%')}${range('music', 0, 1, 0.05, 'Música', v => Math.round(v * 100) + '%')}${range('sfx', 0, 1, 0.05, 'Efeitos sonoros', v => Math.round(v * 100) + '%')}
    <h3>Gráficos</h3>
    <div class="set-row"><span>Qualidade</span><select data-k="quality"><option value="baixa">Baixa (celular)</option><option value="media">Média</option><option value="alta">Alta</option></select></div>
    <div class="set-row"><span>Sombras</span><input type="checkbox" data-k="shadows" ${s.shadows ? 'checked' : ''}></div>
    ${range('drawDist', 200, 700, 10, 'Distância de visão', v => v + ' m')}${range('traffic', 0.2, 1.5, 0.1, 'Densidade de trânsito e pedestres', v => Math.round(v * 100) + '%')}
    <h3>Jogo</h3>
    ${range('sens', 0.3, 2.5, 0.1, 'Sensibilidade da câmera', v => v.toFixed(1))}
    <div class="set-row"><span>Inverter eixo Y</span><input type="checkbox" data-k="invertY" ${s.invertY ? 'checked' : ''}></div>
    <div class="set-row"><span>Assistência de mira</span><input type="checkbox" data-k="aimAssist" ${s.aimAssist ? 'checked' : ''}></div>
    ${range('dayMinutes', 8, 60, 2, 'Duração do dia (minutos reais)', v => v + ' min')}
    <div class="row" style="margin-top:14px">${btn('Restaurar padrão', () => { Object.assign(settings, DEFAULT_SETTINGS); saveSettings(); SFX.applyVolumes(); Env.applyQuality(); openSettings(onClose); }, 'sec')}</div>`;
  Panel.show('Configurações', h, { onClose });
  const body = Panel.body();
  body.querySelector('select[data-k=quality]').value = s.quality;
  body.querySelectorAll('[data-k]').forEach(el => {
    const k = el.dataset.k;
    const apply = () => {
      if (el.type === 'checkbox') s[k] = el.checked; else if (el.tagName === 'SELECT') s[k] = el.value; else { s[k] = parseFloat(el.value); const lab = $('v_' + k); if (lab) lab.textContent = { master: 1, music: 1, sfx: 1, traffic: 1 }[k] ? Math.round(s[k] * 100) + '%' : k === 'drawDist' ? s[k] + ' m' : k === 'dayMinutes' ? s[k] + ' min' : s[k].toFixed(1); }
      saveSettings(); SFX.applyVolumes();
      if (['quality', 'shadows', 'drawDist'].includes(k)) Env.applyQuality();
    };
    el.oninput = apply; el.onchange = apply;
  });
}
function openControls() {
  Panel.show('Controles', `<div class="grid">
  <div class="card"><div class="ct">⌨ Computador — a pé</div><div class="cd" style="line-height:1.9">W A S D — andar<br>Shift — correr<br>Espaço — pular<br>Mouse — câmera (clique na tela para travar)<br>Clique esquerdo — atirar / soco<br>Clique direito — mirar<br>Q — trocar de arma<br>E — interagir / entrar no carro<br>Roda do mouse / C — zoom da câmera</div></div>
  <div class="card"><div class="ct">🚗 Computador — dirigindo</div><div class="cd" style="line-height:1.9">W — acelerar<br>S — frear / ré<br>A / D — virar<br>Espaço — freio de mão (derrapar)<br>E — sair do carro<br>H — buzina<br>R — liga/desliga o rádio</div></div>
  <div class="card"><div class="ct">📋 Geral</div><div class="cd" style="line-height:1.9">Esc ou P — pausar<br>M — mapa com GPS<br>Tab — perfil criminal<br>J — lista de missões<br>Espaço/E/Clique — avançar diálogos<br>1, 2, 3 — escolher respostas</div></div>
  <div class="card"><div class="ct">📱 Celular</div><div class="cd" style="line-height:1.9">Joystick à esquerda — mover / dirigir<br>Arrastar à direita — câmera<br>AÇÃO — interagir / entrar e sair<br>PULAR — pular (no carro: freio de mão)<br>ATIRAR, ARMA, CORRER<br>MAPA e ❚❚ — mapa e pausa</div></div>
  </div>`);
}
function rollCredits(after) {
  $('credits').classList.remove('hidden');
  const roll = $('credits-roll');
  roll.innerHTML = `<h2>PORTO CELESTE</h2><div>A Maré Sempre Volta</div>
  <h4>Uma história original</h4><div>${G.profile ? G.profile.name : 'Léo Vargas'} — o protagonista</div><div>Marina Vargas • Zeca "Dente" • Tio Bento</div><div>Detetive Helena Rocha • Vicente Calado</div><div>Augusto Valente • Delegado Fontes • Nina Turbo</div>
  <h4>Mundo</h4><div>Cidade procedural com 100 quarteirões</div><div>Trânsito, pedestres, polícia e gangues com IA</div><div>Ciclo de dia e noite • chuva e tempestades</div>
  <h4>Tecnologia</h4><div>HTML5 • CSS3 • JavaScript</div><div>Three.js (WebGL)</div><div>Áudio e música procedurais com Web Audio</div>
  <h4>Desenvolvimento</h4><div>Projetado e programado com Claude (Anthropic)</div><div>feito sob medida para o seu site</div>
  <h4>Agradecimentos</h4><div>A você, que jogou até o fim.</div>
  <h2 style="margin-top:60px">FIM</h2><div>Seu progresso foi salvo. Continue explorando Porto Celeste,<br>faça trabalhos, corridas e procure os finais que faltam.</div>`;
  let y = window.innerHeight; roll.style.top = y + 'px';
  let done = false;
  const finish = () => { if (done) return; done = true; clearInterval(iv); $('credits').classList.add('hidden'); if (after) after(); };
  const iv = setInterval(() => { y -= 1.2; roll.style.top = y + 'px'; if (y < -roll.offsetHeight - 40) finish(); }, 16);
  $('credits-skip').onclick = finish;
}

/* === SEÇÃO 16: CONTROLES (TECLADO, MOUSE, TOQUE) ==================== */
const Input = {
  keys: {}, pressed: {}, mouse: { l: false, r: false }, locked: false, noLock: false,
  joy: { x: 0, y: 0, id: null, cx: 0, cy: 0 }, look: { id: null, x: 0, y: 0 }, mRun: false, mFire: false, mBrake: false,
  press(n) { this.pressed[n] = true; },
  consume(n) { const v = this.pressed[n]; this.pressed[n] = false; return !!v; },
  k(c) { return !!this.keys[c]; },
  move() {
    let x = 0, y = 0;
    if (this.k('KeyW') || this.k('ArrowUp')) y += 1; if (this.k('KeyS') || this.k('ArrowDown')) y -= 1;
    if (this.k('KeyD') || this.k('ArrowRight')) x += 1; if (this.k('KeyA') || this.k('ArrowLeft')) x -= 1;
    x += this.joy.x; y += this.joy.y; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    return { x, y };
  },
  running() { return this.k('ShiftLeft') || this.k('ShiftRight') || this.mRun || Math.hypot(this.joy.x, this.joy.y) > 0.92; },
  aiming() { return this.mouse.r || this.mFire; },
  fireHeld() { return (this.mouse.l && (this.locked || this.noLock)) || this.mFire; },
  isLocked() { return this.locked || IS_TOUCH || this.noLock; },
  drive() {
    const up = this.k('KeyW') || this.k('ArrowUp') || this.joy.y > 0.25, down = this.k('KeyS') || this.k('ArrowDown') || this.joy.y < -0.25;
    let steer = ((this.k('KeyA') || this.k('ArrowLeft')) ? 1 : 0) - ((this.k('KeyD') || this.k('ArrowRight')) ? 1 : 0);
    if (Math.abs(this.joy.x) > 0.08) steer = -this.joy.x;
    return { throttle: up ? (this.joy.y > 0.25 ? clamp(this.joy.y * 1.3, 0, 1) : 1) : 0, brake: down ? 1 : 0, steer: clamp(steer, -1, 1), handbrake: this.k('Space') || this.mBrake };
  },
  requestLock() {
    if (IS_TOUCH || this.noLock || G.state !== 'playing') return;
    const cv = $('game-canvas');
    try { const r = cv.requestPointerLock(); if (r && r.catch) r.catch(() => { this.noLock = true; $('click-play').classList.add('hidden'); }); } catch (e) { this.noLock = true; }
  },
  init() {
    const cv = $('game-canvas');
    window.addEventListener('keydown', (e) => {
      if (e.target && e.target.tagName === 'INPUT' && e.target.type === 'text') return;
      if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (e.repeat) { this.keys[e.code] = true; return; }
      this.keys[e.code] = true; SFX.init();
      if (G.state === 'ending' || G.state === 'menu' || G.state === 'loading') return;
      if (Panel.open) { if (e.code === 'Escape') Panel.close(); return; }
      if (e.code === 'Escape' || e.code === 'KeyP') { togglePause(); return; }
      if (G.state !== 'playing') return;
      if (Cutscene.active && (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyE')) { Cutscene.skip = true; return; }
      if (Dialog.active) {
        if (['Space', 'Enter', 'KeyE', 'KeyF'].includes(e.code)) Dialog.advance();
        if (e.code.startsWith('Digit')) Dialog.choose(parseInt(e.code.slice(5)) - 1);
        return;
      }
      switch (e.code) {
        case 'KeyE': case 'KeyF': Player.interact(); break;
        case 'Space': this.press('jump'); break;
        case 'KeyQ': this.press('weapon'); break;
        case 'Digit1': Player.weapon = 'punho'; break;
        case 'Digit2': if (G.profile.weapons.pistola.owned) Player.weapon = 'pistola'; break;
        case 'Digit3': if (G.profile.weapons.smg.owned) Player.weapon = 'smg'; break;
        case 'KeyH': this.press('horn'); break;
        case 'KeyR': this.press('radio'); break;
        case 'KeyM': openMap(); break;
        case 'Tab': openProfile(); break;
        case 'KeyJ': openMissions(); break;
        case 'KeyC': Cam.zoom = Cam.zoom > 1.2 ? 1 : 1.5; break;
      }
    });
    window.addEventListener('keyup', (e) => { this.keys[e.code] = false; });
    window.addEventListener('blur', () => { this.keys = {}; this.mouse.l = this.mouse.r = false; });
    cv.addEventListener('mousedown', (e) => {
      SFX.init();
      if (G.state !== 'playing' || IS_TOUCH) return;
      if (Dialog.active && e.button === 0) { Dialog.advance(); return; }
      if (Cutscene.active) { Cutscene.skip = true; return; }
      if (!this.locked && !this.noLock) { this.requestLock(); return; }
      if (e.button === 0) { this.mouse.l = true; this.press('fire'); }
      if (e.button === 2) this.mouse.r = true;
    });
    window.addEventListener('mouseup', (e) => { if (e.button === 0) this.mouse.l = false; if (e.button === 2) this.mouse.r = false; });
    window.addEventListener('mousemove', (e) => {
      if (G.state !== 'playing' || Dialog.active) return;
      if (this.locked) Cam.rotate(e.movementX, e.movementY);
      else if (this.noLock && (e.buttons & 3)) Cam.rotate(e.movementX, e.movementY);
    });
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('wheel', (e) => { Cam.zoom = clamp(Cam.zoom + Math.sign(e.deltaY) * 0.1, 0.6, 1.8); }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === cv;
      if (!this.locked) this.mouse.l = this.mouse.r = false;
      $('click-play').classList.toggle('hidden', this.locked || IS_TOUCH || this.noLock || G.state !== 'playing' || Panel.open);
    });
    document.addEventListener('pointerlockerror', () => { this.noLock = true; $('click-play').classList.add('hidden'); UI.note('Câmera: segure o botão do mouse e arraste para girar.', 'info'); });
    $('click-play').addEventListener('click', () => { SFX.init(); this.requestLock(); $('click-play').classList.add('hidden'); });
    // ---- toque ----
    const joy = $('joy'), knob = $('joy-knob');
    const joyMove = (t) => { const dx = t.clientX - this.joy.cx, dy = t.clientY - this.joy.cy, l = Math.hypot(dx, dy), m = 55, k = l > m ? m / l : 1; this.joy.x = dx * k / m; this.joy.y = -dy * k / m; knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`; };
    joy.addEventListener('touchstart', (e) => { e.preventDefault(); SFX.init(); const t = e.changedTouches[0], r = joy.getBoundingClientRect(); this.joy.id = t.identifier; this.joy.cx = r.left + r.width / 2; this.joy.cy = r.top + r.height / 2; joyMove(t); }, { passive: false });
    joy.addEventListener('touchmove', (e) => { e.preventDefault(); for (const t of e.changedTouches) if (t.identifier === this.joy.id) joyMove(t); }, { passive: false });
    const joyEnd = (e) => { for (const t of e.changedTouches) if (t.identifier === this.joy.id) { this.joy.id = null; this.joy.x = this.joy.y = 0; knob.style.transform = ''; } };
    joy.addEventListener('touchend', joyEnd); joy.addEventListener('touchcancel', joyEnd);
    const la = $('look-area');
    la.addEventListener('touchstart', (e) => { e.preventDefault(); const t = e.changedTouches[0]; this.look.id = t.identifier; this.look.x = t.clientX; this.look.y = t.clientY; if (Dialog.active) Dialog.advance(); if (Cutscene.active) Cutscene.skip = true; }, { passive: false });
    la.addEventListener('touchmove', (e) => { e.preventDefault(); for (const t of e.changedTouches) if (t.identifier === this.look.id) { Cam.rotate((t.clientX - this.look.x) * 1.7, (t.clientY - this.look.y) * 1.7); this.look.x = t.clientX; this.look.y = t.clientY; } }, { passive: false });
    la.addEventListener('touchend', (e) => { for (const t of e.changedTouches) if (t.identifier === this.look.id) this.look.id = null; });
    const tb = (id, down, up) => { const el = $(id); el.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); SFX.init(); el.classList.add('on'); down(); }, { passive: false }); el.addEventListener('touchend', (e) => { e.preventDefault(); el.classList.remove('on'); if (up) up(); }, { passive: false }); el.addEventListener('click', (e) => { if (!IS_TOUCH) { down(); if (up) up(); } }); };
    tb('m-fire', () => { this.mFire = true; this.press('fire'); }, () => { this.mFire = false; });
    tb('m-jump', () => { if (Dialog.active) { Dialog.advance(); return; } this.press('jump'); this.mBrake = true; }, () => { this.mBrake = false; });
    tb('m-act', () => { if (Dialog.active) Dialog.advance(); else if (Cutscene.active) Cutscene.skip = true; else Player.interact(); });
    tb('m-run', () => { this.mRun = !this.mRun; $('m-run').style.background = this.mRun ? 'rgba(255,138,61,.7)' : ''; });
    tb('m-weapon', () => this.press('weapon'));
    tb('m-map', () => { if (G.state === 'playing') openMap(); });
    tb('m-pause', () => togglePause());
  }
};

/* === SEÇÃO 17: MENUS, LOOP PRINCIPAL E INICIALIZAÇÃO ================ */
function showScreen(id) { for (const s of ['menu-main', 'menu-new', 'menu-pause']) $(s).classList.toggle('hidden', s !== id); }
function togglePause() {
  if (G.state === 'playing') {
    G.state = 'paused'; showScreen('menu-pause'); document.body.classList.add('paused'); if (document.pointerLockElement) document.exitPointerLock(); $('click-play').classList.add('hidden');
    $('btn-restart-mission').style.display = Missions.active ? '' : 'none';
    $('pause-sub').textContent = Missions.active ? 'Missão: ' + Missions.active.def.title : 'Porto Celeste — Dia ' + G.profile.day;
    SFX.setEngine(false, 0, 0); SFX.setSiren(0);
  } else if (G.state === 'paused' && !Panel.open) { G.state = 'playing'; showScreen(null); document.body.classList.remove('paused'); Input.requestLock(); }
}
function showMainMenu() {
  G.state = 'menu'; UI.showHUD(false); showScreen('menu-main'); document.body.classList.remove('paused'); $('dialog').classList.add('hidden'); Dialog.active = false; G.cine = false; document.body.classList.remove('cine'); Cam.clearCine(); $('ending').classList.add('hidden');
  $('btn-continue').disabled = !hasSave();
  const s = loadJSON(SAVE_KEY);
  $('menu-foot').textContent = s && s.v === 1 ? `Save: ${s.name} • ${s.done.filter(d => d.startsWith('m')).length}/15 missões • ${fmtMoney(s.money)}${s.completed ? ' • História concluída' : ''}` : 'Nenhum jogo salvo ainda.';
  Missions.abort(); Wanted.clear(); Subs.stop(); UI.objective(''); Markers.set([]);
  if (Player.vehicle) Player.exitVehicle(true);
  Player.human.group.visible = false; G.forcedWeather = null; SFX.setEngine(false, 0, 0); SFX.setSiren(0);
}
function resetWorld() {
  for (const v of [...Vehicles.list]) if (v.kind !== 'showroom') { v.owned = false; Vehicles.remove(v); }
  for (const n of NPCs.list) n.dispose(); NPCs.list.length = 0;
  for (const p of [...Pickups.list]) Pickups.remove(p);
  Traffic.cars.length = 0; Parked.active.clear(); for (const s of PARK_SPOTS) s.taken = false;
  Wanted.clear(); Missions.active = null; G.waypoint = null; World.boat.visible = true;
}
function startGame(profile, isNew) {
  SFX.init();
  resetWorld();
  G.profile = profile;
  G.time = profile.time ?? 9.5; G.weather = profile.weather || 'limpo'; G.forcedWeather = null;
  Pickups.init();
  Player.refreshLook(); Player.dead = false; Player.health = profile.health > 0 ? profile.health : Player.maxHealth(); Player.armor = profile.armor || 0; Player.weapon = 'punho';
  Player.human.group.visible = true;
  if (isNew) Player.place(-360, -330.5, 0); else Player.place(profile.pos[0], profile.pos[1], profile.heading || 0);
  const pr = Player.ref(); Focus.x = pr.x; Focus.z = pr.z;
  for (let i = 0; i < 10; i++) Traffic.spawnOne(40, 200);
  G.state = 'playing'; showScreen(null); UI.showHUD(true); UI.fade(0);
  G.lastAutosave = G.elapsed;
  if (!IS_TOUCH && !Input.noLock) $('click-play').classList.remove('hidden');
  if (isNew) { saveGame(true); Missions.start(MAIN[0]); }
  else UI.note(`Bem-vindo de volta, ${firstName()}. ${Missions.nextMain() ? 'Próxima missão: <b>' + Missions.nextMain().title + '</b>' : 'A história foi concluída — a cidade é sua.'}`, 'info');
}
function setupMenus() {
  $('btn-continue').onclick = () => { SFX.init(); SFX.click(); const s = loadJSON(SAVE_KEY); if (!s) return; const base = newProfile(s.name); const p = Object.assign(base, s); p.stats = Object.assign(newProfile().stats, s.stats || {}); p.weapons = Object.assign(newProfile().weapons, s.weapons || {}); p.owned = Object.assign(newProfile().owned, s.owned || {}); p.clothes = Object.assign(newProfile().clothes, s.clothes || {}); startGame(p, false); };
  $('btn-new').onclick = () => { SFX.init(); SFX.click(); showScreen('menu-new'); $('new-warning').textContent = hasSave() ? '⚠ Começar um novo jogo vai apagar o progresso salvo.' : ''; setTimeout(() => $('inp-name').focus(), 50); };
  $('btn-new-back').onclick = () => { SFX.click(); showScreen('menu-main'); };
  $('btn-start').onclick = () => { SFX.click(); const name = ($('inp-name').value || '').trim() || 'Léo Vargas'; UI.fade(1); setTimeout(() => startGame(newProfile(name), true), 650); };
  $('inp-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-start').click(); });
  $('btn-settings-main').onclick = () => { SFX.init(); openSettings(); };
  $('btn-controls-main').onclick = () => openControls();
  $('btn-credits-main').onclick = () => rollCredits();
  $('btn-resume').onclick = () => togglePause();
  $('btn-map').onclick = () => openMap();
  $('btn-profile').onclick = () => openProfile();
  $('btn-missions').onclick = () => openMissions();
  $('btn-settings').onclick = () => openSettings();
  $('btn-controls').onclick = () => openControls();
  $('btn-save').onclick = () => { if (Missions.active) UI.note('O jogo será salvo no início da missão atual.', 'info'); saveGame(); };
  $('btn-restart-mission').onclick = () => { if (!Missions.active) return; togglePause(); Missions.restart(); };
  $('btn-quit').onclick = () => { saveGame(true); showMainMenu(); };
  const fs = () => {
    SFX.init();
    try {
      if (document.fullscreenElement || document.webkitFullscreenElement) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
      const el = document.documentElement, req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (!req) throw new Error('sem suporte');
      const r = req.call(el); if (r && r.catch) r.catch(() => window.open(location.href, '_blank'));
    } catch (e) { window.open(location.href, '_blank'); }
  };
  $('btn-fs-main').onclick = fs; $('btn-fs').onclick = fs;
  $('btn-end-credits').onclick = () => { $('ending').classList.add('hidden'); rollCredits(() => showMainMenu()); };
}

/* devolve carros do jogador abandonados para a garagem */
const _removeVehicle = Vehicles.remove.bind(Vehicles);
Vehicles.remove = function (v) {
  if (v.owned && !v.wrecked && G.profile && G.state !== 'menu' && !G.profile.garage.some(e => e._id === v.id)) {
    G.profile.garage.push({ model: v.key, color: v.color, upg: Object.assign({}, v.upg) });
    if (G.state === 'playing') UI.note(`🔧 Seu ${v.M.name} foi rebocado para a garagem da oficina.`, 'info');
  }
  _removeVehicle(v);
};

let last = performance.now(), menuAng = 0, fpsT = 0;
function update(dt, rdt) {
  G.elapsed += dt; G.profile.stats.playTime += rdt;
  const pr = Player.ref(); Focus.x = pr.x; Focus.z = pr.z;
  if (G.slowmo > 0) G.slowmo -= rdt;
  const frozen = Dialog.active;
  if (!frozen) {
    Player.update(dt);
    Traffic.update(dt); Police.update(dt); Parked.update(dt); updateLooseCars(dt);
    Missions.update(dt);
    vehicleCollisions();
    NPCs.update(dt);
    for (const v of Vehicles.list) v.updateVisual(dt);
    Wanted.update(dt); Pickups.update(dt); Explosives.update(dt);
  } else {
    for (const n of NPCs.list) if (n.type === 'story' && !n.hiddenNpc) { n.human.group.rotation.y = n.heading; n.human.pose(rdt, 0, n.storyAnim || {}); }
    if (!Player.vehicle) Player.human.pose(rdt, 0, {});
    SFX.setEngine(false, 0, 0);
  }
  Dialog.update(rdt); Subs.update(rdt);
  Interact.update();
  Env.update(frozen ? rdt * 0.2 : dt, pr);
  FX.update(dt);
  Cam.update(rdt);
  Markers.update(G.elapsed);
  UI.update(rdt);
  if (G.elapsed - G.lastAutosave > 60 && !Missions.active && Wanted.level === 0 && !G.cine) { G.lastAutosave = G.elapsed; saveGame(true); }
}
function menuUpdate(dt) {
  menuAng += dt * 0.04;
  Focus.x = 40 + Math.cos(menuAng) * 60; Focus.z = -40 + Math.sin(menuAng) * 60;
  Traffic.update(dt); for (const v of Vehicles.list) v.updateVisual(dt);
  NPCs.update(dt);
  camera.position.set(40 + Math.cos(menuAng) * 210, 95 + Math.sin(menuAng * 2) * 15, -40 + Math.sin(menuAng) * 210);
  camera.lookAt(40, 30, -40);
  Env.update(dt * 6, Focus); FX.update(dt);
}
function loop(now) {
  requestAnimationFrame(loop);
  const rdt = Math.min(0.05, (now - last) / 1000); last = now;
  try {
    if (G.state === 'playing') update(rdt * G.timeScale * (G.slowmo > 0 ? 0.3 : 1), rdt);
    else if (G.state === 'menu') menuUpdate(rdt);
    else if (G.state === 'paused' || G.state === 'ending') { Cam.update(0); }
    SFX.updateMusic();
    renderer.render(scene, camera);
  } catch (e) { console.error(e); if (!G._errShown) { G._errShown = true; UI.note('⚠ Erro: ' + e.message, 'bad'); } }
}
function onResize() { renderer.setSize(window.innerWidth, window.innerHeight); camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix(); }
const nextFrame = () => new Promise(r => setTimeout(r, 16));
function progress(p, t) { $('loading-fill').style.width = p + '%'; $('loading-text').textContent = t; }
async function init() {
  try {
    progress(5, 'Preparando o motor 3D...'); await nextFrame();
    renderer = new THREE.WebGLRenderer({ canvas: $('game-canvas'), antialias: !IS_TOUCH, powerPreference: 'high-performance' });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12;
    renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 2200);
    progress(15, 'Pintando fachadas e asfalto...'); await nextFrame();
    buildTextures(); Vehicles.initMats();
    progress(35, 'Construindo Porto Celeste...'); await nextFrame();
    buildCity(scene);
    progress(70, 'Acendendo os postes e o céu...'); await nextFrame();
    Env.init(); FX.init(); Explosives.init(); Markers.init();
    G.profile = newProfile();
    Player.init(); Player.human.group.visible = false;
    for (const s of PLACES.concessionaria.showroom) { const v = new Vehicle(pick(['esportivo', 'muscle', 'suv']), pick(PAINTS), s.x, s.z, 0); v.kind = 'showroom'; v.locked = true; v.lockMsg = 'Carro de exposição. Compre um na Celeste Motors (porta da loja).'; v.persist = true; }
    progress(90, 'Chamando os pedestres...'); await nextFrame();
    if (IS_TOUCH) document.body.classList.add('touch');
    UI.init(); Input.init(); setupMenus();
    window.addEventListener('resize', onResize);
    Focus.x = 40; Focus.z = -40; for (let i = 0; i < 18; i++) Traffic.spawnOne(10, 200);
    G.time = 18.4;
    progress(100, 'Pronto!'); await nextFrame();
    $('loading').classList.add('hidden');
    showMainMenu();
    requestAnimationFrame((t) => { last = t; loop(t); });
  } catch (e) {
    console.error(e);
    $('loading-text').textContent = 'Erro ao iniciar: ' + e.message + ' — seu navegador precisa suportar WebGL.';
  }
}
window.__PC = { info: () => renderer.info.render, sim: (n, dt = 1 / 60) => { for (let i = 0; i < n; i++) update(dt, dt); }, Police, Traffic, Combat, Explosives, Env, G, Player, Missions, MAIN, SIDE, Vehicles, NPCs, Wanted, PLACES, Dialog, Cutscene, Ending, startGame, newProfile, Cam, Interact, Shops, UI, Input, Panel, Pickups, saveGame, togglePause, openMap, openProfile, openMissions, openSettings, settings };
init();
