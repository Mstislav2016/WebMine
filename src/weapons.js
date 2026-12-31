import * as THREE from 'three';
import { rng } from './textures.js';

// ---------------------------------------------------------------------------
// Weapon definitions: faithful-ish Half-Life 1 numbers, scaled to our meters.
// ---------------------------------------------------------------------------
export const WEAPONS = [
  {
    id: 'crowbar', slot: 1, name: 'ЛОМ', damage: 25, type: 'melee',
    rate: 0.55, ammo: Infinity, clip: Infinity, spread: 0,
  },
  {
    id: 'pistol', slot: 2, name: '9MM ПИСТОЛЕТ', damage: 12, type: 'hitscan',
    rate: 0.17, ammo: 170, clip: 17, reload: 1.4, spread: 0.012, recoil: 0.9,
  },
  {
    id: 'shotgun', slot: 3, name: 'ДРОБОВИК', damage: 9, type: 'hitscan', pellets: 7,
    rate: 0.75, ammo: 125, clip: 8, reload: 2.4, spread: 0.055, recoil: 2.6,
  },
  {
    id: 'mp5', slot: 4, name: 'MP5', damage: 10, type: 'hitscan',
    rate: 0.085, ammo: 250, clip: 50, reload: 1.9, spread: 0.022, recoil: 0.8,
  },
  {
    id: 'grenade', slot: 5, name: 'ГРАНАТА', damage: 90, type: 'projectile',
    rate: 0.9, ammo: 10, clip: Infinity, spread: 0,
  },
  {
    id: 'rpg', slot: 6, name: 'РПГ', damage: 110, type: 'rocket',
    rate: 1.1, ammo: 20, clip: 1, reload: 2.2, spread: 0.004, recoil: 3.2,
  },
];

const GEO = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 12),
  sph: new THREE.SphereGeometry(0.5, 10, 8),
  cone: new THREE.ConeGeometry(0.5, 1, 12),
};

