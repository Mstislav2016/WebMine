// Headless level sanity check: builds the world with a stubbed canvas and
// verifies that the player can actually reach the Lambda teleporter.
// Run: node tools/headless-check.mjs

const noop = () => {};
function makeCtx(cv) {
  const grad = { addColorStop: noop };
  return {
    canvas: cv,
    fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, font: '10px sans-serif',
    textAlign: 'left', textBaseline: 'alphabetic', globalAlpha: 1,
    beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, arc: noop, rect: noop,
    fill: noop, stroke: noop, fillRect: noop, strokeRect: noop, clearRect: noop,
    fillText: noop, strokeText: noop, save: noop, restore: noop, translate: noop,
    rotate: noop, scale: noop, clip: noop, drawImage: noop, putImageData: noop,
    createLinearGradient: () => grad, createRadialGradient: () => grad,
    createPattern: () => null, measureText: () => ({ width: 10 }),
    getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h }),
  };
}
global.document = {
  createElement: (tag) => {
    if (tag === 'canvas') {
      const cv = { width: 1, height: 1, tagName: 'CANVAS', getContext: () => makeCtx(cv) };
      return cv;
    }
    return { style: {}, appendChild: noop, setAttribute: noop, addEventListener: noop };
  },
  createElementNS: (ns, tag) => global.document.createElement(tag),
  body: { appendChild: noop },
};
global.window = global;
global.self = global;
if (!global.navigator) global.navigator = { userAgent: 'node' };
global.devicePixelRatio = 1;

const THREE = await import('three');
const { makeTextures } = await import('../src/textures.js');
const { createMaterials } = await import('../src/materials.js');
const { World } = await import('../src/world.js');

const scene = new THREE.Scene();
const T = makeTextures();
const M = createMaterials(T);
const audio = new Proxy({}, { get: () => noop });
const game = {
  setObjective: noop, notify: noop, say: noop, onWin: noop, onCascade: noop,
  spawnAdditionalEnemies: noop, triggerAlarmLoop: noop, hasSample: false,
};
const world = new World(scene, T, M, audio);
world.game = game;
world.build();

let meshes = 0, materials = new Set(), lights = 0;
world.root.traverse(o => {
  if (o.isMesh) { meshes++; materials.add(o.material); }
  if (o.isLight) lights++;
});

console.log('--- WORLD STATS ---');
console.log('meshes:', meshes, 'unique materials:', materials.size, 'lights:', lights);
console.log('colliders:', world.colliders.length, 'interactables:', world.interactables.length,
  'doors:', world.doors.length, 'updaters:', world.updaters.length, 'triggers:', world.triggers.length);
console.log('enemy spawns:', world.enemySpawns.length, 'npc spawns:', world.npcSpawns.length,
  'pickups:', world.pickupDefs.length, 'crates:', (world.crates || []).length);

// ---- navigation BFS over the level ----
const STEP = 0.4, HEAD = 1.7;
const solid = world.colliders.filter(c => c.enabled);

function floorTop(x, z, feet) {
  let best = -Infinity;
  const R = 0.36;
  for (const c of solid) {
    if (c.tag === 'ceil') continue;
    if (x < c.minX - R || x > c.maxX + R || z < c.minZ - R || z > c.maxZ + R) continue;
    if (c.tag === 'wall' || c.tag === 'door') continue;
    if (c.maxY <= feet + 0.46 && c.maxY > best) best = c.maxY;
  }
  return best;
}
function blocked(x, z, feet) {
  const R = 0.36;
  for (const c of solid) {
    if (c.tag === 'floor' || c.tag === 'ceil') continue;
    if (c.tag === 'door') continue; // doors can be opened
    if (x < c.minX - R || x > c.maxX + R || z < c.minZ - R || z > c.maxZ + R) continue;
    if (c.minY < feet + HEAD && c.maxY > feet + 0.12) return true;
  }
  return false;
}
const key = (x, z, y) => `${x.toFixed(1)},${z.toFixed(1)},${y.toFixed(1)}`;

