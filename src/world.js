import * as THREE from 'three';
import { rng } from './textures.js';

// Three.js (r155+) uses physical light units, so the authored intensities are
// scaled up once here instead of at every fixture call site.
export const LIGHT_GAIN = 3.6;

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const UNIT_PLANE = new THREE.PlaneGeometry(1, 1);
const UNIT_CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 14);
const UNIT_SPHERE = new THREE.SphereGeometry(0.5, 10, 8);

export class World {
  constructor(scene, T, M, audio) {
    this.scene = scene;
    this.T = T;
    this.M = M;
    this.audio = audio;
    this.colliders = [];
    this.interactables = [];
    this.doors = [];
    this.updaters = [];
    this.triggers = [];
    this.lights = [];
    this.probes = [];
    this.particles = [];
    this.enemySpawns = [];
    this.pickupDefs = [];
    this.npcSpawns = [];
    this.portal = null;
    this.cascadeActive = false;
    this.tramRunning = false;
    this.rand = rng(9825);
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.matCache = new Map();
    this.rooms = [];
  }

  cached(key, fn) {
    if (!this.matCache.has(key)) this.matCache.set(key, fn());
    return this.matCache.get(key);
  }

  mesh(geo, material, x, y, z, sx = 1, sy = 1, sz = 1, parent = this.root) {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    parent.add(m);
    return m;
  }

  box(x, y, z, w, h, d, material, opts = {}) {
    const m = this.mesh(UNIT_BOX, material, x, y, z, w, h, d, opts.parent || this.root);
    if (opts.rotY) m.rotation.y = opts.rotY;
    if (opts.rotX) m.rotation.x = opts.rotX;
    if (opts.rotZ) m.rotation.z = opts.rotZ;
    if (opts.collide !== false) {
      // Axis-aligned collider (rotated boxes use conservative bounds)
      const ex = opts.rotY ? Math.abs(Math.cos(opts.rotY)) * w / 2 + Math.abs(Math.sin(opts.rotY)) * d / 2 : w / 2;
      const ez = opts.rotY ? Math.abs(Math.sin(opts.rotY)) * w / 2 + Math.abs(Math.cos(opts.rotY)) * d / 2 : d / 2;
      const c = {
        minX: x - ex, maxX: x + ex,
        minY: y - h / 2, maxY: y + h / 2,
        minZ: z - ez, maxZ: z + ez,
        enabled: true, tag: opts.tag || 'solid',
      };
      this.colliders.push(c);
      if (opts.doorCollider) opts.doorCollider.collider = c;
    }
    return m;
  }

  cyl(x, y, z, radius, height, material, opts = {}) {
    const m = this.mesh(UNIT_CYL, material, x, y, z, radius * 2, height, radius * 2, opts.parent || this.root);
    if (opts.rotX) m.rotation.x = opts.rotX;
    if (opts.rotZ) m.rotation.z = opts.rotZ;
    if (opts.collide) {
      this.colliders.push({
        minX: x - radius, maxX: x + radius,
        minY: y - height / 2, maxY: y + height / 2,
        minZ: z - radius, maxZ: z + radius,
        enabled: true, tag: opts.tag || 'solid',
      });
    }
    return m;
  }

  sphere(x, y, z, radius, material, parent = this.root) {
    return this.mesh(UNIT_SPHERE, material, x, y, z, radius * 2, radius * 2, radius * 2, parent);
  }

  decal(x, y, z, w, h, textureMat, rot = 'floor') {
    const m = this.mesh(UNIT_PLANE, textureMat, x, y, z, w, h);
    if (rot === 'floor') m.rotation.x = -Math.PI / 2;
    else if (rot === 'ceil') m.rotation.x = Math.PI / 2;
    return m;
  }

  // Light "probe": a CPU-side description of a fixture. A small pool of real
  // THREE.PointLights is attached to the nearest probes each frame, which keeps
  // the shader light count (and therefore the framerate) constant.
  addPointLight(x, y, z, color = 0xfff1d2, intensity = 2.2, distance = 11, flicker = 0) {
    const virtual = {
      position: new THREE.Vector3(x, y, z),
      color: new THREE.Color(color),
      intensity, distance, decay: 1.7,
    };
    const info = { light: virtual, base: intensity, flicker, seed: this.rand() * 100, color, isProbe: true };
    this.probes.push(info);
    this.lights.push(info);
    return info;
  }

  // nearest probes to the camera -> real scene lights
  syncRealLights(camera, pool) {
    const cp = camera.position;
    for (const pr of this.probes) {
      const d = pr.light.position.distanceTo(cp);
      pr._d = d < pr.light.distance ? d + 1e-6 * pr.seed : d;
    }
    const sorted = this.probes.slice().sort((a, b) => a._d - b._d);
    for (let i = 0; i < pool.length; i++) {
      const real = pool[i];
      const pr = sorted[i];
      if (!pr || pr.light.position.distanceTo(cp) > pr.light.distance * 1.35) {
        real.intensity = 0;
        continue;
      }
      real.position.copy(pr.light.position);
      real.color.copy(pr.light.color);
      real.distance = pr.light.distance;
      real.decay = pr.light.decay;
      real.intensity = pr.light.intensity * LIGHT_GAIN;
    }
  }

  // Fluorescent ceiling fixture with housing, two tubes, hanging chains and optional real light
  fluorescent(x, y, z, opts = {}) {
    const along = opts.along || 'z';
    const w = along === 'z' ? 0.55 : 1.8;
    const d = along === 'z' ? 1.8 : 0.55;
    const housing = this.cached('fixHousing', () => this.M.plain(0x3a3f3d, { metalness: 0.4 }));
    this.box(x, y, z, w, 0.16, d, housing, { collide: false });
    const tubeMat = new THREE.MeshBasicMaterial({ color: opts.color || 0xf6f0d6 });
    const t1 = this.box(x + (along === 'z' ? -0.13 : 0), y - 0.1, z + (along === 'z' ? 0 : -0.13),
      along === 'z' ? 0.1 : 1.6, 0.05, along === 'z' ? 1.6 : 0.1, tubeMat, { collide: false });
    const t2 = this.box(x + (along === 'z' ? 0.13 : 0), y - 0.1, z + (along === 'z' ? 0 : 0.13),
      along === 'z' ? 0.1 : 1.6, 0.05, along === 'z' ? 1.6 : 0.1, tubeMat, { collide: false });
    // thin hanging rods
    const rodMat = this.cached('rod', () => this.M.plain(0x2c302e, { metalness: 0.4 }));
    for (const s of [-0.6, 0.6]) {
      this.cyl(x + (along === 'z' ? 0 : s), y + 0.35, z + (along === 'z' ? s : 0), 0.02, 0.55, rodMat);
    }
    let lightInfo = null;
    if (opts.light !== false) {
      lightInfo = this.addPointLight(x, y - 0.4, z, opts.color || 0xfff1d4, opts.intensity || 2.0, opts.distance || 10, opts.flicker || 0);
    }
    if (opts.flicker) {
      const seed = this.rand() * 100;
      this.updaters.push((dt, t) => {
        const f = Math.sin(t * 23 + seed) * Math.sin(t * 7.3 + seed * 2);
        const on = f > -0.45;
        tubeMat.color.setHex(on ? (opts.color || 0xf6f0d6) : 0x3a382e);
        if (lightInfo) lightInfo.light.intensity = on ? lightInfo.base * (0.85 + 0.15 * f) : lightInfo.base * 0.08;
      });
    }
    return { t1, t2, lightInfo };
  }

  // Room with floor, ceiling and four walls; openings specified per side
  room(x1, x2, z1, z2, y0, y1, opts = {}) {
    this.rooms.push({ x1, x2, z1, z2, y0, y1 });
    const floorTex = opts.floorTex || this.M.floor((x2 - x1) / 4, (z2 - z1) / 4);
    const ceilTex = opts.ceilTex || this.M.ceiling((x2 - x1) / 3, (z2 - z1) / 3);
    const wallTex = opts.wallTex || this.M.wall(1, 1);
    const t = 0.3;
    const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2, w = x2 - x1, d = z2 - z1, h = y1 - y0;
    if (opts.floor !== false) this.box(cx, y0 - 0.15, cz, w, 0.3, d, floorTex, { tag: 'floor' });
    if (opts.ceil !== false) this.box(cx, y1 + 0.15, cz, w, 0.3, d, ceilTex, { tag: 'ceil' });
    // walls with optional openings: [{from, to, top}] along the relevant axis
    const wallSegments = (fixed, a1, a2, axis, openings = []) => {
      const cuts = openings.map(o => [o.from, o.to]).sort((a, b) => a[0] - b[0]);
      let cur = a1;
      const add = (s, e) => {
        if (e - s < 0.05) return;
        const m = (s + e) / 2, len = e - s;
        if (axis === 'x') this.box(m, y0 + h / 2, fixed, len, h, t, wallTex, { tag: 'wall' });
        else this.box(fixed, y0 + h / 2, m, t, h, len, wallTex, { tag: 'wall' });
      };
      for (const [s, e] of cuts) { add(cur, s); cur = Math.max(cur, e); }
      add(cur, a2);
      // lintel above doorways
      for (const o of openings) {
        if (o.top && o.top < y1) {
          if (axis === 'x') this.box((o.from + o.to) / 2, (o.top + y1) / 2, fixed, o.to - o.from, y1 - o.top, t, wallTex, { collide: false });
          else this.box(fixed, (o.top + y1) / 2, (o.from + o.to) / 2, t, y1 - o.top, o.to - o.from, wallTex, { collide: false });
        }
      }
    };
    wallSegments(x1, z1, z2, 'z', opts.left || []);
    wallSegments(x2, z1, z2, 'z', opts.right || []);
    wallSegments(z1, x1, x2, 'x', opts.back || []);
    wallSegments(z2, x1, x2, 'x', opts.front || []);
  }

