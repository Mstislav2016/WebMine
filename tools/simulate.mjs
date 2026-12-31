// Headless gameplay simulation: drives the real Game loop through a full
// playthrough (tram -> lab -> cascade -> lambda core -> teleporter) and
// reports exceptions, stuck spots and state problems.
// Run: node tools/simulate.mjs

class FakeEl {
  constructor(id = '') {
    this.id = id;
    this.style = { setProperty() {}, removeProperty() {} };
    this.textContent = '';
    this.innerHTML = '';
    this.dataset = {};
    this.children = [];
    this.classList = {
      _s: new Set(),
      add(...c) { c.forEach(x => this._s.add(x)); },
      remove(...c) { c.forEach(x => this._s.delete(x)); },
      toggle(c, v) { if (v === undefined) v = !this._s.has(c); v ? this._s.add(c) : this._s.delete(c); return v; },
      contains(c) { return this._s.has(c); },
    };
    this._listeners = {};
  }
  addEventListener(t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); }
  removeEventListener() {}
  appendChild(c) { this.children.push(c); return c; }
  querySelectorAll() { return []; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 1280, height: 720 }; }
  getContext() { return null; }
  setAttribute() {}
  focus() {}
}

const noop = () => {};
function make2dCtx(cv) {
  const grad = { addColorStop: noop };
  return {
    canvas: cv, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, font: '10px sans-serif',
    textAlign: 'left', textBaseline: 'alphabetic', globalAlpha: 1,
    beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, arc: noop, rect: noop,
    fill: noop, stroke: noop, fillRect: noop, strokeRect: noop, clearRect: noop,
    fillText: noop, strokeText: noop, save: noop, restore: noop, translate: noop,
    rotate: noop, scale: noop, clip: noop, drawImage: noop, putImageData: noop,
    createLinearGradient: () => grad, createRadialGradient: () => grad, createPattern: () => null,
    measureText: () => ({ width: 10 }),
    getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h }),
  };
}

const els = new Map();
const getEl = (id) => { if (!els.has(id)) els.set(id, new FakeEl(id)); return els.get(id); };
// weapon slot strip needs children with dataset
const slots = getEl('weapon-slots');
['crowbar', 'pistol', 'shotgun', 'mp5', 'grenade', 'rpg'].forEach((wid, i) => {
  const el = new FakeEl('slot' + i);
  el.dataset = { slot: String(i + 1), wid };
  slots.children.push(el);
});

global.document = {
  readyState: 'complete',
  getElementById: (id) => (id === 'game' ? gameCanvas : getEl(id)),
  createElement: (tag) => {
    if (tag === 'canvas') { const cv = { width: 1, height: 1, tagName: 'CANVAS', getContext: () => make2dCtx(cv), addEventListener: noop, style: {} }; return cv; }
    return new FakeEl(tag);
  },
  createElementNS: (ns, t) => global.document.createElement(t),
  querySelectorAll: () => [],
  addEventListener: noop,
  exitPointerLock: noop,
  pointerLockElement: null,
  body: new FakeEl('body'),
};
const gameCanvas = new FakeEl('game');
gameCanvas.requestPointerLock = () => {};
gameCanvas.addEventListener = noop;
gameCanvas.getContext = () => null;
gameCanvas.style = {};

global.window = global;
global.self = global;
global.innerWidth = 1280;
global.innerHeight = 720;
global.devicePixelRatio = 1;
global.addEventListener = noop;
global.removeEventListener = noop;
global.requestAnimationFrame = () => 0;
global.speechSynthesis = { speak: noop, cancel: noop, getVoices: () => [] };
global.AudioContext = undefined;
global.webkitAudioContext = undefined;

global.__BLACKMESA_HEADLESS__ = true;
const { Game } = await import('../src/main.js');

const errors = [];
const origError = console.error;
console.error = (...a) => { errors.push(a.map(String).join(' ')); origError('  [captured]', ...a); };

const game = new Game({ headless: true });
console.log('game constructed');

const DT = 1 / 60;
let frames = 0;
function run(seconds, note = '') {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    try { game.tick(DT, performance.now()); }
    catch (e) {
      errors.push(`tick error${note ? ' @' + note : ''}: ${e.message}\n${(e.stack || '').split('\n')[1] || ''}`);
      throw e;
    }
    frames++;
  }
}

function moveTo(x, z, seconds = 20) {
  // walk toward a target using the real movement code
  const p = game.player;
  const deadline = game.time + seconds;
  while (game.time < deadline) {
    const dx = x - p.pos.x, dz = z - p.pos.z;
    p.yaw = Math.atan2(-dx, -dz);
    game.keys.KeyW = true;
    run(0.25, `moveTo ${x},${z}`);
    if (Math.hypot(dx, dz) < 0.7) { game.keys.KeyW = false; return true; }
  }
  game.keys.KeyW = false;
  return false;
}

function faceAndUse(x, z, maxDist = 2.0, label = '') {
  const p = game.player;
  p.yaw = Math.atan2(-(x - p.pos.x), -(z - p.pos.z));
  for (let i = 0; i < 12; i++) {
    if (game.tryUse()) return true;
    // nudge closer
    const d = Math.hypot(x - p.pos.x, z - p.pos.z);
    if (d > maxDist) {
      p.pos.x += (x - p.pos.x) * 0.2;
      p.pos.z += (z - p.pos.z) * 0.2;
    }
    run(0.1);
    if (game.tryUse()) return true;
  }
  return false;
}

console.log('--- scripted intro ---');
game.start();
// start() finishes through nested setTimeouts; force the game started immediately
game.started = true;
game.tramRide = true;
game.world.tramRunning = true;
game.player.pos.set(0, 1.62, -46);
let guard = 0;
while (!game.world.tram.arrival && guard++ < 3000) run(0.2, 'tram');
console.log('tram arrived, player at', game.player.pos.toArray().map(v => v.toFixed(1)).join(','));
run(1);