function findRoute(start, goalName, goalTest) {
  const q = [start];
  const seen = new Set([key(...start)]);
  let steps = 0;
  while (q.length) {
    const [x, z, y] = q.shift();
    if (goalTest(x, z, y)) return { ok: true, at: [x, z, y], steps };
    if (++steps > 400000) return { ok: false, reason: 'budget' };
    for (const [dx, dz] of [[STEP, 0], [-STEP, 0], [0, STEP], [0, -STEP]]) {
      const nx = x + dx, nz = z + dz;
      const top = floorTop(nx, nz, y);
      if (top === -Infinity) continue;
      const ny = top;
      if (Math.abs(ny - y) > 3.2) continue;
      if (blocked(nx, nz, ny - 0.05)) continue;
      const k = key(nx, nz, ny);
      if (seen.has(k)) continue;
      seen.add(k);
      q.push([nx, nz, ny]);
    }
  }
  return { ok: false, reason: 'exhausted', visited: seen.size };
}

console.log('--- NAVIGATION ---');
const start = [-1.0, -13.0, floorTop(-1.0, -13.0, 0.2)];
if (start[2] === -Infinity) { console.log('!! no floor at tram exit'); }
else {
  const route = findRoute(start, 'teleporter', (x, z, y) => z > 138.5 && Math.abs(x) < 2 && y < 0.4);
  console.log(route.ok ? `OK: reached teleport pad at ${route.at.map(v => v.toFixed(1))} after ${route.steps} probes`
    : `FAIL: ${route.reason} (visited ${route.visited || 0} cells)`);
}

// Reachability of every interactable & pickup
console.log('--- INTERACTION SPOTS ---');
const reachableZones = [];
for (const it of world.interactables) reachableZones.push(it);
for (const it of world.interactables) {
  const p = [it.pos.x, it.pos.z, floorTop(it.pos.x, it.pos.z, 4)];
  if (p[2] === -Infinity) p[2] = 0;
  const near = blocked(it.pos.x, it.pos.z, p[2] - 0.05);
  if (near) console.log('  blocked spot:', it.pos.toArray().map(v => v.toFixed(1)).join(','));
}
console.log('interactable spots checked:', world.interactables.length);

// Trigger boxes must sit on walkable ground
console.log('--- TRIGGERS ---');
for (const t of world.triggers) {
  const cx = (t.box.minX + t.box.maxX) / 2, cz = (t.box.minZ + t.box.maxZ) / 2;
  const top = floorTop(cx, cz, 4);
  if (top === -Infinity) console.log('  trigger over void:', cx, cz);
}

// Every pickup placed in the level must have a definition
const { PICKUP_DEFS } = await import('../src/entities.js');
let bad = 0;
for (const pd of world.pickupDefs) {
  if (!PICKUP_DEFS[pd.type]) { console.log('  UNKNOWN pickup type:', pd.type, pd.x, pd.z); bad++; }
}
const lootMap = { health: 'health', armor: 'armor', pistol: 'pistol', shotgun: 'shotgun', mp5: 'mp5', rpg: 'rpg', grenade: 'grenade' };
for (const c of world.crates || []) {
  if (c.loot && !PICKUP_DEFS[lootMap[c.loot] || c.loot]) { console.log('  UNKNOWN crate loot:', c.loot, c.x, c.z); bad++; }
}
console.log('pickup/loot definitions OK:', bad === 0, '| placed pickups:', world.pickupDefs.length);

// Spawn markers must be inside the level
console.log('--- SPAWNS ---');
for (const s of [...world.enemySpawns, ...world.npcSpawns, ...world.pickupDefs]) {
  if (s.x < -13.6 || s.x > 13.6 || s.z < -11.6 || s.z > 143.6) console.log('  out of bounds:', JSON.stringify(s));
}
console.log('done.');