function makeWeaponFactory(M) {
  const r = rng(4711);
  const gunMetal = M.plain(0x2f3433, { metalness: 0.6, roughness: 0.55 });
  const darkMetal = M.plain(0x1d2120, { metalness: 0.5, roughness: 0.6 });
  const wood = M.plain(0x6b4a2a, { roughness: 0.85 });
  const plastic = M.plain(0x39403a, { roughness: 0.8 });
  const green = M.plain(0x4d5a3a, { roughness: 0.8 });
  const steel = M.plain(0x5c6360, { metalness: 0.7, roughness: 0.4 });

  const b = (parent, mtl, x, y, z, w, h, d, rot) => {
    const m = new THREE.Mesh(GEO.box, mtl);
    m.position.set(x, y, z);
    m.scale.set(w, h, d);
    if (rot) m.rotation.set(rot[0] || 0, rot[1] || 0, rot[2] || 0);
    parent.add(m);
    return m;
  };
  const c = (parent, mtl, x, y, z, rad, len, axis = 'y', rot) => {
    const m = new THREE.Mesh(GEO.cyl, mtl);
    m.position.set(x, y, z);
    m.scale.set(rad * 2, len, rad * 2);
    if (axis === 'z') m.rotation.x = Math.PI / 2;
    if (axis === 'x') m.rotation.z = Math.PI / 2;
    if (rot) m.rotation.set(rot[0] || 0, rot[1] || 0, rot[2] || 0);
    parent.add(m);
    return m;
  };

  // ---- Crowbar
  function crowbar() {
    const g = new THREE.Group();
    c(g, steel, 0, 0, -0.18, 0.018, 0.62, 'z');
    const mid = c(g, steel, 0, 0.02, 0.1, 0.018, 0.24, 'z');
    mid.position.y = 0.02;
    b(g, steel, 0, 0.09, 0.2, 0.035, 0.16, 0.04, [0.5, 0, 0]);
    // claw tip
    b(g, steel, 0.012, 0.17, 0.26, 0.02, 0.09, 0.035, [0.9, 0, 0]);
    b(g, steel, -0.012, 0.17, 0.26, 0.02, 0.09, 0.035, [0.9, 0, 0]);
    // red painted handle
    b(g, M.plain(0x9a2c1e, { roughness: 0.75 }), 0, 0, 0.02, 0.045, 0.045, 0.2);
    return g;
  }

  // ---- 9mm Pistol (Glock-ish, HL style)
  function pistol() {
    const g = new THREE.Group();
    b(g, darkMetal, 0, 0.05, -0.1, 0.055, 0.075, 0.24);      // slide
    b(g, gunMetal, 0, 0.05, 0.04, 0.05, 0.05, 0.06);          // rear slide block
    b(g, darkMetal, 0, 0.0, 0.06, 0.05, 0.05, 0.1, [0.35, 0, 0]); // grip
    b(g, gunMetal, 0, 0.015, -0.02, 0.045, 0.05, 0.09);       // frame
    c(g, gunMetal, 0, 0.005, -0.06, 0.012, 0.06, 'z');        // barrel tip
    b(g, plastic, 0, 0.085, -0.2, 0.012, 0.012, 0.02);        // front sight
    b(g, plastic, 0, 0.085, 0.0, 0.014, 0.012, 0.02);         // rear sight
    b(g, steel, 0, 0.03, 0.01, 0.012, 0.03, 0.02);            // trigger guard bit
    b(g, plastic, 0, -0.03, 0.1, 0.04, 0.08, 0.03);           // magazine base
    return g;
  }

  // ---- Shotgun (SPAS-like with pump)
  function shotgun() {
    const g = new THREE.Group();
    b(g, darkMetal, 0, 0.06, -0.18, 0.055, 0.055, 0.5);       // receiver top
    c(g, gunMetal, 0, 0.085, -0.3, 0.021, 0.42, 'z');         // barrel
    c(g, gunMetal, 0, 0.045, -0.28, 0.024, 0.36, 'z');        // tube mag
    b(g, wood, 0, 0.045, -0.26, 0.062, 0.06, 0.16);           // pump
    b(g, darkMetal, 0, 0.02, 0.05, 0.05, 0.1, 0.16, [0.25, 0, 0]); // grip
    b(g, wood, 0, 0.02, 0.17, 0.05, 0.1, 0.16, [0.18, 0, 0]);  // stock
    b(g, plastic, 0, 0.11, -0.49, 0.012, 0.03, 0.012);         // front bead
    b(g, steel, 0, 0.0, -0.05, 0.05, 0.02, 0.06);             // loading gate
    return g;
  }

  // ---- MP5 (box mag, foregrip, retractable stock)
  function mp5() {
    const g = new THREE.Group();
    b(g, darkMetal, 0, 0.05, -0.14, 0.06, 0.075, 0.34);       // receiver
    c(g, gunMetal, 0, 0.06, -0.36, 0.016, 0.28, 'z');         // barrel
    b(g, plastic, 0, -0.02, -0.06, 0.05, 0.16, 0.075);        // box magazine
    b(g, plastic, 0, 0.005, 0.06, 0.05, 0.09, 0.11, [0.3, 0, 0]); // grip
    b(g, plastic, 0, 0.03, -0.24, 0.05, 0.05, 0.14);          // foregrip/handguard
    b(g, darkMetal, 0, 0.075, 0.14, 0.03, 0.03, 0.16);        // stock
    b(g, darkMetal, 0, 0.1, -0.1, 0.02, 0.035, 0.02);         // rear sight
    b(g, steel, 0, 0.088, -0.47, 0.028, 0.028, 0.03);         // flash hider
    return g;
  }

  // ---- Grenade
  function grenade() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(GEO.sph, green);
    body.scale.set(0.11, 0.15, 0.11);
    g.add(body);
    c(g, steel, 0, 0.09, 0, 0.03, 0.05, 'y');
    b(g, steel, 0.03, 0.1, 0, 0.05, 0.012, 0.012);
    // leverage ring
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.006, 6, 12), steel);
    ring.position.set(-0.04, 0.06, 0);
    g.add(ring);
    return g;
  }

  // ---- RPG (Python / LTCM launcher style)
  function rpg() {
    const g = new THREE.Group();
    c(g, darkMetal, 0, 0.05, -0.12, 0.055, 0.62, 'z');        // main tube
    c(g, gunMetal, 0, 0.05, -0.46, 0.07, 0.14, 'z');          // muzzle flare cone
    b(g, plastic, 0, -0.03, -0.02, 0.05, 0.1, 0.12, [0.28, 0, 0]); // grip
    b(g, plastic, 0, 0.0, 0.1, 0.05, 0.08, 0.14, [0.1, 0, 0]);     // rear grip
    b(g, darkMetal, 0.06, 0.11, -0.14, 0.02, 0.06, 0.2);      // sight rail
    b(g, plastic, 0.075, 0.14, -0.14, 0.012, 0.05, 0.05);      // sight
    c(g, steel, 0.05, -0.02, -0.3, 0.012, 0.16, 'z');          // bipod leg
    c(g, steel, -0.05, -0.02, -0.3, 0.012, 0.16, 'z');
    // loaded rocket
    c(g, M.plain(0x7d3b22, { roughness: 0.7 }), 0, 0.05, -0.5, 0.035, 0.16, 'z');
    const nose = new THREE.Mesh(GEO.cone, M.plain(0x9a5b2c, { roughness: 0.7 }));
    nose.position.set(0, 0.05, -0.61);
    nose.rotation.x = -Math.PI / 2;
    g.add(nose);
    return g;
  }

  return { crowbar, pistol, shotgun, mp5, grenade, rpg };
}