  // Sliding door (vertical lift) with frame, hazard stripe, button light
  slidingDoor(x, z, width, height, opts = {}) {
    const axis = opts.axis || 'x';
    const frameMat = this.cached('doorFrame', () => this.M.metal(1, 1));
    const doorMat = this.cached('doorPanel', () => this.M.metal(1, 1));
    const hazardMat = this.cached('doorHazard', () => this.M.hazard(2, 0.25));
    const depth = 0.22;
    const w = axis === 'x' ? width : depth;
    const d = axis === 'x' ? depth : width;
    const door = { open: false, progress: 0, collider: null, mesh: null, x, z, width, height, axis, auto: opts.auto !== false };
    const m = this.box(x, height / 2, z, w, height, d, doorMat, { doorCollider: door, tag: 'door' });
    door.mesh = m;
    // door frame posts & header
    if (axis === 'x') {
      this.box(x - width / 2 - 0.18, height / 2, z, 0.36, height + 0.3, 0.5, frameMat);
      this.box(x + width / 2 + 0.18, height / 2, z, 0.36, height + 0.3, 0.5, frameMat);
      this.box(x, height + 0.15, z, width + 0.7, 0.3, 0.5, frameMat);
      this.box(x, height - 0.25, z, width, 0.2, depth + 0.02, hazardMat, { collide: false });
      this.box(x, 0.25, z, width, 0.18, depth + 0.02, hazardMat, { collide: false });
    } else {
      this.box(x, height / 2, z - width / 2 - 0.18, 0.5, height + 0.3, 0.36, frameMat);
      this.box(x, height / 2, z + width / 2 + 0.18, 0.5, height + 0.3, 0.36, frameMat);
      this.box(x, height + 0.15, z, 0.5, 0.3, width + 0.7, frameMat);
      this.box(x, height - 0.25, z, depth + 0.02, 0.2, width, hazardMat, { collide: false });
    }
    // status light
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xff4422 });
    const lx = axis === 'x' ? x + width / 2 + 0.18 : x + 0.28;
    const lz = axis === 'x' ? z + 0.28 : z + width / 2 + 0.18;
    this.box(lx, height + 0.15, lz, 0.16, 0.12, 0.16, lampMat, { collide: false });
    door.lamp = lampMat;
    this.doors.push(door);
    this.updaters.push((dt) => {
      const target = door.open ? 1 : 0;
      door.progress += (target - door.progress) * Math.min(1, dt * 3.2);
      m.position.y = height / 2 + door.progress * (height + 0.15);
      if (door.collider) door.collider.enabled = door.progress < 0.85;
      lampMat.color.setHex(door.open ? 0x44ff66 : 0xff4422);
    });
    return door;
  }

  sign(x, y, z, title, sub, w = 2.2, h = 0.7, opts = {}) {
    const m = this.M.sign(title, sub, opts.signOpts || {});
    const plane = this.mesh(UNIT_PLANE, m, x, y, z, w, h);
    if (opts.facing === 'x+') plane.rotation.y = Math.PI / 2;
    else if (opts.facing === 'x-') plane.rotation.y = -Math.PI / 2;
    else if (opts.facing === 'z-') plane.rotation.y = Math.PI;
    else if (opts.facing === 'y-') plane.rotation.x = Math.PI / 2;
    // metal backing
    if (opts.back !== false) {
      const back = this.mesh(UNIT_BOX, this.cached('signBack', () => this.M.plain(0x2a2e2c, { metalness: 0.3 })), x, y, z, w + 0.08, h + 0.08, 0.05);
      back.rotation.copy(plane.rotation);
      back.position.addScaledVector(new THREE.Vector3(0, 0, 1).applyEuler(plane.rotation), -0.035);
    }
    return plane;
  }

  // Pipe run with clamps and elbows
  pipe(x1, y1, z1, x2, y2, z2, radius = 0.09, color = 0x5d6662) {
    const a = new THREE.Vector3(x1, y1, z1), b = new THREE.Vector3(x2, y2, z2);
    const dir = b.clone().sub(a), len = dir.length();
    if (len < 0.01) return;
    const mat = this.cached('pipe' + color, () => this.M.plain(color, { metalness: 0.45 }));
    const m = this.mesh(UNIT_CYL, mat, (x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2, radius * 2, len, radius * 2);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    // clamps along pipe
    const clampMat = this.cached('clamp', () => this.M.plain(0x3c403e, { metalness: 0.5 }));
    const n = Math.max(1, Math.floor(len / 3));
    for (let i = 1; i < n; i++) {
      const p = a.clone().lerp(b, i / n);
      const c = this.mesh(UNIT_CYL, clampMat, p.x, p.y, p.z, radius * 2.5, 0.08, radius * 2.5);
      c.quaternion.copy(m.quaternion);
    }
    return m;
  }

  // Hanging cable catenary
  cable(x1, y1, z1, x2, y2, z2, sag = 0.35, color = 0x181a18) {
    const pts = [];
    const n = 10;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      pts.push(new THREE.Vector3(
        x1 + (x2 - x1) * t,
        y1 + (y2 - y1) * t - Math.sin(t * Math.PI) * sag,
        z1 + (z2 - z1) * t
      ));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const geo = new THREE.TubeGeometry(curve, 12, 0.022, 5, false);
    const mat = this.cached('cable' + color, () => this.M.plain(color));
    this.root.add(new THREE.Mesh(geo, mat));
  }

  // Wall vent with a slowly spinning fan
  vent(x, y, z, facing = 'x') {
    const frame = this.cached('ventFrame', () => this.M.plain(0x414744, { metalness: 0.4 }));
    const dark = this.cached('ventDark', () => this.M.plain(0x0d100f));
    if (facing === 'x+' || facing === 'x-') {
      this.box(x, y, z, 0.08, 0.9, 0.9, frame, { collide: false });
      this.box(x + (facing === 'x+' ? 0.05 : -0.05), y, z, 0.03, 0.76, 0.76, dark, { collide: false });
      const fan = new THREE.Group();
      fan.position.set(x + (facing === 'x+' ? 0.075 : -0.075), y, z);
      this.root.add(fan);
      for (let i = 0; i < 4; i++) {
        const b = this.box(0, 0, 0, 0.03, 0.3, 0.1, frame, { collide: false, parent: fan });
        b.rotation.x = i * Math.PI / 2;
        b.position.set(0, Math.sin(i * Math.PI / 2) * 0.18, Math.cos(i * Math.PI / 2) * 0.18);
      }
      this.updaters.push((dt) => { fan.rotation.x += dt * 3.5; });
    } else {
      this.box(x, y, z, 0.9, 0.9, 0.08, frame, { collide: false });
      this.box(x, y, z + (facing === 'z+' ? 0.05 : -0.05), 0.76, 0.76, 0.03, dark, { collide: false });
      const fan = new THREE.Group();
      fan.position.set(x, y, z + (facing === 'z+' ? 0.075 : -0.075));
      this.root.add(fan);
      for (let i = 0; i < 4; i++) {
        const b = this.box(0, 0, 0, 0.3, 0.1, 0.03, frame, { collide: false, parent: fan });
        b.rotation.z = i * Math.PI / 2;
        b.position.set(Math.cos(i * Math.PI / 2) * 0.18, Math.sin(i * Math.PI / 2) * 0.18, 0);
      }
      this.updaters.push((dt) => { fan.rotation.z += dt * 3.5; });
    }
  }

  // Supply crate — breakable with crowbar, may contain supplies
  crate(x, y, z, opts = {}) {
    const s = opts.size || 0.9;
    const m = this.box(x, y + s / 2, z, s, s, s, this.cached('crate', () => this.M.crate()), { tag: 'crate' });
    const info = { mesh: m, x, y, z, size: s, broken: false, loot: opts.loot || null };
    this.crates = this.crates || [];
    this.crates.push(info);
    return info;
  }

  // Wall button panel with glowing indicator
  button(x, y, z, facing, label, onPress) {
    const body = this.cached('btnBody', () => this.M.plain(0x333a37, { metalness: 0.4 }));
    const bx = x + (facing === 'x+' ? 0.08 : facing === 'x-' ? -0.08 : 0);
    const bz = z + (facing === 'z+' ? 0.08 : facing === 'z-' ? -0.08 : 0);
    if (facing.startsWith('x')) this.box(bx, y, bz, 0.16, 0.48, 0.36, body, { collide: false });
    else this.box(bx, y, bz, 0.36, 0.48, 0.16, body, { collide: false });
    const ledMat = new THREE.MeshBasicMaterial({ color: 0xff3b22 });
    const lx = bx + (facing === 'x+' ? 0.09 : facing === 'x-' ? -0.09 : 0);
    const lz = bz + (facing === 'z+' ? 0.09 : facing === 'z-' ? -0.09 : 0);
    this.box(lx, y + 0.13, lz, 0.04, 0.09, 0.09, ledMat, { collide: false });
    this.interactables.push({
      pos: new THREE.Vector3(x + (facing === 'x+' ? 0.3 : facing === 'x-' ? -0.3 : 0), y, z + (facing === 'z+' ? 0.3 : facing === 'z-' ? -0.3 : 0)),
      radius: 2.2,
      label: () => label,
      canUse: () => true,
      use: () => { ledMat.color.setHex(0x44ff66); this.audio.play('button'); onPress(); },
    });
    return ledMat;
  }

  // Small prop helpers
  fireExtinguisher(x, y, z) {
    this.cyl(x, y + 0.3, z, 0.11, 0.6, this.cached('ext', () => this.M.plain(0xa8241c, { metalness: 0.2 })));
    this.cyl(x, y + 0.66, z, 0.04, 0.12, this.cached('extTop', () => this.M.plain(0x222222, { metalness: 0.5 })));
    this.box(x + 0.09, y + 0.66, z, 0.16, 0.04, 0.04, this.cached('extTop', () => this.M.plain(0x222222, { metalness: 0.5 })), { collide: false });
  }

  trashCan(x, y, z) {
    this.cyl(x, y + 0.32, z, 0.22, 0.64, this.cached('trash', () => this.M.plain(0x5a615c, { metalness: 0.35 })));
    this.cyl(x, y + 0.64, z, 0.23, 0.04, this.cached('trashRim', () => this.M.plain(0x2b302d, { metalness: 0.4 })));
  }

  bench(x, y, z) {
    const m = this.cached('bench', () => this.M.plain(0x6a5c46));
    const leg = this.cached('benchLeg', () => this.M.plain(0x333836, { metalness: 0.4 }));
    this.box(x, y + 0.45, z, 2.1, 0.08, 0.55, m);
    this.box(x, y + 0.85, z - 0.24, 2.1, 0.55, 0.07, m);
    for (const dx of [-0.9, 0.9]) this.box(x + dx, y + 0.22, z, 0.08, 0.44, 0.5, leg, { collide: false });
  }

  consoleUnit(x, y, z, facing = 'z-') {
    const body = this.cached('consoleBody', () => this.M.plain(0x4a524e, { metalness: 0.25 }));
    const dark = this.cached('consoleDark', () => this.M.plain(0x232827));
    const flip = facing === 'z+' ? -1 : 1;
    this.box(x, y + 0.5, z, 1.8, 1.0, 0.75, body);
    this.box(x, y + 1.06, z + flip * 0.05, 1.8, 0.12, 0.78, dark, { collide: false, rotX: flip * 0.28 });
    // CRT monitor
    this.box(x - 0.35, y + 1.42, z - flip * 0.1, 0.72, 0.56, 0.55, dark, { collide: false });
    this.box(x - 0.35, y + 1.43, z - flip * 0.1 + flip * 0.29, 0.62, 0.44, 0.02, this.cached('monitorMat', () => this.M.monitor()), { collide: false });
    // rows of indicator LEDs
    for (let i = 0; i < 6; i++) {
      const lm = new THREE.MeshBasicMaterial({ color: i % 3 === 0 ? 0xff8822 : 0x44dd66 });
      this.box(x + 0.22 + (i % 3) * 0.12, y + 1.14 + Math.floor(i / 3) * 0.1, z + flip * 0.4, 0.05, 0.04, 0.02, lm, { collide: false });
    }
    // keyboard & mug detail
    this.box(x + 0.35, y + 1.06, z + flip * 0.15, 0.55, 0.03, 0.2, this.cached('kb', () => this.M.plain(0x2c3030)), { collide: false });
    this.cyl(x + 0.78, y + 1.12, z + flip * 0.08, 0.05, 0.11, this.cached('mug', () => this.M.plain(0xd8d2c0)));
  }

  // Rotating warning beacon
  beacon(x, y, z, color = 0xff5522) {
    const base = this.cached('beaconBase', () => this.M.plain(0x2d302d, { metalness: 0.4 }));
    this.cyl(x, y, z, 0.13, 0.08, base);
    const domeMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 });
    const dome = this.cyl(x, y + 0.11, z, 0.1, 0.16, domeMat);
    const l = this.addPointLight(x, y + 0.2, z, color, 1.1, 4.5);
    this.updaters.push((dt, t) => {
      const v = 0.5 + 0.5 * Math.sin(t * 6 + x);
      domeMat.opacity = 0.35 + 0.65 * v;
      l.light.intensity = 0.3 + v * 1.2;
    });
    return dome;
  }

  // Particle emitter (sparks, steam, dust, drips)
  emitter(x, y, z, opts = {}) {
    const kind = opts.kind || 'steam';
    const count = opts.count || 14;
    const spread = opts.spread || 0.15;
    const life = opts.life || 1.4;
    const mat = kind === 'spark' ? new THREE.MeshBasicMaterial({ color: 0xffcc66 })
      : kind === 'steam' ? new THREE.MeshBasicMaterial({ color: 0xcfd6d0, transparent: true, opacity: 0.28, depthWrite: false })
      : kind === 'portal' ? new THREE.MeshBasicMaterial({ color: 0xb990ff, transparent: true, opacity: 0.7, depthWrite: false })
      : new THREE.MeshBasicMaterial({ color: 0xd6d0b8, transparent: true, opacity: 0.35, depthWrite: false });
    const geo = kind === 'spark' ? new THREE.BoxGeometry(0.025, 0.025, 0.09) : new THREE.BoxGeometry(0.14, 0.14, 0.14);
    const items = [];
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      this.root.add(m);
      items.push({ mesh: m, age: this.rand() * life, vx: 0, vy: 0, vz: 0, baseX: x, baseY: y, baseZ: z });
    }
    const update = (dt, t) => {
      for (const p of items) {
        p.age += dt;
        if (p.age > life) {
          p.age = 0;
          p.mesh.visible = true;
          p.mesh.position.set(x + (this.rand() - 0.5) * spread, y + (this.rand() - 0.5) * spread, z + (this.rand() - 0.5) * spread);
          if (kind === 'spark') {
            p.vx = (this.rand() - 0.5) * 2.8; p.vy = 1.2 + this.rand() * 2.4; p.vz = (this.rand() - 0.5) * 2.8;
            p.mesh.scale.setScalar(0.6 + this.rand() * 0.7);
          } else if (kind === 'steam') {
            p.vx = (this.rand() - 0.5) * 0.55; p.vy = 0.45 + this.rand() * 0.65; p.vz = (this.rand() - 0.5) * 0.55;
            p.mesh.scale.setScalar(0.5 + this.rand() * 1.4);
          } else if (kind === 'portal') {
            const a = this.rand() * Math.PI * 2;
            p.vx = Math.cos(a) * 0.9; p.vy = (this.rand() - 0.3) * 1.4; p.vz = Math.sin(a) * 0.9;
            p.mesh.scale.setScalar(0.4 + this.rand());
          } else {
            p.vx = (this.rand() - 0.5) * 0.12; p.vy = -0.05; p.vz = (this.rand() - 0.5) * 0.12;
            p.mesh.scale.setScalar(0.25 + this.rand() * 0.45);
          }
        }
        const k = p.age / life;
        if (k > 1) { p.mesh.visible = false; continue; }
        p.mesh.visible = true;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += (p.vy - (kind === 'spark' ? 6 * k : 0)) * dt;
        p.mesh.position.z += p.vz * dt;
        if (kind === 'steam') p.mesh.scale.setScalar(0.5 + k * 2.3);
      }
    };
    this.updaters.push(update);
    return items;
  }

  // Shared dust motes floating in the air (very small, matte)
  addDustMotes(x1, x2, z1, z2, y1, y2, count = 180) {
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = x1 + this.rand() * (x2 - x1);
      pos[i * 3 + 1] = y1 + this.rand() * (y2 - y1);
      pos[i * 3 + 2] = z1 + this.rand() * (z2 - z1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const m = new THREE.PointsMaterial({ color: 0xe6ddc0, size: 0.022, transparent: true, opacity: 0.42, sizeAttenuation: true });
    const pts = new THREE.Points(geo, m);
    this.root.add(pts);
    this.updaters.push((dt, t) => {
      pts.position.y = Math.sin(t * 0.3) * 0.08;
      pts.rotation.y = Math.sin(t * 0.05) * 0.02;
    });
  }

  addCollider(minX, maxX, minZ, maxZ, minY, maxY, tag = 'solid') {
    this.colliders.push({ minX, maxX, minZ, maxZ, minY, maxY, enabled: true, tag });
  }

  addTrigger(box, fn, once = true) {
    this.triggers.push({ box, fn, once, fired: false });
  }


  // ============================================================
  // MICRO DETAIL PASS — hundreds of tiny fixtures drawn as a
  // handful of instanced meshes so the cost stays near zero.
  // ============================================================
  solidAt(x, y, z, eps = 0.0) {
    for (const c of this.colliders) {
      if (!c.enabled) continue;
      if (x > c.minX - eps && x < c.maxX + eps && z > c.minZ - eps && z < c.maxZ + eps &&
          y > c.minY - eps && y < c.maxY + eps) return true;
    }
    return false;
  }

  buildMicroDetails() {
    const dummy = new THREE.Object3D();
    const steel = this.cached('rivetSteel', () => this.M.plain(0x50564f, { metalness: 0.6, roughness: 0.62 }));
    const concrete = this.cached('darkTrim', () => this.M.plain(0x3a3f3b, { metalness: 0.25, roughness: 0.9 }));
    const brass = this.cached('brass', () => this.M.plain(0x8a7340, { metalness: 0.7, roughness: 0.5 }));

    const rivets = [], bars = [], sprinklers = [], sockets = [], debris = [], clips = [];

    for (const r of this.rooms) {
      const h = r.y1 - r.y0;
      const sides = [
        { fixed: r.z1 + 0.15, nx: 0, nz: 1, along: 'x', from: r.x1, to: r.x2 },
        { fixed: r.z2 - 0.15, nx: 0, nz: -1, along: 'x', from: r.x1, to: r.x2 },
        { fixed: r.x1 + 0.15, nx: 1, nz: 0, along: 'z', from: r.z1, to: r.z2 },
        { fixed: r.x2 - 0.15, nx: -1, nz: 0, along: 'z', from: r.z1, to: r.z2 },
      ];
      for (const sd of sides) {
        for (let t = sd.from + 0.55; t < sd.to - 0.4; t += 0.92) {
          const wx = sd.along === 'x' ? t : sd.fixed;
          const wz = sd.along === 'x' ? sd.fixed : t;
          // only where the wall body is actually present
          if (!this.solidAt(wx - sd.nx * 0.08, r.y0 + 0.6, wz - sd.nz * 0.08)) continue;
          if (this.solidAt(wx + sd.nx * 0.1, r.y0 + 0.6, wz + sd.nz * 0.1)) continue;
          for (const yy of [0.18, 1.05, h - 0.25]) {
            if (yy > h - 0.4) continue;
            rivets.push([wx + sd.nx * 0.02, r.y0 + yy, wz + sd.nz * 0.02, sd.nx, sd.nz]);
          }
          if ((rivets.length % 9) === 0) sockets.push([wx + sd.nx * 0.06, r.y0 + 1.45, wz + sd.nz * 0.06, sd.nx, sd.nz]);
        }
      }
      // ceiling tile grid
      if (h >= 3.6) {
        for (let x = r.x1 + 2; x < r.x2 - 1; x += 3.1) bars.push([x, r.y1 - 0.03, (r.z1 + r.z2) / 2, 0.05, (r.z2 - r.z1) - 0.4, 0.04]);
        for (let z = r.z1 + 2; z < r.z2 - 1; z += 3.1) bars.push([(r.x1 + r.x2) / 2, r.y1 - 0.03, z, (r.x2 - r.x1) - 0.4, 0.05, 0.04]);
        // sprinkler heads
        for (let x = r.x1 + 2.6; x < r.x2 - 1.5; x += 5.3) {
          for (let z = r.z1 + 2.6; z < r.z2 - 1.5; z += 5.3) {
            sprinklers.push([x, r.y1 - 0.06, z]);
          }
        }
      }
      // floor debris: washers, screws, pebbles
      const area = (r.x2 - r.x1) * (r.z2 - r.z1);
      const count = Math.min(70, Math.round(area / 9));
      for (let i = 0; i < count; i++) {
        const x = r.x1 + 0.6 + this.rand() * (r.x2 - r.x1 - 1.2);
        const z = r.z1 + 0.6 + this.rand() * (r.z2 - r.z1 - 1.2);
        if (this.solidAt(x, r.y0 + 0.4, z)) continue;
        debris.push([x, r.y0 + 0.012, z, 0.012 + this.rand() * 0.03, this.rand() * Math.PI]);
      }
    }

    // tram tunnel walls (built without room())
    for (const fx of [-3.34, 3.34]) {
      for (let z = -58; z < -12; z += 0.92) {
        for (const yy of [0.5, 3.6]) rivets.push([fx + (fx < 0 ? 0.02 : -0.02), yy, z, fx < 0 ? 1 : -1, 0]);
      }
    }

    // ---- instanced rivets
    const rivetGeo = new THREE.CylinderGeometry(0.026, 0.026, 0.022, 6);
    const imRivets = new THREE.InstancedMesh(rivetGeo, steel, Math.max(1, rivets.length));
    rivets.forEach((rv, i) => {
      const [x, y, z, nx, nz] = rv;
      dummy.position.set(x, y, z);
      dummy.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(nx, 0, nz).normalize());
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      imRivets.setMatrixAt(i, dummy.matrix);
    });
    imRivets.instanceMatrix.needsUpdate = true;
    imRivets.frustumCulled = false;
    this.root.add(imRivets);

    // ---- ceiling grid bars
    const barGeo = new THREE.BoxGeometry(1, 1, 1);
    const imBars = new THREE.InstancedMesh(barGeo, concrete, Math.max(1, bars.length));
    bars.forEach((b, i) => {
      const [x, y, z, w, d] = b;
      dummy.position.set(x, y, z);
      dummy.quaternion.identity();
      dummy.scale.set(w, 0.045, d);
      dummy.updateMatrix();
      imBars.setMatrixAt(i, dummy.matrix);
    });
    imBars.instanceMatrix.needsUpdate = true;
    imBars.frustumCulled = false;
    this.root.add(imBars);

    // ---- sprinkler heads (stem + deflector)
    const sprGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.14, 6);
    const imSpr = new THREE.InstancedMesh(sprGeo, brass, Math.max(1, sprinklers.length));
    sprinklers.forEach((sp, i) => {
      dummy.position.set(sp[0], sp[1] - 0.07, sp[2]);
      dummy.quaternion.identity();
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      imSpr.setMatrixAt(i, dummy.matrix);
    });
    imSpr.instanceMatrix.needsUpdate = true;
    imSpr.frustumCulled = false;
    this.root.add(imSpr);
    const discGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.012, 8);
    const imDisc = new THREE.InstancedMesh(discGeo, steel, Math.max(1, sprinklers.length));
    sprinklers.forEach((sp, i) => {
      dummy.position.set(sp[0], sp[1] - 0.15, sp[2]);
      dummy.quaternion.identity();
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      imDisc.setMatrixAt(i, dummy.matrix);
    });
    imDisc.instanceMatrix.needsUpdate = true;
    imDisc.frustumCulled = false;
    this.root.add(imDisc);

    // ---- wall sockets / junction plates
    const sockGeo = new THREE.BoxGeometry(0.14, 0.18, 0.03);
    const imSock = new THREE.InstancedMesh(sockGeo, this.cached('sockMat', () => this.M.plain(0xd9d3c2, { roughness: 0.85 })), Math.max(1, sockets.length));
    sockets.forEach((so, i) => {
      const [x, y, z, nx, nz] = so;
      dummy.position.set(x, y, z);
      dummy.lookAt(x + nx, y, z + nz);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      imSock.setMatrixAt(i, dummy.matrix);
    });
    imSock.instanceMatrix.needsUpdate = true;
    imSock.frustumCulled = false;
    this.root.add(imSock);

    // ---- floor debris
    const debGeo = new THREE.CylinderGeometry(1, 1, 0.4, 6);
    const imDeb = new THREE.InstancedMesh(debGeo, this.cached('debMat', () => this.M.plain(0x6a6558, { roughness: 0.95 })), Math.max(1, debris.length));
    debris.forEach((d, i) => {
      dummy.position.set(d[0], d[1], d[2]);
      dummy.rotation.set(Math.PI / 2, 0, d[4]);
      dummy.scale.set(d[3], d[3] * 0.6, d[3]);
      dummy.updateMatrix();
      imDeb.setMatrixAt(i, dummy.matrix);
    });
    imDeb.instanceMatrix.needsUpdate = true;
    imDeb.frustumCulled = false;
    this.root.add(imDeb);

    // ---- pipe clamps along the corridor runs (tiny instanced rings)
    for (const r of this.rooms) {
      const y = r.y1 - 0.42;
      for (let x = r.x1 + 1.5; x < r.x2 - 1; x += 2.6) {
        for (const z of [r.z1 + 0.42, r.z2 - 0.42]) {
          if (this.solidAt(x, y, z)) continue;
          clips.push([x, y, z]);
        }
      }
    }
    const clipGeo = new THREE.TorusGeometry(0.13, 0.022, 5, 10);
    const imClip = new THREE.InstancedMesh(clipGeo, steel, Math.max(1, clips.length));
    clips.forEach((c, i) => {
      dummy.position.set(c[0], c[1], c[2]);
      dummy.rotation.set(0, Math.PI / 2, Math.PI / 2);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      imClip.setMatrixAt(i, dummy.matrix);
    });
    imClip.instanceMatrix.needsUpdate = true;
    imClip.frustumCulled = false;
    this.root.add(imClip);

    // ---- emergency exit signs above every doorway
    const exitMat = new THREE.MeshBasicMaterial({ color: 0x2fd96a });
    for (const d of this.doors) {
      const g = new THREE.Group();
      g.position.set(d.x, d.height + 0.62, d.z);
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.24, 0.06), this.cached('exitBack', () => this.M.plain(0x122a1a)));
      g.add(plate);
      const lit = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.13), exitMat);
      lit.position.z = 0.035;
      g.add(lit);
      const lit2 = lit.clone(); lit2.position.z = -0.035; lit2.rotation.y = Math.PI; g.add(lit2);
      this.root.add(g);
      this.updaters.push((dt, t) => { lit.material.color.setHex(0x2fd96a); lit2.material.color.setHex(0x2fd96a); g.position.y = d.height + 0.62; });
    }
    this.microCounts = { rivets: rivets.length, bars: bars.length, sprinklers: sprinklers.length, sockets: sockets.length, debris: debris.length, clips: clips.length };
  }

  // ============================================================
  // LEVEL CONSTRUCTION
  // ============================================================
  build() {
    this.buildTramTunnel();
    this.buildStation();
    this.buildCorridorA();
    this.buildTestChamber();
    this.buildCorridorB();
    this.buildCatwalkHall();
    this.buildLambdaCore();
    this.buildMicroDetails();
    this.buildGlobalDetails();
  }

  buildTramTunnel() {
    const t = 0.3;
    // Long tunnel along z -60..-12
    this.box(0, -0.2, -36, 7, 0.4, 48, this.M.floor(2, 12));
    this.box(0, 4.5, -36, 7, 0.4, 48, this.M.ceiling(2, 12));
    this.box(-3.5, 2.2, -36, t, 4.8, 48, this.M.wall(1, 12));
    this.box(3.5, 2.2, -36, t, 4.8, 48, this.M.wall(1, 12));
    this.box(0, 2.2, -60, 7, 4.8, t, this.M.wall(2, 1));
    // the station-facing end of the tunnel is left open (monorail portal)
    // rails
    const railMat = this.cached('rail', () => this.M.plain(0x4a4f4d, { metalness: 0.55 }));
    for (const x of [-1.05, 1.05]) this.box(x, 0.04, -36, 0.09, 0.08, 48, railMat, { collide: false });
    for (let z = -58; z < -12; z += 1.4) this.box(0, 0.0, z, 2.5, 0.05, 0.16, this.cached('tie', () => this.M.plain(0x3a352b)), { collide: false });
    // tunnel ribs, pipes, lights
    for (let z = -58; z <= -14; z += 5) {
      this.box(-3.3, 2.2, z, 0.16, 4.4, 0.3, this.cached('rib', () => this.M.metal(1, 1)), { collide: false });
      this.box(3.3, 2.2, z, 0.16, 4.4, 0.3, this.cached('rib', () => this.M.metal(1, 1)), { collide: false });
      this.box(0, 4.25, z, 6.6, 0.2, 0.3, this.cached('rib', () => this.M.metal(1, 1)), { collide: false });
      this.fluorescent(0, 4.15, z + 2.5, { light: z % 10 === 0, intensity: 1.6, distance: 8, flicker: z > -30 ? 0.5 : 0 });
    }
    this.pipe(-3.1, 3.8, -60, -3.1, 3.8, -12, 0.13, 0x5b5e55);
    this.pipe(-2.8, 3.6, -60, -2.8, 3.6, -12, 0.07, 0x8a743c);
    this.pipe(3.1, 3.8, -60, 3.1, 3.8, -12, 0.13, 0x5b5e55);
    this.sign(0, 3.3, -24, 'SECTOR C', 'ANOMALOUS MATERIALS // NEXT STOP', 3.0, 0.75, { facing: 'z-' });
    this.sign(0, 3.3, -14.5, 'BLACK MESA', 'RESEARCH FACILITY', 3.0, 0.75, { facing: 'z-' });

    // Tram car itself (animated during intro)
    const tram = new THREE.Group();
    this.root.add(tram);
    const tramFloor = this.cached('tramFloor', () => this.M.plain(0x4a4e4a));
    const tramWall = this.cached('tramWall', () => this.M.plain(0x878b80));
    const tramTrim = this.cached('tramTrim', () => this.M.plain(0xd4a32c));
    this.box(0, -0.05, 0, 2.7, 0.12, 6.2, tramFloor, { collide: false, parent: tram });
    this.box(0, 2.45, 0, 2.7, 0.12, 6.2, tramFloor, { collide: false, parent: tram });
    // side pillars + lower/upper panels (windows open between)
    for (const sx of [-1.35, 1.35]) {
      this.box(sx, 0.65, 0, 0.08, 1.3, 6.2, tramWall, { collide: false, parent: tram });
      this.box(sx, 2.2, 0, 0.08, 0.3, 6.2, tramWall, { collide: false, parent: tram });
      this.box(sx, 1.3, -3.1, 0.08, 1.3, 0.12, tramTrim, { collide: false, parent: tram });
      this.box(sx, 1.3, 0, 0.08, 1.3, 0.12, tramWall, { collide: false, parent: tram });
      this.box(sx, 1.3, 3.1, 0.08, 1.3, 0.12, tramWall, { collide: false, parent: tram });
      // handrails
      this.cyl(sx * 0.85, 1.9, 0, 0.022, 6.0, tramTrim, { parent: tram }); // approximate horizontal handled below
    }
    // proper horizontal handrails
    for (const sx of [-1.15, 1.15]) {
      const m = this.mesh(UNIT_CYL, tramTrim, sx, 1.95, 0, 0.04, 5.8, 0.04, tram);
      m.rotation.x = Math.PI / 2;
    }
    // seats
    for (const sx of [-1.05, 1.05]) {
      for (const sz of [-2.0, -0.7, 0.7, 2.0]) {
        const seat = this.cached('seat', () => this.M.plain(0x4d5b5a));
        this.box(sx, 0.45, sz, 0.5, 0.08, 0.75, seat, { collide: false, parent: tram });
        this.box(sx * 1.18, 0.78, sz, 0.08, 0.65, 0.75, seat, { collide: false, parent: tram });
      }
    }
    // front doors (two sliding panels at z=3.1)
    const doorL = this.box(-0.62, 1.25, 3.1, 1.2, 2.4, 0.08, tramWall, { collide: false, parent: tram });
    const doorR = this.box(0.62, 1.25, 3.1, 1.2, 2.4, 0.08, tramWall, { collide: false, parent: tram });
    this.box(0, 2.2, 3.06, 2.4, 0.22, 0.06, tramTrim, { collide: false, parent: tram });
    // interior lights
    this.box(0, 2.36, -1.4, 0.7, 0.05, 1.2, new THREE.MeshBasicMaterial({ color: 0xf5e6c0 }), { collide: false, parent: tram });
    this.box(0, 2.36, 1.4, 0.7, 0.05, 1.2, new THREE.MeshBasicMaterial({ color: 0xf5e6c0 }), { collide: false, parent: tram });
    // route sign
    this.sign(0, 2.1, 3.02, 'SECTOR C', 'ANOMALOUS MATERIALS', 1.9, 0.42, { facing: 'z-', back: false });
    tram.position.set(0, 0, -46);
    this.tram = { group: tram, doorL, doorR, z: -46, arrival: false, doorOpen: 0 };
    this.tramLight = this.addPointLight(0, 2.1, -46, 0xffe9c0, 1.8, 7);
    this.updaters.push((dt, t) => {
      if (this.tram) {
        this.tramLight.light.position.z = this.tram.group.position.z;
        // subtle car vibration
        this.tramLight.light.intensity = this.tramLight.base * (0.92 + 0.08 * Math.sin(t * 22));
      }
    });
  }

  buildStation() {
    this.room(-9, 9, -12, 8, 0, 5.2, {
      back: [{ from: -3.2, to: 3.2, top: 5.2 }],
      front: [{ from: -1.6, to: 1.6, top: 3.2 }],
      wallTex: this.M.wall(1, 1),
    });
    // tram track pit / platform edges
    const edge = this.cached('hazard', () => this.M.hazard(6, 0.3));
    this.box(-2.6, 0.02, -8, 0.35, 0.04, 8, edge, { collide: false });
    this.box(2.6, 0.02, -8, 0.35, 0.04, 8, edge, { collide: false });
    const railMat = this.cached('rail', () => this.M.plain(0x4a4f4d, { metalness: 0.55 }));
    for (const x of [-1.05, 1.05]) this.box(x, 0.02, -8, 0.09, 0.04, 8, railMat, { collide: false });
    // overhead pipes and cable trays
    this.pipe(-8.6, 4.6, -12, -8.6, 4.6, 8, 0.14, 0x63685f);
    this.pipe(-8.3, 4.35, -12, -8.3, 4.35, 8, 0.07, 0x907437);
    this.pipe(8.6, 4.6, -12, 8.6, 4.6, 8, 0.14, 0x63685f);
    this.cable(-8.3, 4.2, -10, 8.3, 4.2, 6, 0.6);
    // fluorescent lights
    for (const z of [-8, -1, 5]) {
      this.fluorescent(-4, 5.05, z, { light: z === -1, intensity: 2.3, distance: 13, flicker: z === 5 ? 0.6 : 0 });
      this.fluorescent(4, 5.05, z, { light: z === -1, intensity: 2.3, distance: 13 });
    }
    // Signs
    this.sign(0, 4.1, 7.82, 'SECTOR C', 'ANOMALOUS MATERIALS DEPARTMENT', 4.6, 1.0, { facing: 'z-' });
    this.sign(-8.82, 2.8, -5, 'HEV SUIT', 'CHARGING STATION', 2.0, 0.6, { facing: 'x+' });
    this.sign(8.82, 2.8, 2, 'EMERGENCY', 'EXIT / LAMBDA CORE', 2.0, 0.6, { facing: 'x-' });

    // HEV suit charging station (orange suit on rack)
    const suitMat = this.cached('hev', () => this.M.hev());
    const dark = this.cached('darkMetal', () => this.M.plain(0x2a2e2d, { metalness: 0.4 }));
    this.box(-8.6, 1.5, -5, 0.5, 2.6, 1.3, dark);
    this.box(-8.3, 2.5, -5, 0.06, 0.5, 0.9, new THREE.MeshBasicMaterial({ color: 0xe8a838 }), { collide: false });
    // suit torso, helmet, arms, legs
    this.box(-8.25, 1.55, -5, 0.35, 0.95, 0.65, suitMat, { collide: false });
    this.sphere(-8.22, 2.25, -5, 0.24, suitMat);
    this.box(-8.25, 1.55, -5.48, 0.25, 0.8, 0.2, suitMat, { collide: false });
    this.box(-8.25, 1.55, -4.52, 0.25, 0.8, 0.2, suitMat, { collide: false });
    this.box(-8.25, 0.65, -5.22, 0.25, 0.8, 0.22, suitMat, { collide: false });
    this.box(-8.25, 0.65, -4.78, 0.25, 0.8, 0.22, suitMat, { collide: false });
    this.interactables.push({
      pos: new THREE.Vector3(-8.0, 1.4, -5),
      radius: 2.0,
      label: () => 'HEV SUIT CHARGER [E]',
      canUse: () => true,
      use: () => { this.audio.play('hev'); this.game.notify('HEV MARK IV — POWER AT 100%'); },
    });

    // Benches, trash cans, extinguisher, vending machine, phone
    this.bench(-6.5, 0, -9);
    this.bench(6.5, 0, -9);
    this.trashCan(-7.8, 0, -2);
    this.trashCan(7.8, 0, -2);
    this.fireExtinguisher(-8.7, 0.9, 6.5);
    this.fireExtinguisher(8.7, 0.9, -9.5);
    // vending machine
    this.box(8.55, 1.05, -4, 0.7, 2.1, 1.4, this.cached('vend', () => this.M.plain(0x8a3a2a)));
    this.box(8.18, 1.3, -4, 0.04, 1.0, 1.0, this.cached('vendFront', () => this.M.plain(0x1b2320, { emissive: 0x102018, emissiveIntensity: 0.5 })), { collide: false });
    // wall phone
    this.box(8.78, 1.55, 5, 0.16, 0.4, 0.3, dark, { collide: false });
    // vent with fan
    this.vent(8.82, 3.6, -6, 'x-');
    this.vent(-8.82, 3.6, 4, 'x+');
    // scattered papers, coffee cups, floor drain grates
    const paperMat = this.cached('paper', () => this.M.plain(0xd8d2bc));
    for (let i = 0; i < 14; i++) {
      const px = -7.5 + this.rand() * 15, pz = -10 + this.rand() * 17;
      const p = this.decal(px, 0.015, pz, 0.22, 0.3, paperMat);
      p.rotation.z = this.rand() * Math.PI;
    }
    for (const [gx, gz] of [[-4.5, 2], [4.5, 4], [0, -3]]) {
      this.decal(gx, 0.02, gz, 0.8, 0.8, this.cached('grateMat', () => this.M.grate(2, 2)));
    }
    // security camera
    this.securityCamera(8.6, 4.0, 6.5);
    // warning beacon & overhead sign
    this.beacon(-1.9, 3.35, 7.6, 0xffbb22);
    this.addDustMotes(-8.5, 8.5, -11, 7, 0.3, 4.8, 120);

    this.doorStation = this.slidingDoor(0, 8, 3.2, 3.2, { auto: true });
    this.addTrigger({ minX: -3, maxX: 3, minY: 0, maxY: 2.5, minZ: 4.5, maxZ: 7.5 }, () => {
      this.doorStation.open = true;
      this.audio.play('door');
      this.say('HEV', 'Welcome to Black Mesa, Mr. Freeman. Proceed to the Anomalous Materials Lab.');
    });

    // NPCs: scientist + guard
    this.npcSpawns.push({ type: 'scientist', x: 3.5, y: 0, z: 2.5, name: 'Dr. Kleiner' });
    this.npcSpawns.push({ type: 'guard', x: -3.5, y: 0, z: 4.5, name: 'Guard' });

    // First pickup: Health charger hint / ammo
    this.pickupDefs.push({ type: 'health', x: -7.2, y: 0.3, z: 5.5 });
  }

  buildCorridorA() {
    this.room(-3, 3, 8, 26, 0, 4.2, {
      back: [{ from: -1.6, to: 1.6, top: 3.2 }],
      front: [{ from: -1.6, to: 1.6, top: 3.2 }],
    });
    // Lower hazard stripe band
    const hz = this.cached('hazard', () => this.M.hazard(6, 0.3));
    this.box(-2.83, 0.45, 17, 0.04, 0.9, 18, hz, { collide: false });
    this.box(2.83, 0.45, 17, 0.04, 0.9, 18, hz, { collide: false });
    // Ceiling pipes & cable bundles
    for (const [x, y, r, c] of [[-2.4, 3.8, 0.12, 0x5d635f], [-2.0, 3.7, 0.07, 0x947c3e], [2.3, 3.85, 0.1, 0x5d635f], [2.0, 3.65, 0.06, 0x3b5258]]) {
      this.pipe(x, y, 8, x, y, 26, r, c);
    }
    this.cable(-2, 3.6, 9, 2, 3.5, 25, 0.45);
    this.cable(-2.4, 3.5, 12, 2.3, 3.5, 22, 0.3, 0x4a3b2a);
    // Lights
    this.fluorescent(0, 4.05, 12, { light: true, intensity: 2.0, distance: 9, flicker: 0.4 });
    this.fluorescent(0, 4.05, 18, { light: true, intensity: 2.0, distance: 9 });
    this.fluorescent(0, 4.05, 23.5, { light: true, intensity: 1.8, distance: 9, flicker: 0.8 });
    // Wall details
    this.sign(-2.82, 2.4, 13, 'RESTRICTED AREA', 'LEVEL C SECURITY // AUTHORIZED PERSONNEL', 2.4, 0.65, { facing: 'x+' });
    this.sign(2.82, 2.4, 21, 'ANOMALOUS', 'MATERIALS LAB →', 2.2, 0.6, { facing: 'x-' });
    this.vent(-2.82, 3.2, 16, 'x+');
    this.fireExtinguisher(2.6, 0.9, 14);
    this.trashCan(-2.4, 0, 20);
    // wall monitor & junction boxes
    this.box(2.82, 1.7, 11, 0.1, 0.6, 0.8, this.cached('jb', () => this.M.plain(0x3d4441, { metalness: 0.4 })), { collide: false });
    this.box(2.75, 1.7, 11, 0.03, 0.4, 0.6, this.cached('monitorMat', () => this.M.monitor()), { collide: false });
    // floor grate strip
    this.decal(0, 0.02, 16, 2.4, 1.0, this.cached('grateMat', () => this.M.grate(3, 1)));
    // small steam leak
    this.emitter(-2.4, 3.6, 19, { kind: 'steam', count: 10, spread: 0.2, life: 1.5 });
    this.addDustMotes(-2.7, 2.7, 9, 25, 0.3, 3.9, 60);

    // Security door requiring button
    this.doorA = this.slidingDoor(0, 26, 3.2, 3.2, { auto: false });
    this.button(2.84, 1.35, 23.2, 'x-', 'OPEN SECURITY DOOR [E]', () => {
      this.doorA.open = true;
      this.audio.play('door');
      this.say('HEV', 'Security door unlocked. Proceed into the test chamber.');
    });
    this.addTrigger({ minX: -2.6, maxX: 2.6, minY: 0, maxY: 2.5, minZ: 26.3, maxZ: 28 }, () => {
      this.game.setObjective('Получить образец Xen с тележки и поместить его в антимассовый спектрометр');
    });
  }

  buildTestChamber() {
    this.room(-13, 13, 26, 56, 0, 9, {
      back: [{ from: -1.6, to: 1.6, top: 3.2 }],
      front: [{ from: -1.6, to: 1.6, top: 3.2 }],
      wallTex: this.M.wall(1, 2),
    });
    // Hazard ring around central machine
    const hz = this.cached('hazard', () => this.M.hazard(4, 4));
    this.decal(0, 0.02, 41, 10, 10, hz);
    this.decal(0, 0.03, 41, 7.6, 7.6, this.cached('floorMat', () => this.M.floor(3, 3)));

    // Anti-Mass Spectrometer (central machine)
    const machine = new THREE.Group();
    machine.position.set(0, 0, 41);
    this.root.add(machine);
    const mDark = this.cached('mDark', () => this.M.plain(0x39403e, { metalness: 0.4 }));
    const mMetal = this.cached('mMetal', () => this.M.metal(2, 1));
    const mTrim = this.cached('mTrim', () => this.M.plain(0xd6a02c, { metalness: 0.3 }));
    this.cyl(0, 0.7, 0, 3.0, 1.4, mDark, { parent: machine });
    this.addCollider(0 - 3, 0 + 3, 41 - 3, 41 + 3, 0, 1.5, 'solid');
    this.cyl(0, 1.6, 0, 2.4, 0.5, mMetal, { parent: machine });
    this.cyl(0, 4.2, 0, 1.1, 5.0, mMetal, { parent: machine });
    for (const y of [2.5, 4.0, 5.5, 7.0]) {
      const ring = this.mesh(new THREE.TorusGeometry(1.75, 0.16, 8, 28), mMetal, 0, y, 0, 1, 1, 1, machine);
      ring.rotation.x = Math.PI / 2;
    }
    // rotating energy rings
    const rotRing1 = this.mesh(new THREE.TorusGeometry(2.2, 0.07, 6, 32), mTrim, 0, 4.5, 0, 1, 1, 1, machine);
    rotRing1.rotation.x = Math.PI / 2.4;
    const rotRing2 = this.mesh(new THREE.TorusGeometry(2.5, 0.05, 6, 32), mTrim, 0, 4.5, 0, 1, 1, 1, machine);
    rotRing2.rotation.x = -Math.PI / 3;
    this.updaters.push((dt) => { rotRing1.rotation.z += dt * 0.35; rotRing2.rotation.z -= dt * 0.25; });
    // glowing core
    const coreMat = new THREE.MeshBasicMaterial({ color: 0x6ee0d8 });
    this.sphere(0, 4.5, 0, 0.55, coreMat, machine);
    this.coreMat = coreMat;
    this.addPointLight(0, 4.5, 41, 0x88e8e0, 2.4, 12);
    // machine arm / emitter aimed at sample slot
    this.box(0, 1.8, -2.3, 1.4, 1.2, 1.0, mDark, { parent: machine, collide: false });
    this.box(0, 1.8, -2.9, 0.9, 0.7, 0.2, new THREE.MeshBasicMaterial({ color: 0x4ad9d0 }), { parent: machine, collide: false });
    // cables from ceiling to machine
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2;
      this.cable(Math.cos(a) * 3.5, 8.8, 41 + Math.sin(a) * 3.5, Math.cos(a) * 1.2, 5.5, 41 + Math.sin(a) * 1.2, 0.35);
    }
    // warning beacons on base
    for (const [bx, bz] of [[-2.5, -2.5], [2.5, -2.5], [-2.5, 2.5], [2.5, 2.5]]) this.beacon(bx, 1.5, 41 + bz, 0xff8822);

    // Sample cart at (0,0,34) with glass dome and Xen crystal
    const cart = new THREE.Group();
    cart.position.set(0, 0, 34);
    this.root.add(cart);
    this.box(0, 0.75, 0, 1.4, 0.12, 1.0, mMetal, { parent: cart, collide: false });
    this.box(0, 0.35, 0, 1.2, 0.7, 0.8, mDark, { parent: cart, collide: false });
    this.addCollider(-0.75, 0.75, 33.5, 34.5, 0, 1.1, 'solid');
    for (const sx of [-0.55, 0.55]) for (const sz of [-0.38, 0.38]) {
      this.cyl(sx, 0.15, sz, 0.12, 0.3, this.cached('wheel', () => this.M.plain(0x1c1f1e)), { parent: cart, collide: false });
    }
    const dome = this.sphere(0, 1.05, 0, 0.45, this.cached('glass', () => this.M.glass()), cart);
    const sampleCrystal = this.mesh(new THREE.OctahedronGeometry(0.22), this.cached('crystalMat', () => this.M.crystal()), 0, 0.95, 0, 1, 1.5, 1, cart);
    this.sampleCrystal = sampleCrystal;
    const sampleLight = this.addPointLight(0, 1.1, 34, 0x55e8da, 1.2, 4);
    this.updaters.push((dt, t) => { sampleCrystal.rotation.y += dt * 0.8; sampleCrystal.position.y = 0.95 + Math.sin(t * 2) * 0.04; });
    this.interactables.push({
      pos: new THREE.Vector3(0, 1, 34),
      radius: 2.4,
      label: () => this.game.hasSample ? 'ОБРАЗЕЦ УЖЕ У ВАС' : 'ВЗЯТЬ ОБРАЗЕЦ XEN [E]',
      canUse: () => !this.game.hasSample,
      use: () => {
        this.game.hasSample = true;
        sampleCrystal.visible = false;
        dome.visible = false;
        this.audio.play('pickup');
        this.say('HEV', 'Xen crystal sample acquired. Insert it into the Anti-Mass Spectrometer.');
        this.game.setObjective('Поместить образец в антимассовый спектрометр');
      },
    });

    // Insertion slot on spectrometer
    this.interactables.push({
      pos: new THREE.Vector3(0, 1.4, 38.2),
      radius: 2.4,
      label: () => this.game.hasSample ? 'ПОМЕСТИТЬ ОБРАЗЕЦ В СПЕКТРОМЕТР [E]' : 'АНТИМАССОВЫЙ СПЕКТРОМЕТР',
      canUse: () => this.game.hasSample && !this.cascadeActive,
      use: () => { this.game.hasSample = false; this.triggerCascade(); },
    });

    // Control consoles & chairs
    for (const [cx, cz, face] of [[-10.5, 31, 'z+'], [-10.5, 37, 'z+'], [-10.5, 46, 'z+'], [10.5, 31, 'z+'], [10.5, 37, 'z+']]) {
      this.consoleUnit(cx, 0, cz, face);
      this.box(cx + 1.5, 0.45, cz + 0.8, 0.55, 0.08, 0.55, this.cached('chair', () => this.M.plain(0x3c4642)), { collide: false });
      this.box(cx + 1.5, 0.8, cz + 1.05, 0.55, 0.65, 0.08, this.cached('chair', () => this.M.plain(0x3c4642)), { collide: false });
    }
    // Elevated catwalks along sides with stairs and railings
    const catMat = this.cached('grateMat', () => this.M.grate(2, 6));
    for (const sx of [-11.2, 11.2]) {
      this.box(sx, 3.2, 41, 2.6, 0.18, 24, catMat, { tag: 'catwalk' });
      for (let z = 30; z <= 52; z += 2.2) {
        this.cyl(sx + (sx < 0 ? 1.25 : -1.25), 3.75, z, 0.04, 1.1, mDark);
      }
      this.cyl(sx + (sx < 0 ? 1.25 : -1.25), 4.25, 41, 0.035, 24, mTrim).rotation.x = Math.PI / 2;
    }
    // stairs up at back corner (x=-11.2, z=29..31)
    for (let i = 0; i < 8; i++) {
      this.box(-11.2, 0.2 + i * 0.4, 28 + i * 0.35, 2.4, 0.4, 0.4, catMat, { tag: 'stair' });
    }
    for (let i = 0; i < 8; i++) {
      this.box(11.2, 0.2 + i * 0.4, 54 - i * 0.35, 2.4, 0.4, 0.4, catMat, { tag: 'stair' });
    }

    // Observation booth with G-Man behind glass (right wall)
    this.box(11.0, 5.0, 48, 0.12, 2.6, 7.0, this.cached('glass', () => this.M.glass()), { collide: false });
    this.box(11.0, 6.4, 48, 0.2, 0.2, 7.2, mDark, { collide: false });
    this.box(11.0, 3.6, 48, 0.2, 0.2, 7.2, mDark, { collide: false });
    this.fluorescent(11.2, 6.35, 48, { light: false, color: 0xffe8b0 });
    this.gManPos = new THREE.Vector3(11.8, 3.2, 48);

    // Ceiling light grid, crane rail, signs
    for (const z of [30, 37, 45, 52]) {
      this.fluorescent(-5, 8.8, z, { light: z === 37, intensity: 2.6, distance: 14, flicker: z === 30 ? 0.3 : 0 });
      this.fluorescent(5, 8.8, z, { light: z === 45, intensity: 2.6, distance: 14, flicker: z === 52 ? 0.6 : 0 });
    }
    this.box(-12.7, 8.2, 41, 0.3, 0.3, 28, mTrim, { collide: false });
    this.box(12.7, 8.2, 41, 0.3, 0.3, 28, mTrim, { collide: false });
    this.sign(0, 7.6, 25.85, 'ANOMALOUS MATERIALS', 'TEST CHAMBER B // ANTI-MASS SPECTROMETER', 6.0, 1.1, { facing: 'z+' });
    this.sign(0, 4.2, 55.82, 'CAUTION', 'HIGH ENERGY EXPERIMENT IN PROGRESS', 4.0, 0.8, { facing: 'z-' });
    // big lambda emblem on wall
    this.sign(-12.82, 5.0, 41, 'λ', 'BLACK MESA', 2.0, 2.0, { facing: 'x+', signOpts: { size: 96, lambda: false } });
    // pipes and hanging cables
    this.pipe(-12.6, 7.5, 27, -12.6, 7.5, 55, 0.16, 0x6a706a);
    this.pipe(12.6, 7.5, 27, 12.6, 7.5, 55, 0.16, 0x6a706a);
    this.vent(-12.82, 6.0, 34, 'x+');
    this.vent(12.82, 6.0, 34, 'x-');
    this.fireExtinguisher(-12.6, 0.9, 29);
    this.trashCan(-12.4, 0, 53);
    this.addDustMotes(-12, 12, 27, 55, 0.3, 8.5, 260);

    // side arm hidden in the chamber (the crowbar alone makes the cascade rough)
    this.pickupDefs.push({ type: 'pistol', x: -6.4, y: 0.32, z: 52.5 });
    this.pickupDefs.push({ type: 'ammo', x: -5.6, y: 0.32, z: 52.5 });

    // NPCs inside chamber
    this.npcSpawns.push({ type: 'scientist', x: -8, y: 0, z: 36, name: 'Dr. Kleiner' });
    this.npcSpawns.push({ type: 'scientist', x: 7, y: 0, z: 32, name: 'Technician' });
    this.npcSpawns.push({ type: 'guard', x: -4, y: 0, z: 51, name: 'Guard' });

    // Exit door — locked until cascade
    this.doorChamber = this.slidingDoor(0, 56, 3.2, 3.2, { auto: false });
    this.exitDoor = this.doorChamber;
    this.button(2.84, 1.35, 54.0, 'x-', 'ДВЕРЬ ЗАБЛОКИРОВАНА', () => {
      if (this.cascadeActive) { this.doorChamber.open = true; this.audio.play('door'); }
      else this.say('HEV', 'The chamber door is locked. Complete the experiment first.');
    });
  }

  triggerCascade() {
    if (this.cascadeActive) return;
    this.cascadeActive = true;
    this.game.onCascade();
    this.audio.play('cascade');
    this.audio.play('alarm');
    this.coreMat.color.setHex(0xff66ff);
    // Ceiling portal opens above machine
    const portal = this.mesh(new THREE.CircleGeometry(3.4, 40), this.cached('portalMat', () => this.M.portal()), 0, 8.85, 41, 1, 1, 1);
    portal.rotation.x = Math.PI / 2;
    this.portal = portal;
    this.updaters.push((dt, t) => {
      portal.rotation.z += dt * 0.4;
      portal.scale.setScalar(1 + Math.sin(t * 3) * 0.04);
    });
    this.addPointLight(0, 7.5, 41, 0xa56bff, 4.0, 18);
    this.emitter(0, 8.2, 41, { kind: 'portal', count: 34, spread: 4.5, life: 1.6 });
    this.emitter(-3, 2.0, 41, { kind: 'spark', count: 16, spread: 0.6, life: 0.8 });
    this.emitter(3, 2.0, 41, { kind: 'spark', count: 16, spread: 0.6, life: 0.8 });
    // Red emergency lighting
    for (const l of this.lights) {
      if (l.light.position.z > 26 && l.light.position.z < 56) {
        l.light.color.setHex(0xff5533);
        l.flicker = 0.9;
      }
    }
    this.beacon(0, 3.2, 38, 0xff2020);
    // Unlock exit & spawn enemies
    setTimeout(() => {
      this.doorChamber.open = true;
      this.audio.play('door');
    }, 3500);
    this.enemySpawns.push(
      { type: 'headcrab', x: -2.5, y: 4.5, z: 39, drop: true },
      { type: 'headcrab', x: 2.8, y: 4.5, z: 43, drop: true },
      { type: 'headcrab', x: 0.5, y: 4.5, z: 45, drop: true },
      { type: 'zombie', x: -7.5, y: 0, z: 48 },
      { type: 'zombie', x: 7.0, y: 0, z: 44 }
    );
    this.game.spawnAdditionalEnemies();
    this.say('G-MAN', 'The resonance cascade... most unfortunate. But it presents certain opportunities.');
    this.game.setObjective('Выбраться из испытательной камеры через аварийный выход');
    this.audio.setAmbient(0.09);
    this.game.triggerAlarmLoop();
  }

  buildCorridorB() {
    this.room(-3.5, 3.5, 56, 86, 0, 4.2, {
      back: [{ from: -1.6, to: 1.6, top: 3.2 }],
      front: [{ from: -1.6, to: 1.6, top: 3.2 }],
      right: [{ from: 65, to: 75, top: 3.0 }],
    });
    // Side supply alcove
    this.room(3.5, 8.5, 65, 75, 0, 4.2, {
      left: [{ from: 65, to: 75, top: 3.0 }],
    });
    // Damage details
    const hz = this.cached('hazard', () => this.M.hazard(6, 0.3));
    this.box(-3.33, 0.45, 62, 0.04, 0.9, 12, hz, { collide: false });
    this.box(3.33, 0.45, 62, 0.04, 0.9, 12, hz, { collide: false });
    // broken ceiling panel hanging askew
    const panel = this.box(1.2, 3.95, 61, 1.6, 0.08, 1.6, this.cached('ceilMat', () => this.M.ceiling(1, 1)), { collide: false });
    panel.rotation.z = 0.35;
    panel.rotation.x = -0.2;
    // exposed sparking wire
    this.cable(-3.2, 3.8, 60, 0.5, 2.7, 62, 0.4, 0x241d17);
    this.emitter(0.4, 2.7, 62, { kind: 'spark', count: 12, spread: 0.2, life: 0.7 });
    // broken pipe spraying steam
    this.pipe(-3.2, 3.4, 56, -3.2, 3.4, 68, 0.11, 0x7a6d52);
    this.pipe(-3.2, 3.4, 70, -3.2, 3.4, 86, 0.11, 0x7a6d52);
    this.emitter(-3.0, 3.2, 69, { kind: 'steam', count: 20, spread: 0.35, life: 1.7 });
    // blood decals & scorch
    this.decal(-1.2, 0.025, 64, 1.6, 1.6, this.cached('bloodMat', () => this.M.blood()));
    this.decal(1.7, 0.025, 72, 1.2, 1.2, this.cached('bloodMat', () => this.M.blood()));
    this.decal(0, 0.025, 60, 1.4, 1.4, this.cached('scorchMat', () => this.M.scorch()));
    // overturned cart / crates
    this.crate(-2.2, 0, 67, { loot: 'health' });
    this.crate(2.2, 0, 76, { loot: 'pistol' });
    this.crate(6.5, 0, 68, { loot: 'shotgun' });
    this.crate(6.5, 0, 71.2, { loot: 'armor' });
    // emergency lights (flickering red)
    this.fluorescent(0, 4.05, 59.5, { light: true, color: 0xff8866, intensity: 1.9, distance: 9, flicker: 0.9 });
    this.fluorescent(0, 4.05, 70, { light: true, color: 0xff8866, intensity: 1.8, distance: 10, flicker: 0.8 });
    this.fluorescent(6, 4.05, 70, { light: true, color: 0xffe0b0, intensity: 1.7, distance: 8 });
    this.fluorescent(0, 4.05, 81, { light: true, color: 0xff8866, intensity: 1.8, distance: 9, flicker: 0.5 });
    this.sign(0, 3.2, 56.15, 'EMERGENCY', 'SECTOR C EVACUATION ROUTE', 3.4, 0.7, { facing: 'z+' });
    this.sign(3.33, 2.2, 64, 'SUPPLY', 'CRATES / AMMO', 1.8, 0.5, { facing: 'x+' });
    this.beacon(-3.1, 3.0, 57.5, 0xff3322);
    this.beacon(3.1, 3.0, 84, 0xff3322);
    // Toxic canal at z=75..86: recessed green pool below a narrow grate walkway
    this.box(0, -1.6, 80.5, 6.6, 0.2, 11, this.cached('toxicMat', () => this.M.toxic(2, 4)), { collide: false });
    this.box(0, -0.8, 80.5, 6.6, 1.6, 11, this.cached('toxicSide', () => this.M.plain(0x2b3b2b)), { collide: false });
    // walkway over the canal (with real collision)
    this.box(0, -0.05, 80.5, 2.2, 0.12, 11, this.cached('grateMat', () => this.M.grate(2, 6)), { tag: 'floor' });
    for (const sx of [-1.15, 1.15]) {
      this.cyl(sx, 0.5, 80.5, 0.035, 11, this.cached('railMat', () => this.M.plain(0x7a6b3e, { metalness: 0.4 }))).rotation.x = Math.PI / 2;
      for (let z = 76; z <= 85; z += 2.2) this.cyl(sx, 0.25, z, 0.03, 0.6, this.cached('railMat', () => this.M.plain(0x7a6b3e, { metalness: 0.4 })));
    }
    this.addPointLight(0, -0.9, 80.5, 0x55c044, 1.5, 9);
    this.emitter(0, -0.5, 80.5, { kind: 'steam', count: 10, spread: 4, life: 2.4 });
    this.addDustMotes(-3, 3, 57, 85, 0.3, 4, 90);

    // Enemies in corridor
    this.enemySpawns.push(
      { type: 'headcrab', x: -1.5, y: 0, z: 63 },
      { type: 'headcrab', x: 1.8, y: 0, z: 74 },
      { type: 'zombie', x: 0.5, y: 0, z: 69 },
      { type: 'headcrab', x: 0, y: 0, z: 83 }
    );
    this.pickupDefs.push({ type: 'health', x: 6.0, y: 0.3, z: 73 });
    this.pickupDefs.push({ type: 'mp5', x: 6.8, y: 0.3, z: 66 });
    this.pickupDefs.push({ type: 'ammo', x: 5.4, y: 0.3, z: 67.5 });
    this.pickupDefs.push({ type: 'ammo', x: 5.4, y: 0.3, z: 69 });

    // Door to catwalk hall requires a button inside alcove
    this.doorB = this.slidingDoor(0, 86, 3.2, 3.2, { auto: false });
    this.button(8.32, 1.35, 72, 'x-', 'ОТКРЫТЬ ШЛЮЗ ЛАМБДА-ЯДРА [E]', () => {
      this.doorB.open = true;
      this.audio.play('door');
      this.say('HEV', 'Bulkhead open. Lambda Core access beyond.');
      this.game.setObjective('Пройти по переходу к Лямбда-ядру');
    });
  }

  buildCatwalkHall() {
    this.room(-8, 8, 86, 112, -2, 7, {
      back: [{ from: -1.6, to: 1.6, top: 3.2 }],
      front: [{ from: -1.6, to: 1.6, top: 3.2 }],
      floor: false,
      ceilTex: this.M.ceiling(4, 6),
    });
    // toxic pool below
    this.box(0, -1.85, 99, 15.6, 0.2, 25.6, this.cached('toxicMat', () => this.M.toxic(4, 6)), { collide: false });
    this.addPointLight(0, -1.0, 99, 0x49c23c, 2.0, 16);
    this.emitter(0, -1.2, 99, { kind: 'steam', count: 26, spread: 12, life: 2.8 });
    // central walkway + side platforms
    this.box(0, -0.06, 99, 3.0, 0.14, 26, this.cached('grateMat', () => this.M.grate(2, 10)), { tag: 'floor' });
    this.box(-6.5, -0.06, 99, 2.8, 0.14, 22, this.cached('grateMat', () => this.M.grate(2, 8)), { tag: 'floor' });
    this.box(6.5, -0.06, 99, 2.8, 0.14, 22, this.cached('grateMat', () => this.M.grate(2, 8)), { tag: 'floor' });
    // cross bridges
    this.box(0, -0.06, 94, 13, 0.14, 2.0, this.cached('grateMat', () => this.M.grate(6, 1)), { tag: 'floor' });
    this.box(0, -0.06, 105, 13, 0.14, 2.0, this.cached('grateMat', () => this.M.grate(6, 1)), { tag: 'floor' });
    // railings along central walkway (with gaps at cross bridges)
    const rail = this.cached('railMat', () => this.M.plain(0x7a6b3e, { metalness: 0.4 }));
    for (const sx of [-1.55, 1.55]) {
      for (const [a, b] of [[86.5, 92.8], [95.2, 103.8], [106.2, 111.5]]) {
        const len = b - a, mid = (a + b) / 2;
        this.cyl(sx, 0.55, mid, 0.035, len, rail).rotation.x = Math.PI / 2;
        this.cyl(sx, 0.25, mid, 0.025, len, rail).rotation.x = Math.PI / 2;
        for (let z = a; z <= b; z += 1.6) this.cyl(sx, 0.28, z, 0.03, 0.6, rail);
      }
    }
    // crates & supplies on platforms
    this.crate(-6.5, 0, 90, { loot: 'armor' });
    this.crate(-6.5, 0, 101, { loot: 'grenade' });
    this.crate(6.5, 0, 91, { loot: 'mp5' });
    this.crate(6.5, 0, 108, { loot: 'health' });
    // overhead pipes, fans, lights
    for (const x of [-6.8, -5.5, 5.5, 6.8]) this.pipe(x, 6.2, 86, x, 6.2, 112, 0.15, 0x61675f);
    for (const z of [90, 98, 106]) {
      this.fluorescent(0, 6.85, z, { light: true, color: 0xffe8c0, intensity: 2.2, distance: 14, flicker: z === 98 ? 0.5 : 0 });
      this.vent(-7.82, 4.5, z, 'x+');
      this.vent(7.82, 4.5, z, 'x-');
    }
    this.sign(0, 5.5, 86.15, 'LAMBDA CORE', 'REACTOR ACCESS // LEVEL 3', 4.6, 0.9, { facing: 'z+' });
    this.sign(0, 5.5, 111.82, 'DANGER', 'RESONANCE CASCADE CONTAINMENT', 4.6, 0.9, { facing: 'z-' });
    this.beacon(-7.2, 5.0, 87, 0xff9922);
    this.beacon(7.2, 5.0, 111, 0xff9922);
    this.cable(-7, 6.0, 88, 7, 5.8, 110, 1.2);
    this.addDustMotes(-7.5, 7.5, 87, 111, 0.3, 6.5, 180);

    this.enemySpawns.push(
      { type: 'headcrab', x: -6.5, y: 0, z: 96 },
      { type: 'zombie', x: 6.4, y: 0, z: 97 },
      { type: 'houndeye', x: 0, y: 0, z: 103 },
      { type: 'zombie', x: 0, y: 0, z: 108 },
      { type: 'headcrab', x: 6.5, y: 0, z: 102 }
    );
    this.pickupDefs.push({ type: 'shotgun', x: -6.5, y: 0.3, z: 95 });
    this.pickupDefs.push({ type: 'ammoShotgun', x: -5.8, y: 0.3, z: 96.5 });
    this.pickupDefs.push({ type: 'ammoRPG', x: 6.5, y: 0.3, z: 104 });
    this.pickupDefs.push({ type: 'grenade', x: 6.5, y: 0.3, z: 105.6 });
    this.pickupDefs.push({ type: 'battery', x: -6.5, y: 0.3, z: 107 });

    this.doorC = this.slidingDoor(0, 112, 3.2, 3.2, { auto: true });
  }

  buildLambdaCore() {
    this.room(-14, 14, 112, 144, 0, 14, {
      back: [{ from: -1.6, to: 1.6, top: 3.2 }],
      wallTex: this.M.wall(1, 3),
    });
    // Central reactor with vertical portal
    const mMetal = this.cached('mMetal', () => this.M.metal(2, 1));
    const mTrim = this.cached('mTrim', () => this.M.plain(0xd6a02c, { metalness: 0.3 }));
    this.cyl(0, 0.6, 128, 4.5, 1.2, this.cached('mDark', () => this.M.plain(0x39403e, { metalness: 0.4 })), { collide: true });
    this.cyl(0, 6.5, 128, 1.6, 11, mMetal);
    const reactorPortal = this.mesh(new THREE.PlaneGeometry(3.2, 8.5), this.cached('portalMat', () => this.M.portal()), 0, 6.2, 128, 1, 1, 1);
    reactorPortal.rotation.y = Math.PI / 2;
    const r2 = this.mesh(new THREE.PlaneGeometry(3.2, 8.5), this.cached('portalMat', () => this.M.portal()), 0, 6.2, 128, 1, 1, 1);
    r2.rotation.y = -Math.PI / 2;
    for (const y of [3, 6, 9, 12]) {
      const ring = this.mesh(new THREE.TorusGeometry(3.4, 0.2, 8, 32), mMetal, 0, y, 128, 1, 1, 1);
      ring.rotation.x = Math.PI / 2;
    }
    const spin = this.mesh(new THREE.TorusGeometry(4.2, 0.1, 6, 36), mTrim, 0, 6.5, 128, 1, 1, 1);
    spin.rotation.x = Math.PI / 2.3;
    this.updaters.push((dt, t) => { spin.rotation.z += dt * 0.3; reactorPortal.scale.x = 1 + Math.sin(t * 2.5) * 0.05; });
    this.addPointLight(0, 6, 128, 0x9b6bff, 3.8, 20);
    this.emitter(0, 6, 128, { kind: 'portal', count: 34, spread: 3.5, life: 1.8 });
    // hazard floor ring
    this.decal(0, 0.02, 128, 12, 12, this.cached('hazard', () => this.M.hazard(4, 4)));
    this.decal(0, 0.03, 128, 9.2, 9.2, this.cached('floorMat', () => this.M.floor(3, 3)));

    // elevated catwalks around the reactor
    for (const sx of [-10, 10]) {
      this.box(sx, 4.0, 128, 3.2, 0.2, 24, this.cached('grateMat', () => this.M.grate(2, 8)), { tag: 'catwalk' });
      for (let z = 117; z <= 139; z += 2.4) this.cyl(sx + (sx < 0 ? 1.5 : -1.5), 4.6, z, 0.04, 1.2, mTrim);
      this.cyl(sx + (sx < 0 ? 1.5 : -1.5), 5.15, 128, 0.04, 24, mTrim).rotation.x = Math.PI / 2;
    }
    // stairs to side catwalk
    for (let i = 0; i < 10; i++) {
      this.box(-10, 0.2 + i * 0.4, 114 + i * 0.4, 3.0, 0.4, 0.45, this.cached('grateMat', () => this.M.grate(2, 1)), { tag: 'stair' });
      this.box(10, 0.2 + i * 0.4, 114 + i * 0.4, 3.0, 0.4, 0.45, this.cached('grateMat', () => this.M.grate(2, 1)), { tag: 'stair' });
    }

    // Exit teleporter at far end
    this.cyl(0, 0.08, 140, 2.0, 0.16, this.cached('mDark', () => this.M.plain(0x39403e, { metalness: 0.4 })));
    const padRing = this.mesh(new THREE.TorusGeometry(1.7, 0.08, 8, 32), new THREE.MeshBasicMaterial({ color: 0x6bf0d0 }), 0, 0.18, 140);
    padRing.rotation.x = Math.PI / 2;
    this.sign(0, 3.5, 143.82, 'LAMBDA TELEPORT', 'EVACUATION // GORDON FREEMAN', 5.0, 1.0, { facing: 'z-' });
    this.addPointLight(0, 1.2, 140, 0x66e8d0, 2.0, 8);
    this.addTrigger({ minX: -1.7, maxX: 1.7, minY: 0, maxY: 2.5, minZ: 138.8, maxZ: 141.2 }, () => {
      this.game.onWin();
    });

    // Lights, pipes, consoles, beacons
    for (const z of [116, 124, 134, 141]) {
      this.fluorescent(-7, 13.8, z, { light: z === 124, intensity: 2.4, distance: 15, flicker: z === 134 ? 0.6 : 0 });
      this.fluorescent(7, 13.8, z, { light: z === 134, intensity: 2.4, distance: 15 });
    }
    for (const x of [-13, -11.5, 11.5, 13]) this.pipe(x, 12.5, 113, x, 12.5, 143, 0.18, 0x5f665f);
    this.cable(-13, 12, 114, 13, 12, 142, 1.6);
    this.consoleUnit(-12, 0, 120, 'z+');
    this.consoleUnit(12, 0, 120, 'z+');
    this.consoleUnit(-12, 0, 136, 'z+');
    this.sign(0, 10.5, 112.15, 'λ CORE', 'ANOMALOUS MATERIALS REACTOR', 5.6, 1.2, { facing: 'z+' });
    this.beacon(-4.5, 1.3, 123.5, 0xaa66ff);
    this.beacon(4.5, 1.3, 132.5, 0xaa66ff);
    this.crate(-11, 0, 126, { loot: 'health' });
    this.crate(11, 0, 126, { loot: 'rpg' });
    this.crate(-11, 0, 131, { loot: 'armor' });
    this.trashCan(-13, 0, 116);
    this.fireExtinguisher(13.5, 0.9, 118);
    this.decal(-2, 0.025, 120, 1.8, 1.8, this.cached('bloodMat', () => this.M.blood()));
    this.decal(3, 0.025, 134, 1.4, 1.4, this.cached('scorchMat', () => this.M.scorch()));
    this.addDustMotes(-13, 13, 113, 143, 0.4, 13, 300);

    this.enemySpawns.push(
      { type: 'zombie', x: -5, y: 0, z: 120 },
      { type: 'zombie', x: 5, y: 0, z: 133 },
      { type: 'headcrab', x: 0, y: 0, z: 118 },
      { type: 'houndeye', x: -6, y: 0, z: 130 },
      { type: 'alienslave', x: 3, y: 0, z: 136 }
    );
    this.pickupDefs.push({ type: 'rpg', x: -10, y: 0.3, z: 129 });
    this.pickupDefs.push({ type: 'health', x: 10, y: 0.3, z: 121 });
    this.pickupDefs.push({ type: 'armor', x: 0, y: 0.3, z: 116 });

    // G-Man cameo near the teleporter
    this.npcSpawns.push({ type: 'gman', x: 2.9, y: 0, z: 139.5, name: 'G-Man' });
  }

  buildGlobalDetails() {
    // Global dim ambient so tiny specular glints still read against dark industrial interiors
    this.scene.add(new THREE.AmbientLight(0x8a948c, 0.42));
    const hemi = new THREE.HemisphereLight(0xb8c4b8, 0x353b32, 0.55);
    this.scene.add(hemi);
  }

  securityCamera(x, y, z) {
    const dark = this.cached('camDark', () => this.M.plain(0x2d3230, { metalness: 0.4 }));
    this.box(x, y, z, 0.25, 0.16, 0.25, dark, { collide: false });
    const head = new THREE.Group();
    head.position.set(x - 0.2, y, z);
    this.root.add(head);
    this.box(0, 0, 0, 0.3, 0.18, 0.2, dark, { collide: false, parent: head });
    const lens = this.sphere(-0.17, 0, 0, 0.06, new THREE.MeshBasicMaterial({ color: 0x551111 }), head);
    this.updaters.push((dt, t) => { head.rotation.y = Math.sin(t * 0.6) * 0.6; });
  }

  say(speaker, text) {
    this.game.say(speaker, text);
  }

  update(dt, t) {
    // Tram intro animation
    if (this.tram && this.tramRunning && !this.tram.arrival) {
      const prev = this.tram.z;
      this.tram.z = Math.min(-15, this.tram.z + dt * 3.4);
      this.tram.group.position.z = this.tram.z;
      if (this.tramLight) this.tramLight.light.position.z = this.tram.z;
      if (Math.floor(prev / 3) !== Math.floor(this.tram.z / 3)) this.audio.play('tram', 0.6);
      if (this.tram.z >= -15) {
        this.tram.arrival = true;
        this.game.onTramArrival();
      }
    }
    if (this.tram && this.tram.arrival) {
      this.tram.doorOpen = Math.min(1, this.tram.doorOpen + dt * 0.9);
      this.tram.doorL.position.x = -0.62 - this.tram.doorOpen * 1.1;
      this.tram.doorR.position.x = 0.62 + this.tram.doorOpen * 1.1;
    }
    for (const u of this.updaters) u(dt, t);
    for (const l of this.lights) {
      if (l.flicker) {
        const f = Math.sin(t * 17 + l.seed) * Math.sin(t * 5.7 + l.seed * 3);
        l.light.intensity = l.base * (f > -0.55 ? 0.75 + 0.25 * f : 0.12);
      }
    }
  }
}
