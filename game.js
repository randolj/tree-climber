/* Ninja Cat: Tree Climber — vanilla JS canvas game, no dependencies. */
'use strict';
(() => {

/* ========== Tunables ========== */
const TAP_MS       = 200;   // press shorter than this = jump, longer = climb
const PX_PER_M     = 14;    // world pixels per scored meter
const JUMP_T       = 0.34;  // seconds airborne when switching trees
const JUMP_RISE    = 66;    // height gained per jump (px)
const JUMP_ARC     = 30;    // extra arc height mid-jump (px)
const CAT_OFF      = 16;    // cat's distance from trunk inner edge
const TRAP_HIT     = 40;    // vertical kill radius of a trap (px)
const PICK_R       = 36;    // pickup catch radius (px)
const BASE_CLIMB   = 260;   // climb speed at ground (px/s)
const CLIMB_GAIN   = 0.45;  // extra climb speed per meter of height
const CLIMB_MAX    = 170;   // cap on extra climb speed
const SLIP_ACC     = 850;   // slipping acceleration (px/s^2)
const SLIP_MAX     = 950;   // max slipping speed
const BOOST_TIME   = 4.5;   // catnip duration (s)
const BOOST_MULT   = 1.65;  // catnip speed multiplier
const JUMP_CLEAR   = 230;   // min vertical gap between opposite-side traps
const FISH_BONUS   = 25;    // meters granted by a golden fish

/* ========== Helpers ========== */
const TAU = Math.PI * 2;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const easeInOut = t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
const fract = x => x - Math.floor(x);
const hash2 = (a, b) => fract(Math.sin(a * 127.1 + b * 311.7) * 43758.5453);
const mod = (a, m) => ((a % m) + m) % m;
const heightM = y => y / PX_PER_M;

function lerpColor(c1, c2, t) {
  const p = (c, i) => parseInt(c.substr(i, 2), 16);
  const r = Math.round(lerp(p(c1, 1), p(c2, 1), t));
  const g = Math.round(lerp(p(c1, 3), p(c2, 3), t));
  const b = Math.round(lerp(p(c1, 5), p(c2, 5), t));
  return `rgb(${r},${g},${b})`;
}

function store(key, val) { try { localStorage.setItem(key, val); } catch (e) {} }
function load(key, fallback) {
  try { const v = localStorage.getItem(key); return v === null ? fallback : v; }
  catch (e) { return fallback; }
}

/* ========== Canvas ========== */
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
let W = 0, H = 0, DPR = 1;
let treeXL = 0, treeXR = 0, trunkW = 60;

function layout() {
  const gap = Math.min(W * 0.62, 470);
  treeXL = W / 2 - gap / 2;
  treeXR = W / 2 + gap / 2;
  trunkW = clamp(gap * 0.22, 44, 78);
}
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth || 800;   // fall back if booted in a hidden tab/iframe
  H = window.innerHeight || 600;
  canvas.width = W * DPR;
  canvas.height = H * DPR;
  canvas.style.width = W + 'px';
  canvas.style.height = H + 'px';
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  layout();
}
window.addEventListener('resize', resize);
resize();

const innerX = side => side < 0 ? treeXL + trunkW / 2 : treeXR - trunkW / 2;
const catXFor = side => innerX(side) + (-side) * CAT_OFF;
const screenY = y => H - (y - cam.y);

/* ========== Audio (WebAudio, generated, no assets) ========== */
let actx = null;
let muted = load('nc_muted', '0') === '1';
function unlockAudio() {
  if (!actx) {
    try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {}
  }
  if (actx && actx.state === 'suspended') actx.resume();
}
function tone(f0, f1, dur, type = 'sine', vol = 0.18, delay = 0) {
  if (muted || !actx) return;
  const t = actx.currentTime + delay;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(Math.max(f0, 1), t);
  o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(actx.destination);
  o.start(t);
  o.stop(t + dur + 0.05);
}
const sfx = {
  jump()       { tone(280, 580, 0.12, 'square', 0.13); },
  land()       { tone(190, 120, 0.06, 'triangle', 0.16); },
  pickup()     { tone(660, 990, 0.09, 'sine', 0.18); tone(990, 1450, 0.13, 'sine', 0.15, 0.07); },
  shieldUp()   { tone(440, 880, 0.18, 'triangle', 0.2); },
  shieldBreak(){ tone(500, 110, 0.22, 'sawtooth', 0.22); },
  boost()      { tone(330, 660, 0.1, 'square', 0.16); tone(660, 1320, 0.16, 'square', 0.12, 0.08); },
  death()      { tone(320, 55, 0.55, 'sawtooth', 0.26); tone(210, 45, 0.65, 'square', 0.12, 0.06); },
  slip()       { tone(950, 700, 0.05, 'square', 0.05); },
  milestone()  { tone(523, 523, 0.1, 'triangle', 0.18); tone(784, 784, 0.14, 'triangle', 0.18, 0.1); },
};

/* ========== State ========== */
const game = {
  state: 'menu',           // menu | playing | dying | gameover
  time: 0,
  score: 0,                // best height reached this run (m)
  bonus: 0,                // bonus meters from fish
  best: parseInt(load('nc_best', '0'), 10) || 0,
  milestone: 0,
  shake: 0,
  paused: false,
  hintT: 0,
  dieReason: '',
  dieT: 0,
  dieDur: 1.1,
};
const cam = { y: -60 };
const cat = {
  side: -1, x: 0, y: 70,
  state: 'climb',          // climb | jump | dead
  idle: 0, slipVel: 0, slipTick: 0, everInput: false,
  jumpT: 0, jx0: 0, jy0: 0, pendingJump: false,
  anim: 0, shield: false, boost: 0, invuln: 0,
  vx: 0, vy: 0, deadRot: 0, vr: 0,
};
let traps = [], pickups = [], parts = [], pops = [], clouds = [];
let genY = 420, genCloudY = -150;
let newBestFlag = false, savedThisRun = false, goShownAt = 0;

/* ========== Input ========== */
const input = {
  pointer: { held: false, t0: 0 },
  key:     { held: false, t0: 0 },
};
const holding = () => input.pointer.held || input.key.held;

function press(src) {
  unlockAudio();
  if (game.state !== 'playing' || game.paused) return;
  const s = input[src];
  if (s.held) return;
  s.held = true;
  s.t0 = performance.now();
  cat.everInput = true;
  cat.idle = 0;
}
function release(src) {
  const s = input[src];
  if (!s.held) return;
  s.held = false;
  const dur = performance.now() - s.t0;
  if (game.state === 'playing' && !game.paused && dur < TAP_MS) tryJump();
}
function releaseAll() {
  input.pointer.held = false;
  input.key.held = false;
}

function tryJump() {
  if (cat.state === 'climb') startJump();
  else if (cat.state === 'jump' && cat.jumpT / JUMP_T > 0.5) cat.pendingJump = true;
}
function startJump() {
  cat.state = 'jump';
  cat.jumpT = 0;
  cat.jx0 = cat.x;
  cat.jy0 = cat.y;
  cat.idle = 0;
  cat.slipVel = 0;
  sfx.jump();
  spawnPuff(cat.x, cat.y - 10, 5, 'rgba(255,255,255,0.55)');
}

canvas.addEventListener('pointerdown', e => { e.preventDefault(); press('pointer'); });
window.addEventListener('pointerup', () => release('pointer'));
window.addEventListener('pointercancel', () => releaseAll());
canvas.addEventListener('contextmenu', e => e.preventDefault());
window.addEventListener('blur', () => {
  releaseAll();
  if (game.state === 'playing') game.paused = true;
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.state === 'playing') { releaseAll(); game.paused = true; }
});