console.log('--- walk through the facility ---');
const path = [
  [-1, -10, 'station'],
  [0, 3, 'station exit trigger'],
  [0, 20, 'corridor A'],
  [2.4, 23.2, 'security button'],
  [0, 30, 'test chamber'],
  [0, 32.2, 'sample cart'],
  [0, 37.2, 'spectrometer'],
];
for (const [x, z, name] of path) {
  const ok = moveTo(x, z, 25);
  // try any useable at this spot (buttons, cart, spectrometer)
  let used = false;
  for (let i = 0; i < 6; i++) { if (game.tryUse()) { used = true; run(0.4); } }
  console.log(`  ${name}: ${ok ? 'reached' : 'FAILED'}${used ? ' + used' : ''} (${game.player.pos.x.toFixed(1)}, ${game.player.pos.z.toFixed(1)})`);
}

console.log('--- pickups & interaction ---');
faceAndUse(0, 34, 2.6, 'sample');
console.log('  hasSample:', game.player.hasSample);
game.updateHudWeapon();
run(0.5);
faceAndUse(0, 38.2, 2.6, 'spectrometer');
console.log('  cascade triggered:', game.world.cascadeActive, '| enemies queued:', game.world.enemySpawns.length);
run(2);
// give the player the full arsenal so combat paths all execute
for (const w of ['pistol', 'shotgun', 'mp5', 'grenade', 'rpg']) {
  game.player.owned[w] = true;
  game.player.clips[w] = 30;
  game.player.reserve[w] = 120;
}
game.player.reserve.grenade = 5;
game.player.health = 100;
game.player.armor = 60;

console.log('--- combat ---');
// pull the queued chamber enemies into range and let them attack
for (const s of game.world.enemySpawns.slice(0, 6)) {
  s.x = game.player.pos.x + (Math.random() - 0.5) * 8;
  s.z = game.player.pos.z + 4 + Math.random() * 6;
  s.y = 0; s.drop = false;
}
run(3, 'enemies approach');
console.log('  enemies alive:', game.enemies.length);
game.selectWeapon('crowbar');
game.mouseDown = true; run(1.2, 'crowbar swings');
game.selectWeapon('pistol'); game.tryReload(); run(2, 'reload');
console.log('  pistol clip after reload:', game.player.clips.pistol);
game.mouseDown = true; run(1.5, 'pistol fire');
game.selectWeapon('shotgun'); game.mouseDown = true; run(1.5, 'shotgun fire');
game.selectWeapon('mp5'); game.mouseDown = true; run(1.5, 'mp5 fire');
game.selectWeapon('rpg'); game.mouseDown = true; run(1.6, 'rockets');
game.mouseDown = false;
game.selectWeapon('grenade'); game.mouseDown = true; run(1.2, 'grenades'); game.mouseDown = false;
run(4, 'post-explosion');
console.log('  projectiles:', game.projectiles.length, 'particles:', game.particles.length, 'decals:', game.decals.length, 'kills:', game.killCount);

console.log('--- crates & crowbar breakables ---');
const crate = (game.world.crates || []).find(c => !c.broken);
if (crate) {
  game.player.pos.set(crate.x + 1.2, 1.62, crate.z);
  game.player.yaw = Math.atan2(crate.x - game.player.pos.x, crate.z - game.player.pos.z) + Math.PI;
  game.selectWeapon('crowbar');
  game.mouseDown = true; run(1.5, 'crate smash'); game.mouseDown = false;
  console.log('  crate broken:', crate.broken);
}

console.log('--- escape route: corridor B -> catwalk hall -> core ---');
game.player.health = 100; game.player.armor = 90;
for (const [x, z, name] of [[0, 60, 'corridor B'], [0, 70, 'canal walkway'], [6.5, 72, 'bulkhead button'], [0, 84, 'to hall'], [-3, 90, 'hall walkway'], [0, 104, 'past houndeye'], [0, 111, 'to core'], [-7.5, 126, 'reactor ring'], [0, 133, 'far side'], [0, 139.6, 'teleporter pad']]) {
  const ok = moveTo(x, z, 30);
  let used = false;
  for (let i = 0; i < 6; i++) { if (game.tryUse()) { used = true; run(0.4); } }
  console.log(`  ${name}: ${ok ? 'reached' : 'STUCK'}${used ? ' + used' : ''} (${game.player.pos.x.toFixed(1)}, ${game.player.pos.z.toFixed(1)}, ${game.player.pos.y.toFixed(1)})`);
  if (!ok) break;
}
run(2);
console.log('won:', game.won, '| health:', game.player.health, '| kills:', game.killCount, '| objective:', els.get('objective-text')?.textContent);

console.log('--- death handling ---');
game.dead = false; game.won = false; game.player.alive = true; game.player.health = 60;
run(1, 'pre-death');
game.damagePlayer(500, new (Object.getPrototypeOf(game.player.pos).constructor)(0, 0, 1), 'zombie');
run(2, 'death frames');
console.log('  dead:', game.dead, '| death overlay shown:', !getEl('death').classList.contains('hidden'));

console.log('--- reflection toggle (V) ---');
game.toggleReflections();
const { specUniform } = await import('../src/materials.js');
console.log('  specUniform after toggle:', specUniform.value);
game.toggleReflections();
console.log('  specUniform restored:', specUniform.value);

console.log('\n=== frames simulated:', frames, '| errors:', errors.length, '===');
for (const e of errors) console.log(' !', e);
process.exit(errors.length ? 1 : 0);