// Hands (HEV gloves) built around the weapon so it reads as a first-person model
function addHands(group, model, id, M) {
  const hev = M.hev();
  const glove = M.plain(0xd69a24, { roughness: 0.8 });
  const steelPlate = M.plain(0x9aa09a, { metalness: 0.4, roughness: 0.6 });
  const box = new THREE.BoxGeometry(1, 1, 1);
  const cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);

  const forearm = (side, x, y, z, rx, ry, len) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.set(rx, ry, 0);
    const f = new THREE.Mesh(box, hev);
    f.scale.set(0.09, 0.09, len);
    g.add(f);
    const kn = new THREE.Mesh(box, glove);
    kn.scale.set(0.1, 0.075, 0.09);
    kn.position.z = -len / 2 - 0.02;
    g.add(kn);
    const plate = new THREE.Mesh(box, steelPlate);
    plate.scale.set(0.095, 0.03, 0.12);
    plate.position.set(0, 0.05, -len / 2 + 0.02);
    g.add(plate);
    // fingers
    for (let i = 0; i < 3; i++) {
      const fi = new THREE.Mesh(box, glove);
      fi.scale.set(0.022, 0.022, 0.06);
      fi.position.set(-0.028 + i * 0.028, -0.035, -len / 2 - 0.07);
      g.add(fi);
    }
    group.add(g);
    return g;
  };

  const layout = {
    crowbar: { r: [0.02, -0.09, 0.02, 0.1, 0.1, 0.26], l: [-0.06, -0.1, -0.1, 0.25, -0.2, 0.26] },
    pistol: { r: [0.015, -0.085, 0.055, 0.2, 0.12, 0.24], l: null },
    shotgun: { r: [0.02, -0.085, 0.06, 0.22, 0.1, 0.24], l: [-0.02, -0.075, -0.24, 0.5, -0.18, 0.22] },
    mp5: { r: [0.02, -0.08, 0.05, 0.22, 0.1, 0.24], l: [-0.02, -0.07, -0.22, 0.5, -0.16, 0.22] },
    grenade: { r: [0.0, -0.1, -0.02, 0.3, 0.2, 0.2], l: null },
    rpg: { r: [0.02, -0.085, 0.02, 0.2, 0.14, 0.24], l: [-0.02, -0.08, -0.2, 0.45, -0.2, 0.22] },
  }[id];

  if (layout.r) forearm('r', ...layout.r);
  if (layout.l) forearm('l', ...layout.l);
}