window.addEventListener('keydown', e => {
  if (e.target && e.target.tagName === 'INPUT') {
    if (e.key === 'Enter') saveScore();
    return;
  }
  if (e.code === 'KeyM') { toggleMute(); return; }
  if (e.code === 'KeyP' && (game.state === 'playing')) { game.paused = !game.paused; if (game.paused) releaseAll(); return; }
  if (game.state === 'menu' && (e.code === 'Space' || e.code === 'Enter')) {
    e.preventDefault();
    startGame();
    press('key');           // holding Space from the menu starts climbing immediately
    return;
  }
  if (game.state === 'gameover' &&
      (e.code === 'KeyR' || ((e.code === 'Space' || e.code === 'Enter') && performance.now() - goShownAt > 600))) {
    e.preventDefault();
    startGame();
    return;
  }
  if (e.repeat) return;
  if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
    e.preventDefault();
    press('key');
  }
});
window.addEventListener('keyup', e => {
  if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') release('key');
});

/* ========== World generation ========== */
function trapChance(h)  { return clamp(0.30 + h / 450, 0.30, 0.72); }
function trapSpacing(h) { return lerp(300, 165, clamp(h / 650, 0, 1)); }

function placeTrap(y) {
  let side = Math.random() < 0.5 ? -1 : 1;
  // fairness: never block both trees within one jump's worth of clearance
  const opposite = traps.find(t => t.side === -side && Math.abs(t.y - y) < JUMP_CLEAR);
  if (opposite) side = opposite.side;
  if (traps.some(t => t.side === side && Math.abs(t.y - y) < 90)) return;
  if (pickups.some(p => p.side === side && Math.abs(p.y - y) < 70)) return;
  const types = ['spikes', 'snake', 'bees'];
  traps.push({ side, y, type: types[(Math.random() * 3) | 0], seed: Math.random() * 100 });
}
function placePickup(y) {
  let side = Math.random() < 0.5 ? -1 : 1;
  if (traps.some(t => t.side === side && Math.abs(t.y - y) < 80)) side = -side;
  if (traps.some(t => t.side === side && Math.abs(t.y - y) < 80)) return;
  const r = Math.random();
  const type = r < 0.35 ? 'shield' : r < 0.7 ? 'catnip' : 'fish';
  pickups.push({ side, y, type, seed: Math.random() * 100 });
}
function generateWorld() {
  const topNeeded = cam.y + H + 300;
  while (genY < topNeeded) {
    const h = heightM(genY);
    const r = Math.random();
    if (r < trapChance(h)) placeTrap(genY);
    else if (r < trapChance(h) + 0.22) placePickup(genY);
    genY += trapSpacing(h) * (0.7 + Math.random() * 0.6);
  }
}
function generateClouds() {
  const need = cam.y * 0.55 + H + 250;
  while (genCloudY < need) {
    clouds.push({ wy: genCloudY, x01: Math.random(), s: 0.6 + Math.random() * 1.1, spd: 4 + Math.random() * 10 });
    genCloudY += 260 + Math.random() * 340;
  }
}
function pruneWorld() {
  traps = traps.filter(t => t.y > cam.y - 250);
  pickups = pickups.filter(p => p.y > cam.y - 250);
  clouds = clouds.filter(c => c.wy > cam.y * 0.55 - 250);
}

/* ========== Run lifecycle ========== */
function reset() {
  traps = []; pickups = []; parts = []; pops = []; clouds = [];
  cam.y = -60;
  genY = 420;
  genCloudY = -150;
  Object.assign(cat, {
    side: -1, y: 70, x: catXFor(-1), state: 'climb',
    idle: 0, slipVel: 0, slipTick: 0, everInput: false,
    jumpT: 0, pendingJump: false, anim: 0,
    shield: false, boost: 0, invuln: 0,
    vx: 0, vy: 0, deadRot: 0, vr: 0,
  });
  game.score = 0; game.bonus = 0; game.milestone = 0;
  game.shake = 0; game.paused = false; game.hintT = 6;
  newBestFlag = false; savedThisRun = false;
  generateWorld();
  generateClouds();
}
function startGame() {
  reset();
  game.state = 'playing';
  menuEl.classList.add('hidden');
  goEl.classList.add('hidden');
}
function die(reason) {
  if (game.state !== 'playing') return;
  game.state = 'dying';
  game.dieT = 0;
  game.dieDur = reason === 'fell' ? 0.7 : 1.1;
  const msgs = {
    spikes: 'Impaled on a thorn branch!',
    snake:  'Snake snack! Sssorry.',
    bees:   'Bee-trayed by a hive!',
    fell:   'Lost your grip and fell!',
  };
  game.dieReason = msgs[reason] || 'The forest wins this round.';
  cat.state = 'dead';
  cat.vx = -cat.side * (120 + Math.random() * 80);
  cat.vy = reason === 'fell' ? Math.min(cat.vy, -200) : 320;
  cat.vr = (Math.random() < 0.5 ? -1 : 1) * (5 + Math.random() * 4);
  game.shake = 13;
  releaseAll();
  sfx.death();
  spawnPuff(cat.x, cat.y, 12, 'rgba(220,220,230,0.7)');
}
function totalScore() { return game.score + game.bonus; }

/* ========== Update ========== */
function climbSpeed() {
  const s = BASE_CLIMB + Math.min(CLIMB_MAX, heightM(cat.y) * CLIMB_GAIN);
  return s * (cat.boost > 0 ? BOOST_MULT : 1);
}

function updateCat(dt) {
  if (cat.state === 'climb') {
    if (holding()) {
      const sp = climbSpeed();
      cat.y += sp * dt;
      cat.idle = 0;
      cat.slipVel = 0;
      cat.anim += dt * sp / 24;
      if (Math.random() < dt * 9) spawnLeaf(innerX(cat.side), cat.y - 14, -cat.side);
      if (cat.boost > 0 && Math.random() < dt * 22) spawnSpark(cat.x, cat.y - 16, '#7df0a0');
    } else if (cat.everInput) {
      cat.idle += dt;
      const grace = Math.max(0.55, 0.95 - heightM(cat.y) / 900);
      if (cat.boost > 0) cat.idle = 0;        // catnip cats never slip
      if (cat.idle > grace) {
        cat.slipVel = Math.min(cat.slipVel + SLIP_ACC * dt, SLIP_MAX);
        cat.y -= cat.slipVel * dt;
        cat.slipTick -= dt;
        if (cat.slipTick <= 0) {
          cat.slipTick = 0.16;
          sfx.slip();
          spawnScratch(innerX(cat.side), cat.y + 6, -cat.side);
        }
        if (Math.random() < dt * 6) spawnDrop(cat.x, cat.y - 24);
      }
    }
    // near the ground the cat just lands safely instead of "falling"
    if (cat.y < 16 && cam.y <= -50) { cat.y = 16; cat.slipVel = 0; }
    cat.x = catXFor(cat.side);

  } else if (cat.state === 'jump') {
    cat.jumpT += dt;
    const p = Math.min(1, cat.jumpT / JUMP_T);
    cat.x = lerp(cat.jx0, catXFor(-cat.side), easeInOut(p));
    cat.y = cat.jy0 + JUMP_RISE * p + JUMP_ARC * Math.sin(Math.PI * p);
    if (p >= 1) {
      cat.side *= -1;
      cat.state = 'climb';
      cat.idle = 0;
      cat.slipVel = 0;
      sfx.land();
      spawnPuff(cat.x, cat.y - 8, 4, 'rgba(255,255,255,0.4)');
      checkTraps();
      if (cat.pendingJump) { cat.pendingJump = false; if (cat.state === 'climb') startJump(); }
    }

  } else if (cat.state === 'dead') {
    cat.vy -= 1500 * dt;
    cat.y += cat.vy * dt;
    cat.x += cat.vx * dt;
    cat.deadRot += cat.vr * dt;
  }

  cat.boost = Math.max(0, cat.boost - dt);
  cat.invuln = Math.max(0, cat.invuln - dt);
}

function checkTraps() {
  if (cat.state !== 'climb' || cat.invuln > 0) return;
  for (let i = traps.length - 1; i >= 0; i--) {
    const t = traps[i];
    if (t.side === cat.side && Math.abs(t.y - cat.y) < TRAP_HIT) {
      if (cat.shield) {
        cat.shield = false;
        cat.invuln = 1.2;
        traps.splice(i, 1);
        game.shake = 8;
        sfx.shieldBreak();
        spawnShards(cat.x, cat.y);
        popText(cat.x, cat.y + 40, 'SHIELD!', '#69e6ff', 18);
      } else {
        die(t.type);
      }
      return;
    }
  }
}

function checkPickups() {
  if (cat.state !== 'climb') return;
  for (let i = pickups.length - 1; i >= 0; i--) {
    const p = pickups[i];
    if (p.side === cat.side && Math.abs(p.y - cat.y) < PICK_R) {
      pickups.splice(i, 1);
      const px = innerX(p.side) + (-p.side) * 20;
      if (p.type === 'shield') {
        if (cat.shield) { game.bonus += 10; popText(px, p.y, '+10', '#69e6ff', 16); }
        else { cat.shield = true; popText(px, p.y, 'SHIELD UP!', '#69e6ff', 16); }
        sfx.shieldUp();
      } else if (p.type === 'catnip') {
        cat.boost = BOOST_TIME;
        popText(px, p.y, 'CATNIP RUSH!', '#7df0a0', 16);
        sfx.boost();
      } else {
        game.bonus += FISH_BONUS;
        popText(px, p.y, `+${FISH_BONUS}`, '#ffd34d', 18);
        sfx.pickup();
      }
      spawnSparkBurst(px, p.y);
    }
  }
}

function step(dt) {
  game.time += dt;

  if (game.state === 'playing') {
    updateCat(dt);
    checkTraps();
    checkPickups();

    // camera ratchets upward only
    const target = cat.y - H * 0.40;
    if (target > cam.y) cam.y = lerp(cam.y, target, Math.min(1, dt * 6));
    cam.y = Math.max(cam.y, cat.y - H * 0.6);

    // fell off the bottom of the screen
    if (cat.y < cam.y - 30) die('fell');

    game.score = Math.max(game.score, Math.floor(heightM(cat.y)));
    const m = Math.floor(game.score / 100);
    if (m > game.milestone) {
      game.milestone = m;
      sfx.milestone();
      popText(W / 2, cat.y + 90, `${m * 100}m!`, '#ffd34d', 28);
    }

    game.hintT = Math.max(0, game.hintT - dt);
    generateWorld();
    generateClouds();
    pruneWorld();

  } else if (game.state === 'dying') {
    updateCat(dt);
    game.dieT += dt;
    if (game.dieT > game.dieDur) showGameOver();
  }

  // particles & popups always tick
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.life += dt;
    if (p.life > p.max) { parts.splice(i, 1); continue; }
    p.vy -= (p.grav || 0) * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.rot += (p.vr || 0) * dt;
  }
  for (let i = pops.length - 1; i >= 0; i--) {
    pops[i].t += dt;
    if (pops[i].t > pops[i].max) pops.splice(i, 1);
  }
  game.shake = Math.max(0, game.shake - dt * 22);
}