export class WeaponSystem {
  constructor(camera, M, audio, world) {
    this.camera = camera;
    this.M = M;
    this.audio = audio;
    this.world = world;
    this.factory = makeWeaponFactory(M);
    this.rig = new THREE.Group();
    // Separate render pass so the weapon never clips into walls
    this.viewScene = new THREE.Scene();
    this.viewCam = new THREE.PerspectiveCamera(50, 1, 0.01, 12);
    this.viewCam.position.set(0, 0, 0);
    this.viewScene.add(this.viewCam);
    this.viewScene.add(this.rig);
    const key = new THREE.DirectionalLight(0xfff2d8, 2.1);
    key.position.set(0.6, 1.2, 1.4);
    this.viewScene.add(key);
    const fill = new THREE.DirectionalLight(0x93a8b8, 0.9);
    fill.position.set(-1, 0.2, 0.6);
    this.viewScene.add(fill);
    this.viewScene.add(new THREE.AmbientLight(0x6a7470, 1.1));

    this.models = {};
    this.basePos = new THREE.Vector3(0.17, -0.17, -0.34);
    for (const w of WEAPONS) {
      const g = this.factory[w.id]();
      addHands(g, g, w.id, M);
      g.visible = false;
      g.position.copy(this.basePos);
      this.rig.add(g);
      this.models[w.id] = g;
    }
    this.current = 'crowbar';
    this.models.crowbar.visible = true;
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.makeFlashTexture(), color: 0xffd27a, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
    }));
    this.flash.scale.set(0.28, 0.28, 1);
    this.flash.visible = false;
    this.rig.add(this.flash);
    this.flashLight = new THREE.PointLight(0xffc46a, 0, 4, 2);
    this.viewScene.add(this.flashLight);

    this.state = { bob: 0, kick: 0, sway: new THREE.Vector2(), reloadT: 0, actionT: 0, lowering: 0 };
    this.muzzleLocal = { crowbar: [0, 0.05, -0.5], pistol: [0, 0.07, -0.36], shotgun: [0, 0.085, -0.52], mp5: [0, 0.06, -0.52], grenade: [0, 0.1, -0.2], rpg: [0, 0.05, -0.66] };
    this.lastShot = -10;
    this.spreadBonus = 0;
  }

  makeFlashTexture() {
    const s = 64;
    const cv = document.createElement('canvas');
    cv.width = cv.height = s;
    const x = cv.getContext('2d');
    const g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(255,255,235,1)');
    g.addColorStop(0.35, 'rgba(255,196,90,0.85)');
    g.addColorStop(1, 'rgba(255,120,20,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, s, s);
    // star spikes
    x.strokeStyle = 'rgba(255,220,140,0.9)';
    x.lineWidth = 3;
    for (let i = 0; i < 4; i++) {
      x.save();
      x.translate(s / 2, s / 2);
      x.rotate(i * Math.PI / 4);
      x.beginPath();
      x.moveTo(0, -s * 0.45);
      x.lineTo(0, s * 0.45);
      x.stroke();
      x.restore();
    }
    const t = new THREE.CanvasTexture(cv);
    return t;
  }

  get def() { return WEAPONS.find(w => w.id === this.current); }

  setWeapon(id) {
    if (!this.models[id] || id === this.current) return false;
    this.models[this.current].visible = false;
    this.current = id;
    this.state.actionT = 0.42;
    this.state.lowering = 1;
    this.models[id].visible = true;
    this.audio.play('beep', 0.5);
    return true;
  }

  // Muzzle position in the MAIN scene. The view model lives in its own scene, so
  // instead of reading its world matrix we re-apply the camera transform to the
  // authored local muzzle offset (plus the current recoil/bob pose of the model).
  worldMuzzle(out) {
    const cam = this.camera;
    const p = this.muzzleLocal[this.current];
    const model = this.models[this.current];
    // model.position already carries basePos + bob/recoil offsets
    out.set(p[0] + model.position.x, p[1] + model.position.y, p[2] + model.position.z);
    out.applyQuaternion(model.quaternion);
    out.applyQuaternion(cam.quaternion);
    out.add(cam.position);
    if (!this._muzzleDir) this._muzzleDir = new THREE.Vector3();
    this._muzzleDir.set(0, 0, -1).applyQuaternion(cam.quaternion);
    return { pos: out, dir: this._muzzleDir };
  }

  tryFire(game, now, isAlt) {
    const w = this.def;
    if (!game.ammoAvailable(w, isAlt)) return false;
    if (now - this.lastShot < w.rate) return false;
    if (this.state.actionT > 0 || this.state.reloadT > 0) return false;
    this.lastShot = now;
    game.consumeAmmo(w, isAlt);

    if (w.type === 'melee') {
      this.audio.play('crowbar');
      this.state.actionT = w.rate;
      this.meleeStrike(game, isAlt ? 38 : w.damage);
      return true;
    }
    if (w.type === 'projectile') {
      this.audio.play('hev', 0.4);
      this.state.actionT = w.rate;
      game.throwGrenade(this);
      return true;
    }
    if (w.type === 'rocket') {
      this.audio.play('rpg');
      this.state.kick = 1.0;
      this.state.actionT = w.rate;
      this.muzzleFlash(0.42);
      game.fireRocket(this);
      return true;
    }
    // hitscan
    const pellets = w.pellets || 1;
    const spread = w.spread + this.spreadBonus;
    for (let i = 0; i < pellets; i++) {
      game.hitscan(w, spread, isAlt ? 0.4 : 1);
    }
    this.audio.play(w.id === 'shotgun' ? 'shotgun' : w.id === 'mp5' ? 'mp5' : 'pistol');
    this.state.kick = Math.min(1, this.state.kick + (w.recoil || 1) * 0.4);
    this.state.actionT = w.rate * 0.8;
    this.muzzleFlash(pellets > 1 ? 0.34 : 0.16);
    if (game.inWater) game.splashAt(this.worldMuzzle(new THREE.Vector3()).pos);
    return true;
  }

  meleeStrike(game, dmg) {
    const from = this.camera.position.clone();
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    game.meleeSwing(from, dir, 2.4, dmg);
  }

  muzzleFlash(dur) {
    const m = this.muzzleLocal[this.current];
    this.flash.position.set(m[0], m[1], m[2]);
    this.flash.visible = true;
    this.flash.material.rotation = Math.random() * Math.PI;
    const s = 0.22 + Math.random() * 0.22;
    this.flash.scale.set(s, s, 1);
    this.flashLight.position.set(m[0], m[1], m[2] - 0.1);
    this.flashLight.intensity = 5;
    this.flashTime = dur;
  }

  reload(game) {
    const w = this.def;
    if (!w.reload || w.clip === Infinity) return;
    if (game.ammo[w.id] === undefined) return;
    if (game.clips[w.id] >= w.clip || game.reserve[w.id] <= 0) return;
    this.state.reloadT = w.reload;
    this.audio.play('reload');
    game.pendingReload = { weapon: w.id, at: w.reload * 0.75 };
  }

  update(dt, game, moveAmount) {
    const s = this.state;
    if (s.actionT > 0) s.actionT = Math.max(0, s.actionT - dt);
    if (s.reloadT > 0) s.reloadT = Math.max(0, s.reloadT - dt);
    if (this.flashTime > 0) {
      this.flashTime -= dt;
      if (this.flashTime <= 0) { this.flash.visible = false; this.flashLight.intensity = 0; }
      else { this.flashLight.intensity = 5 * (this.flashTime / 0.2); }
    }
    s.kick = Math.max(0, s.kick - dt * 6);
    s.bob += dt * (2.2 + moveAmount * 7) * (game.running ? 1.5 : 1);
    const bobAmt = moveAmount * 0.011;
    const model = this.models[this.current];

    // idle sway follows mouse delta
    s.sway.x += (game.lookDelta.x - s.sway.x) * Math.min(1, dt * 7);
    s.sway.y += (game.lookDelta.y - s.sway.y) * Math.min(1, dt * 7);
    game.lookDelta.multiplyScalar(Math.max(0, 1 - dt * 6));

    let px = this.basePos.x, py = this.basePos.y, pz = this.basePos.z;
    let rx = 0, ry = 0, rz = 0;

    if (s.lowering > 0) {
      s.lowering = Math.max(0, s.lowering - dt * 3.2);
      py -= s.lowering * 0.28;
      rx += s.lowering * 0.6;
      if (s.lowering === 0 && s.actionT === 0) s.actionT = 0;
    }
    if (s.actionT > 0) {
      const w = this.def;
      const k = 1 - s.actionT / Math.max(0.001, w.rate);
      if (w.type === 'melee') {
        // overhand swing arc
        const a = Math.sin(k * Math.PI);
        rz += -a * 1.5;
        rx += -a * 0.9;
        pz += -a * 0.14;
        py += a * 0.05;
      } else if (w.type === 'projectile') {
        const a = Math.sin(k * Math.PI);
        rx += -a * 1.1;
        pz += a * 0.05;
      } else {
        // recoil punch
        const punch = Math.max(0, 1 - k * 5);
        pz += punch * 0.07;
        rx += punch * 0.24;
        ry += punch * 0.05 * (Math.random() - 0.5);
      }
    }
    if (s.reloadT > 0) {
      const w = this.def;
      const k = 1 - s.reloadT / w.reload;
      const tilt = Math.sin(k * Math.PI);
      py -= tilt * 0.14;
      rx += tilt * 0.7;
      rz += tilt * 0.35;
      pz += tilt * 0.05;
    }
    // breathing + walk bob
    const t = game.time;
    py += Math.sin(s.bob * 2) * bobAmt + Math.sin(t * 1.6) * 0.0022;
    px += Math.sin(s.bob) * bobAmt * 1.35 - THREE.MathUtils.clamp(s.sway.x * 0.06, -0.045, 0.045);
    rx += THREE.MathUtils.clamp(-s.sway.y * 0.05, -0.05, 0.05);
    rz += Math.sin(s.bob) * bobAmt * 3.2 + s.kick * 0.05;

    model.position.set(px, py, pz);
    model.rotation.set(rx, ry, rz);
    this.viewCam.position.copy(this.camera.position);
    this.viewCam.quaternion.copy(this.camera.quaternion);
    this.viewCam.fov = this.camera.fov;
    this.viewCam.updateProjectionMatrix();
  }
}