/* ========== Particles & popups ========== */
function addPart(p) {
  parts.push(p);
  if (parts.length > 300) parts.splice(0, parts.length - 300);
}
function spawnPuff(x, y, n, col) {
  for (let i = 0; i < n; i++) addPart({
    kind: 'puff', x: x + (Math.random() - 0.5) * 14, y: y + (Math.random() - 0.5) * 14,
    vx: (Math.random() - 0.5) * 60, vy: (Math.random() - 0.5) * 60,
    life: 0, max: 0.4 + Math.random() * 0.25, size: 4 + Math.random() * 5, col, rot: 0,
  });
}
function spawnLeaf(x, y, dir) {
  const cols = ['#5da93f', '#7bc04f', '#a3d36b', '#d9a13b'];
  addPart({
    kind: 'leaf', x, y, vx: dir * (30 + Math.random() * 50), vy: -20 - Math.random() * 40,
    life: 0, max: 0.7 + Math.random() * 0.5, size: 3 + Math.random() * 3,
    col: cols[(Math.random() * cols.length) | 0], rot: Math.random() * TAU, vr: 4 + Math.random() * 6, grav: 60,
  });
}
function spawnSpark(x, y, col) {
  addPart({
    kind: 'spark', x: x + (Math.random() - 0.5) * 20, y: y + (Math.random() - 0.5) * 10,
    vx: (Math.random() - 0.5) * 50, vy: -40 - Math.random() * 60,
    life: 0, max: 0.35 + Math.random() * 0.2, size: 2 + Math.random() * 2, col, rot: 0,
  });
}
function spawnSparkBurst(x, y) {
  for (let i = 0; i < 10; i++) {
    const a = Math.random() * TAU, sp = 50 + Math.random() * 110;
    addPart({
      kind: 'spark', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
      life: 0, max: 0.4 + Math.random() * 0.3, size: 2 + Math.random() * 2.5, col: '#ffe27a', rot: 0,
    });
  }
}
function spawnShards(x, y) {
  for (let i = 0; i < 12; i++) {
    const a = Math.random() * TAU, sp = 90 + Math.random() * 150;
    addPart({
      kind: 'shard', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
      life: 0, max: 0.5, size: 3 + Math.random() * 3, col: '#69e6ff',
      rot: Math.random() * TAU, vr: 8, grav: 300,
    });
  }
}
function spawnDrop(x, y) {
  addPart({
    kind: 'drop', x: x + (Math.random() - 0.5) * 16, y,
    vx: (Math.random() - 0.5) * 30, vy: 30,
    life: 0, max: 0.6, size: 2.5, col: '#9fd9ff', rot: 0, grav: 500,
  });
}
function spawnScratch(x, y, dir) {
  addPart({
    kind: 'scratch', x: x + dir * 6, y, vx: dir * 10, vy: 60,
    life: 0, max: 0.3, size: 8, col: 'rgba(255,255,255,0.7)', rot: 0,
  });
}
function popText(x, y, txt, col, size) {
  pops.push({ x, y, txt, col, size, t: 0, max: 1.1 });
}

/* ========== Render ========== */
const SKY = [
  { h: 0,    top: '#8ed1ec', bot: '#e3f6fb' },
  { h: 250,  top: '#ffb480', bot: '#ffe3b3' },
  { h: 500,  top: '#5b4a8a', bot: '#c98ba8' },
  { h: 800,  top: '#1c2350', bot: '#3c3866' },
  { h: 1400, top: '#05060f', bot: '#171a33' },
];
function skyColors(h) {
  let i = 0;
  while (i < SKY.length - 2 && h > SKY[i + 1].h) i++;
  const a = SKY[i], b = SKY[i + 1];
  const t = clamp((h - a.h) / (b.h - a.h), 0, 1);
  return { top: lerpColor(a.top, b.top, t), bot: lerpColor(a.bot, b.bot, t) };
}

function render() {
  const hMid = Math.max(0, heightM(cam.y + H / 2));
  const nf = clamp((hMid - 450) / 350, 0, 1);   // night factor

  let shx = 0, shy = 0;
  if (game.shake > 0) {
    shx = (Math.random() - 0.5) * game.shake;
    shy = (Math.random() - 0.5) * game.shake;
  }

  // sky
  const sky = skyColors(hMid);
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, sky.top);
  grad.addColorStop(1, sky.bot);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  drawStars(nf);
  drawMoon(nf);

  ctx.save();
  ctx.translate(shx, shy);
  drawClouds(nf);
  drawGround();
  drawTree(-1);
  drawTree(1);
  drawSigns();
  for (const t of traps) drawTrap(t);
  for (const p of pickups) drawPickup(p);
  drawParticles();
  drawCat();
  drawPops();
  ctx.restore();

  if (nf > 0) {
    ctx.fillStyle = `rgba(8,8,30,${nf * 0.20})`;
    ctx.fillRect(0, 0, W, H);
  }

  drawHUD();
}

function drawStars(nf) {
  if (nf <= 0) return;
  const wrapH = H + 60;
  for (let i = 0; i < 90; i++) {
    const x = hash2(i, 1) * W;
    const sy = mod(hash2(i, 2) * wrapH + cam.y * 0.12, wrapH) - 30;
    const tw = 0.5 + 0.5 * Math.sin(game.time * 2 + i * 7.3);
    ctx.fillStyle = `rgba(255,255,240,${(nf * (0.25 + 0.6 * tw)).toFixed(3)})`;
    const s = 1 + hash2(i, 3) * 1.4;
    ctx.fillRect(x, sy, s, s);
  }
}
function drawMoon(nf) {
  if (nf <= 0.05) return;
  const mx = W * 0.8, my = H * 0.2;
  ctx.globalAlpha = nf;
  ctx.fillStyle = '#f4f1de';
  ctx.beginPath(); ctx.arc(mx, my, 32, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(190,186,160,0.6)';
  ctx.beginPath(); ctx.arc(mx - 10, my - 6, 6, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc(mx + 8, my + 10, 4, 0, TAU); ctx.fill();
  ctx.globalAlpha = 1;
}
function drawClouds(nf) {
  const alpha = 0.85 * (1 - nf * 0.7);
  for (const c of clouds) {
    const sy = H - (c.wy - cam.y * 0.55);
    if (sy < -90 || sy > H + 90) continue;
    const cx = mod(c.x01 * W + game.time * c.spd, W + 260) - 130;
    const s = c.s;
    ctx.fillStyle = `rgba(255,255,255,${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(cx, sy, 36 * s, 14 * s, 0, 0, TAU);
    ctx.ellipse(cx - 24 * s, sy + 4 * s, 20 * s, 10 * s, 0, 0, TAU);
    ctx.ellipse(cx + 24 * s, sy + 3 * s, 22 * s, 11 * s, 0, 0, TAU);
    ctx.ellipse(cx + 4 * s, sy - 9 * s, 20 * s, 11 * s, 0, 0, TAU);
    ctx.fill();
  }
}
function drawGround() {
  const gy = screenY(0);
  if (gy < -40 || gy > H + 80) return;
  // dirt
  ctx.fillStyle = '#4c3a26';
  ctx.fillRect(0, gy, W, H - gy + 10);
  // grass
  ctx.fillStyle = '#4f8f3a';
  ctx.fillRect(0, gy - 8, W, 14);
  ctx.fillStyle = '#5fa548';
  for (let i = 0; i < 30; i++) {
    const x = hash2(i, 11) * W;
    const h2 = 5 + hash2(i, 12) * 9;
    ctx.fillRect(x, gy - 8 - h2, 3, h2);
  }
  // root flares at tree bases
  ctx.fillStyle = '#46311f';
  for (const xc of [treeXL, treeXR]) {
    ctx.beginPath();
    ctx.moveTo(xc - trunkW / 2 - 16, gy - 2);
    ctx.lineTo(xc - trunkW / 2 + 6, gy - 30);
    ctx.lineTo(xc + trunkW / 2 - 6, gy - 30);
    ctx.lineTo(xc + trunkW / 2 + 16, gy - 2);
    ctx.closePath();
    ctx.fill();
  }
}

function drawTree(side) {
  const xc = side < 0 ? treeXL : treeXR;
  const half = trunkW / 2;

  // branches behind the trunk, pointing away from the play area
  const BSEG = 240;
  const segA = Math.floor((cam.y - 80) / BSEG), segB = Math.floor((cam.y + H + 80) / BSEG);
  for (let s = segA; s <= segB; s++) {
    const r = hash2(s, side * 29);
    if (r > 0.55) continue;
    const by = screenY(s * BSEG + r * 160);
    const bx = xc + side * half;
    const len = 30 + hash2(s, side * 31) * 36;
    const tip = bx + side * len, tipY = by - 8 - hash2(s, side * 37) * 16;
    ctx.strokeStyle = '#4a3320';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(bx + side * len * 0.5, by - 4, tip, tipY);
    ctx.stroke();
    const greens = ['#3f7d33', '#4f9440', '#62a851'];
    for (let k = 0; k < 3; k++) {
      ctx.fillStyle = greens[k];
      const lr = 14 + hash2(s, side * (41 + k)) * 10 - k * 2;
      ctx.beginPath();
      ctx.arc(tip + side * (k * 6 - 4), tipY - k * 5, lr, 0, TAU);
      ctx.fill();
    }
  }

  // trunk
  const g = ctx.createLinearGradient(xc - half, 0, xc + half, 0);
  if (side < 0) { g.addColorStop(0, '#3c2a1a'); g.addColorStop(0.55, '#5e422a'); g.addColorStop(1, '#7a5a36'); }
  else { g.addColorStop(0, '#7a5a36'); g.addColorStop(0.45, '#5e422a'); g.addColorStop(1, '#3c2a1a'); }
  ctx.fillStyle = g;
  ctx.fillRect(xc - half, -10, trunkW, H + 20);
  ctx.strokeStyle = 'rgba(20,12,5,0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(xc - half, -10); ctx.lineTo(xc - half, H + 10);
  ctx.moveTo(xc + half, -10); ctx.lineTo(xc + half, H + 10);
  ctx.stroke();

  // bark detail, deterministic per world segment
  const SEG = 44;
  const a = Math.floor((cam.y - 60) / SEG), b = Math.floor((cam.y + H + 60) / SEG);
  ctx.strokeStyle = 'rgba(35,22,10,0.4)';
  ctx.lineWidth = 2;
  for (let s = a; s <= b; s++) {
    const r = hash2(s, side * 7);
    const yy = screenY(s * SEG + r * 30);
    const xo = (hash2(s, side * 13) - 0.5) * trunkW * 0.45;
    ctx.beginPath();
    ctx.moveTo(xc + xo - trunkW * 0.18, yy);
    ctx.quadraticCurveTo(xc + xo, yy + 5 + r * 6, xc + xo + trunkW * 0.18, yy);
    ctx.stroke();
    if (r > 0.91) {
      ctx.fillStyle = 'rgba(30,18,8,0.55)';
      ctx.beginPath();
      ctx.ellipse(xc + xo, yy + 10, 5, 7, 0, 0, TAU);
      ctx.fill();
    }
  }
}

function drawSigns() {
  const span = 100 * PX_PER_M;
  const mA = Math.max(1, Math.floor(cam.y / span));
  const mB = Math.floor((cam.y + H + 40) / span) + 1;
  for (let m = mA; m <= mB; m++) {
    const wy = m * span;
    const sy = screenY(wy);
    if (sy < -40 || sy > H + 40) continue;
    const side = m % 2 ? 1 : -1;
    const ix = innerX(side), dir = -side;
    ctx.fillStyle = '#6b4a28';
    ctx.fillRect(ix + dir * 4 - 2, sy - 2, 4 + Math.abs(dir) * 10, 4); // peg
    const px = ix + dir * 30;
    ctx.fillStyle = '#8a6238';
    ctx.strokeStyle = '#54391e';
    ctx.lineWidth = 2;
    const w2 = 27, h2 = 11;
    ctx.beginPath();
    ctx.roundRect(px - w2, sy - h2, w2 * 2, h2 * 2, 4);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff3d6';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${m * 100}m`, px, sy + 1);
  }
}

function drawTrap(t) {
  const sy = screenY(t.y);
  if (sy < -70 || sy > H + 70) return;
  const ix = innerX(t.side);
  const time = game.time;

  // danger glow
  const pulse = 0.16 + 0.07 * Math.sin(time * 5 + t.seed);
  const gx = ix + (-t.side) * 16;
  const rg = ctx.createRadialGradient(gx, sy, 4, gx, sy, 44);
  rg.addColorStop(0, `rgba(255,70,60,${pulse.toFixed(3)})`);
  rg.addColorStop(1, 'rgba(255,70,60,0)');
  ctx.fillStyle = rg;
  ctx.beginPath(); ctx.arc(gx, sy, 44, 0, TAU); ctx.fill();

  ctx.save();
  ctx.translate(ix, sy);
  ctx.scale(-t.side, 1);    // local +x always points into the play area

  if (t.type === 'spikes') {
    ctx.fillStyle = '#5a3d23';
    ctx.beginPath(); ctx.roundRect(-4, -5, 34, 10, 4); ctx.fill();
    ctx.fillStyle = '#33241a';
    for (let i = 0; i < 3; i++) {
      const bx = 4 + i * 10;
      ctx.beginPath();
      ctx.moveTo(bx, -4); ctx.lineTo(bx + 4, -17); ctx.lineTo(bx + 8, -4);
      ctx.closePath(); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(bx, 4); ctx.lineTo(bx + 4, 17); ctx.lineTo(bx + 8, 4);
      ctx.closePath(); ctx.fill();
    }
  } else if (t.type === 'snake') {
    const bob = Math.sin(time * 3 + t.seed) * 3;
    ctx.fillStyle = '#3f8f3f';
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.ellipse(4 + i * 2, -8 + i * 8, 11 - i, 6, 0, 0, TAU);
      ctx.fill();
    }
    ctx.strokeStyle = '#3f8f3f';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(8, 8);
    ctx.quadraticCurveTo(18, 6, 24, bob);
    ctx.stroke();
    ctx.fillStyle = '#4da34d';
    ctx.beginPath(); ctx.ellipse(26, bob - 1, 7, 5, 0.2, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ffd34d';
    ctx.beginPath(); ctx.arc(28, bob - 3, 1.6, 0, TAU); ctx.fill();
    if (Math.sin(time * 7 + t.seed) > 0.4) {
      ctx.strokeStyle = '#e23b3b';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(33, bob - 1); ctx.lineTo(38, bob - 2);
      ctx.moveTo(38, bob - 2); ctx.lineTo(40, bob - 4);
      ctx.moveTo(38, bob - 2); ctx.lineTo(40, bob);
      ctx.stroke();
    }
  } else { // bees
    ctx.strokeStyle = '#4a3320';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(-2, -16); ctx.lineTo(10, -12); ctx.stroke();
    ctx.fillStyle = '#c9a35c';
    ctx.beginPath(); ctx.ellipse(12, 0, 11, 13, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#8a6a34';
    ctx.lineWidth = 2;
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath(); ctx.ellipse(12, i * 5, 10 - Math.abs(i) * 2, 3, 0, 0, Math.PI); ctx.stroke();
    }
    ctx.fillStyle = '#3a2a14';
    ctx.beginPath(); ctx.arc(12, 9, 3, 0, TAU); ctx.fill();
    for (let k = 0; k < 3; k++) {
      const a = time * 3 + t.seed + k * 2.1;
      const bx = 12 + Math.cos(a) * (18 + k * 4);
      const by = Math.sin(a * 1.3) * (14 + k * 3);
      ctx.fillStyle = '#ffd34d';
      ctx.beginPath(); ctx.ellipse(bx, by, 3.4, 2.4, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#3a2a14';
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(bx - 1, by - 2.4); ctx.lineTo(bx - 1, by + 2.4); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.beginPath(); ctx.ellipse(bx - 1, by - 3.4, 2, 1.2, 0, 0, TAU); ctx.fill();
    }
  }
  ctx.restore();
}

function drawPickup(p) {
  const sy = screenY(p.y);
  if (sy < -60 || sy > H + 60) return;
  const px = innerX(p.side) + (-p.side) * 20;
  const bob = Math.sin(game.time * 3 + p.seed) * 4;
  const y = sy + bob;

  const pulse = 0.14 + 0.06 * Math.sin(game.time * 4 + p.seed);
  const rg = ctx.createRadialGradient(px, y, 2, px, y, 30);
  rg.addColorStop(0, `rgba(255,255,220,${(pulse + 0.08).toFixed(3)})`);
  rg.addColorStop(1, 'rgba(255,255,220,0)');
  ctx.fillStyle = rg;
  ctx.beginPath(); ctx.arc(px, y, 30, 0, TAU); ctx.fill();

  ctx.save();
  ctx.translate(px, y);
  if (p.type === 'shield') {
    ctx.strokeStyle = '#69e6ff';
    ctx.lineWidth = 2.5;
    ctx.fillStyle = 'rgba(105,230,255,0.18)';
    ctx.beginPath(); ctx.arc(0, 0, 13, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#bdf3ff';
    ctx.beginPath();
    ctx.moveTo(0, -7); ctx.lineTo(6, -3); ctx.lineTo(6, 2);
    ctx.quadraticCurveTo(6, 8, 0, 10);
    ctx.quadraticCurveTo(-6, 8, -6, 2);
    ctx.lineTo(-6, -3); ctx.closePath(); ctx.fill();
  } else if (p.type === 'catnip') {
    ctx.fillStyle = '#5fc262';
    for (let k = 0; k < 3; k++) {
      ctx.save();
      ctx.rotate(k * 2.1 + 0.4);
      ctx.beginPath(); ctx.ellipse(0, -8, 4.5, 9, 0, 0, TAU); ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = '#8ce08f';
    ctx.beginPath(); ctx.arc(0, 0, 3.5, 0, TAU); ctx.fill();
  } else { // fish
    ctx.fillStyle = '#ffc83d';
    ctx.beginPath();
    ctx.ellipse(-2, 0, 10, 6, 0, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(7, 0); ctx.lineTo(14, -6); ctx.lineTo(14, 6);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#332200';
    ctx.beginPath(); ctx.arc(-7, -1.5, 1.5, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#e8a91f';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(-1, 0, 5, -0.6, 0.9); ctx.stroke();
  }
  ctx.restore();
}

function drawParticles() {
  for (const p of parts) {
    const sy = screenY(p.y);
    if (sy < -30 || sy > H + 30) continue;
    const f = 1 - p.life / p.max;
    if (p.kind === 'puff') {
      ctx.globalAlpha = f * 0.55;
      ctx.fillStyle = p.col;
      ctx.beginPath(); ctx.arc(p.x, sy, p.size * (1.6 - f * 0.6), 0, TAU); ctx.fill();
    } else if (p.kind === 'leaf') {
      ctx.globalAlpha = f;
      ctx.fillStyle = p.col;
      ctx.save();
      ctx.translate(p.x, sy);
      ctx.rotate(p.rot);
      ctx.fillRect(-p.size, -p.size / 2, p.size * 2, p.size);
      ctx.restore();
    } else if (p.kind === 'spark') {
      ctx.globalAlpha = f;
      ctx.fillStyle = p.col;
      ctx.beginPath(); ctx.arc(p.x, sy, p.size * f + 0.5, 0, TAU); ctx.fill();
    } else if (p.kind === 'shard') {
      ctx.globalAlpha = f;
      ctx.fillStyle = p.col;
      ctx.save();
      ctx.translate(p.x, sy);
      ctx.rotate(p.rot);
      ctx.beginPath();
      ctx.moveTo(0, -p.size); ctx.lineTo(p.size * 0.7, p.size); ctx.lineTo(-p.size * 0.7, p.size);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    } else if (p.kind === 'drop') {
      ctx.globalAlpha = f;
      ctx.fillStyle = p.col;
      ctx.beginPath(); ctx.arc(p.x, sy, p.size, 0, TAU); ctx.fill();
    } else if (p.kind === 'scratch') {
      ctx.globalAlpha = f * 0.8;
      ctx.strokeStyle = p.col;
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(p.x, sy - p.size / 2); ctx.lineTo(p.x, sy + p.size / 2); ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

function drawPops() {
  for (const p of pops) {
    const f = 1 - p.t / p.max;
    ctx.globalAlpha = Math.min(1, f * 2);
    ctx.font = `800 ${p.size}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const y = screenY(p.y) - p.t * 36;
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(10,12,30,0.7)';
    ctx.strokeText(p.txt, p.x, y);
    ctx.fillStyle = p.col;
    ctx.fillText(p.txt, p.x, y);
  }
  ctx.globalAlpha = 1;
}

function drawCat() {
  const c = cat;
  const sx = c.x, sy = screenY(c.y);
  const t = game.time;
  const climbing = c.state === 'climb' && holding();
  const slipping = c.state === 'climb' && c.slipVel > 0;

  ctx.save();
  ctx.translate(sx, sy);

  // shield bubble (drawn unflipped, behind the cat flip is irrelevant for a circle)
  if (c.shield && c.state !== 'dead') {
    ctx.globalAlpha = 0.30 + 0.10 * Math.sin(t * 5);
    ctx.fillStyle = '#69e6ff';
    ctx.beginPath(); ctx.arc(0, 0, 28, 0, TAU); ctx.fill();
    ctx.globalAlpha = 0.7;
    ctx.strokeStyle = '#bdf3ff';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 28, 0, TAU); ctx.stroke();
    ctx.globalAlpha = 1;
  }

  const f = c.state === 'jump' ? -c.side : c.side;
  ctx.scale(f, 1);          // cat is drawn facing +x (toward its trunk)
  if (c.state === 'dead') ctx.rotate(c.deadRot);
  else if (c.state === 'jump') ctx.rotate(0.18);
  else if (slipping) ctx.rotate(-0.12);

  if (c.invuln > 0 && Math.floor(t * 14) % 2 === 0) ctx.globalAlpha = 0.45;

  const phase = c.anim;
  const swing = climbing ? Math.sin(phase * 2.2) * 4 : 0;
  const breathe = climbing ? 0 : Math.sin(t * 3) * 1.2;

  const BODY = '#23263a', BODY2 = '#1a1c2c', BELLY = '#454a6b';

  // tail
  ctx.strokeStyle = BODY2;
  ctx.lineCap = 'round';
  ctx.lineWidth = 7;
  const tw = Math.sin(t * 6 + phase) * (c.state === 'jump' ? 2 : 6);
  ctx.beginPath();
  ctx.moveTo(-8, 10);
  ctx.quadraticCurveTo(-22, 4 + tw, -27, -8 + tw * 1.4);
  ctx.stroke();

  // hind legs
  ctx.fillStyle = BODY2;
  ctx.beginPath(); ctx.ellipse(-3, 17 - swing * 0.6, 5.5, 7, 0.3, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.ellipse(4, 18 + swing * 0.6, 5.5, 7, -0.2, 0, TAU); ctx.fill();

  // body
  ctx.fillStyle = BODY;
  ctx.beginPath(); ctx.ellipse(0, 7 + breathe * 0.4, 12, 14.5, 0.12, 0, TAU); ctx.fill();
  ctx.fillStyle = BELLY;
  ctx.beginPath(); ctx.ellipse(3, 9 + breathe * 0.4, 6, 9, 0.12, 0, TAU); ctx.fill();

  // head
  const hy = -13 + breathe;
  ctx.fillStyle = BODY;
  ctx.beginPath(); ctx.arc(3, hy, 10, 0, TAU); ctx.fill();
  // ears
  ctx.beginPath();
  ctx.moveTo(-4.5, hy - 6); ctx.lineTo(-7, hy - 16); ctx.lineTo(0.5, hy - 9.5);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(5, hy - 9.5); ctx.lineTo(10, hy - 16.5); ctx.lineTo(11.5, hy - 5);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#d98ca0';
  ctx.beginPath();
  ctx.moveTo(-4.6, hy - 8.4); ctx.lineTo(-5.8, hy - 13.6); ctx.lineTo(-1.7, hy - 9.6);
  ctx.closePath(); ctx.fill();

  // headband
  ctx.fillStyle = '#e23b3b';
  ctx.fillRect(-7.5, hy - 7, 20, 4.6);
  // ribbons fluttering behind
  ctx.strokeStyle = '#e23b3b';
  ctx.lineWidth = 3;
  const fl = Math.sin(t * 8) * 3;
  ctx.beginPath();
  ctx.moveTo(-7, hy - 4.5);
  ctx.quadraticCurveTo(-15, hy - 2 + fl, -20, hy + 2 + fl * 1.4);
  ctx.moveTo(-7, hy - 4.5);
  ctx.quadraticCurveTo(-14, hy + 3 - fl, -19, hy + 8 - fl);
  ctx.stroke();

  // face
  if (c.state === 'dead') {
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.8;
    for (const ex of [1, 8]) {
      ctx.beginPath();
      ctx.moveTo(ex - 2, hy - 1); ctx.lineTo(ex + 2, hy + 3);
      ctx.moveTo(ex + 2, hy - 1); ctx.lineTo(ex - 2, hy + 3);
      ctx.stroke();
    }
  } else if (slipping) {
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(2, hy + 1, 3.2, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(9, hy + 1, 3.2, 0, TAU); ctx.fill();
    ctx.fillStyle = '#1a1c2c';
    ctx.beginPath(); ctx.arc(2.6, hy + 1.4, 1.5, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(9.6, hy + 1.4, 1.5, 0, TAU); ctx.fill();
  } else {
    ctx.fillStyle = '#8fe87f';
    ctx.beginPath(); ctx.ellipse(2, hy + 0.5, 2.6, 3.1, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(9, hy + 0.5, 2.6, 3.1, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#10240e';
    ctx.beginPath(); ctx.ellipse(2.8, hy + 0.7, 1.1, 2.2, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(9.8, hy + 0.7, 1.1, 2.2, 0, 0, TAU); ctx.fill();
  }
  // nose + whiskers
  ctx.fillStyle = '#d98ca0';
  ctx.beginPath(); ctx.arc(12, hy + 4.5, 1.4, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(12, hy + 5.5); ctx.lineTo(17, hy + 4);
  ctx.moveTo(12, hy + 6.5); ctx.lineTo(17, hy + 7.5);
  ctx.stroke();

  // front paws reaching to the trunk
  ctx.fillStyle = BODY;
  if (c.state === 'jump') {
    ctx.beginPath(); ctx.ellipse(14, -5, 4.5, 4, 0.4, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(13, 4, 4.5, 4, 0.2, 0, TAU); ctx.fill();
  } else {
    ctx.beginPath(); ctx.arc(11.5, -2 + swing, 4.2, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(11.5, 7 - swing, 4.2, 0, TAU); ctx.fill();
  }

  ctx.globalAlpha = 1;

  // panic mark while slipping
  if (slipping) {
    ctx.scale(f, 1);   // unflip so it reads consistently
    ctx.font = '800 22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff5544';
    ctx.strokeStyle = 'rgba(10,12,30,0.7)';
    ctx.lineWidth = 4;
    ctx.strokeText('!', 0, -40);
    ctx.fillText('!', 0, -40);
  }

  ctx.restore();
}

function drawHUD() {
  if (game.state === 'menu') return;

  // height
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = '800 42px system-ui, sans-serif';
  ctx.lineWidth = 7;
  ctx.strokeStyle = 'rgba(10,12,30,0.65)';
  const sc = `${totalScore()} m`;
  ctx.strokeText(sc, W / 2, 18);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(sc, W / 2, 18);

  ctx.font = '700 14px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.lineWidth = 4;
  const bestTxt = `BEST ${Math.max(game.best, totalScore())}`;
  ctx.strokeText(bestTxt, W - 14, 16);
  ctx.fillStyle = '#ffd34d';
  ctx.fillText(bestTxt, W - 14, 16);

  if (muted) {
    ctx.textAlign = 'left';
    ctx.font = '14px system-ui, sans-serif';
    ctx.fillText('🔇', 12, 16);
  }

  // status icons
  let iy = 68;
  ctx.textAlign = 'center';
  if (cat.shield) {
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillText('🛡️', W / 2 - (cat.boost > 0 ? 30 : 0), iy);
  }
  if (cat.boost > 0) {
    const bw = 70, bx = W / 2 - bw / 2 + (cat.shield ? 14 : 0);
    ctx.font = '14px system-ui, sans-serif';
    ctx.fillText('🍃', bx - 14, iy);
    ctx.fillStyle = 'rgba(10,12,30,0.5)';
    ctx.fillRect(bx, iy + 4, bw, 7);
    ctx.fillStyle = '#7df0a0';
    ctx.fillRect(bx, iy + 4, bw * (cat.boost / BOOST_TIME), 7);
  }

  // first-run hint
  if (game.hintT > 0 && game.state === 'playing') {
    ctx.globalAlpha = Math.min(1, game.hintT / 1.5);
    ctx.font = '700 16px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 5;
    const hint = 'HOLD to climb  ·  TAP to switch trees';
    ctx.strokeText(hint, W / 2, H - 64);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(hint, W / 2, H - 64);
    ctx.globalAlpha = 1;
  }

  if (game.paused) {
    ctx.fillStyle = 'rgba(8,10,25,0.55)';
    ctx.fillRect(0, 0, W, H);
    ctx.font = '800 30px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 6;
    ctx.strokeText('PAUSED', W / 2, H / 2 - 10);
    ctx.fillStyle = '#fff';
    ctx.fillText('PAUSED', W / 2, H / 2 - 10);
    ctx.font = '700 14px system-ui, sans-serif';
    ctx.fillStyle = '#c9d0ef';
    ctx.fillText('press P to resume', W / 2, H / 2 + 22);
  }
}

/* ========== Leaderboard / menus ========== */
const $ = id => document.getElementById(id);
const menuEl = $('menu'), goEl = $('gameover');
const menuBest = $('menu-best'), menuLb = $('menu-lb');
const goScore = $('go-score'), goReason = $('go-reason'), goNewBest = $('go-newbest');
const goLb = $('go-lb'), nameRow = $('namerow'), nameInput = $('name');

function loadLB() {
  try { return JSON.parse(load('nc_lb', '[]')) || []; } catch (e) { return []; }
}
function saveLB(lb) { store('nc_lb', JSON.stringify(lb)); }
function qualifies(score) {
  if (score < 5) return false;
  const lb = loadLB();
  return lb.length < 10 || score > lb[lb.length - 1].score;
}
function renderLB(el, highlightName, highlightScore) {
  const lb = loadLB();
  el.innerHTML = '';
  lb.slice(0, 8).forEach((e, i) => {
    const li = document.createElement('li');
    if (e.name === highlightName && e.score === highlightScore) li.className = 'me';
    const rank = document.createElement('span'); rank.className = 'rank'; rank.textContent = `${i + 1}.`;
    const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = e.name;
    const sc = document.createElement('span'); sc.className = 'sc'; sc.textContent = `${e.score} m`;
    li.append(rank, nm, sc);
    el.appendChild(li);
  });
}
function saveScore() {
  if (savedThisRun || game.state !== 'gameover') return;
  const name = (nameInput.value.trim() || 'NINJA').toUpperCase().slice(0, 10);
  store('nc_name', name);
  const lb = loadLB();
  lb.push({ name, score: totalScore(), date: Date.now() });
  lb.sort((a, b) => b.score - a.score);
  saveLB(lb.slice(0, 10));
  savedThisRun = true;
  nameRow.classList.add('hidden');
  renderLB(goLb, name, totalScore());
}

function showMenu() {
  menuBest.textContent = game.best;
  renderLB(menuLb);
  menuEl.classList.remove('hidden');
  goEl.classList.add('hidden');
  game.state = 'menu';
}
function showGameOver() {
  game.state = 'gameover';
  goShownAt = performance.now();
  const score = totalScore();
  if (score > game.best) {
    game.best = score;
    store('nc_best', String(game.best));
    newBestFlag = true;
  }
  goScore.textContent = score;
  goReason.textContent = game.dieReason;
  goNewBest.classList.toggle('hidden', !newBestFlag);
  if (qualifies(score)) {
    nameInput.value = load('nc_name', 'NINJA');
    nameRow.classList.remove('hidden');
  } else {
    nameRow.classList.add('hidden');
  }
  renderLB(goLb);
  goEl.classList.remove('hidden');
}

function toggleMute() {
  muted = !muted;
  store('nc_muted', muted ? '1' : '0');
  updateMuteBtn();
}
function updateMuteBtn() {
  $('btn-mute').textContent = muted ? '🔇 SOUND OFF' : '🔊 SOUND ON';
}

$('btn-start').addEventListener('click', () => { unlockAudio(); startGame(); });
$('btn-again').addEventListener('click', () => { unlockAudio(); startGame(); });
$('btn-mute').addEventListener('click', toggleMute);
$('btn-save').addEventListener('click', saveScore);
updateMuteBtn();
reset();          // position the cat & world behind the menu
showMenu();

/* ========== Main loop ========== */
let last = performance.now();
function frame(now) {
  let dt = Math.min(0.033, (now - last) / 1000);
  last = now;
  if (!game.paused) {
    step(dt * (game.state === 'dying' ? 0.55 : 1));
  }
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

/* debug handle for testing */
window.__nc = { game, cat, cam, startGame, die, step, render, traps: () => traps, pickups: () => pickups };

})();
