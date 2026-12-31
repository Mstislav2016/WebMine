import * as THREE from 'three';
import { makeTextures } from './textures.js';
import { createMaterials, specUniform, SPEC_TINY, SPEC_NORMAL } from './materials.js';
import { AudioEngine } from './audio.js';
import { World, LIGHT_GAIN } from './world.js';
import { WEAPONS, WeaponSystem } from './weapons.js';
import { ENEMY_DEFS, BUILDERS, NPC_BUILDERS, buildPickup, PICKUP_DEFS } from './entities.js';

const $ = (id) => document.getElementById(id);

const EYE_STAND = 1.62;
const EYE_CROUCH = 1.02;
const PLAYER_R = 0.38;
const GRAVITY = 22;
const JUMP_V = 6.6;

const LOCATIONS = [
  [new THREE.Box3(new THREE.Vector3(-10, -1, -62), new THREE.Vector3(10, 8, -12)), 'ТРАНСПОРТНЫЙ ТОННЕЛЬ · SECTOR C'],
  [new THREE.Box3(new THREE.Vector3(-10, -1, -12), new THREE.Vector3(10, 8, 8.5)), 'СТАНЦИЯ MONORAIL · SECTOR C'],
  [new THREE.Box3(new THREE.Vector3(-4, -1, 8), new THREE.Vector3(4, 8, 26.5)), 'КОРИДОР ANOMALOUS MATERIALS'],
  [new THREE.Box3(new THREE.Vector3(-14, -1, 26), new THREE.Vector3(14, 10, 56.5)), 'ИСПЫТАТЕЛЬНАЯ КАМЕРА B · АНТИМАССОВЫЙ СПЕКТРОМЕТР'],
  [new THREE.Box3(new THREE.Vector3(-4, -1, 56), new THREE.Vector3(10, 8, 86.5)), 'ЭВАКУАЦИОННЫЙ КОРИДОР · SECTOR C'],
  [new THREE.Box3(new THREE.Vector3(-9, -3, 86), new THREE.Vector3(9, 9, 112.5)), 'ПОДВЕСНОЙ ПЕРЕХОД · LAMBDA ACCESS'],
  [new THREE.Box3(new THREE.Vector3(-15, -1, 112), new THREE.Vector3(15, 16, 145)), 'ЛЯМБДА-ЯДРО · РЕАКТОР'],
];

class Player {
  constructor(game) {
    this.game = game;
    this.pos = new THREE.Vector3(0, EYE_STAND, -46);
    this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0;
    this.onGround = true;
    this.crouch = false;
    this.eye = EYE_STAND;
    this.health = 100;
    this.armor = 0;
    this.running = false;
    this.stepPhase = 0;
    this.waterLevel = -100;
    this.flashlight = false;
    this.battery = 100;
    this.hasSample = false;
    this.ammo = { pistol: 0, shotgun: 0, mp5: 0, grenade: 0, rpg: 0 };
    this.clips = { pistol: 0, shotgun: 0, mp5: 0, rpg: 0 };
    this.reserve = { pistol: 0, shotgun: 0, mp5: 0, grenade: 0, rpg: 0 };
    this.owned = { crowbar: true, pistol: false, shotgun: false, mp5: false, grenade: false, rpg: false };
    this.alive = true;
    this.damageDirs = [];
  }
}

class Enemy {
  constructor(game, type, x, y, z, opts = {}) {
    const def = ENEMY_DEFS[type];
    this.game = game; this.type = type; this.def = def;
    this.hp = def.hp;
    this.group = BUILDERS[type](game.M);
    this.group.position.set(x, y, z);
    game.world.root.add(this.group);
    this.pos = this.group.position;
    this.vel = new THREE.Vector3();
    this.home = new THREE.Vector3(x, y, z);
    this.state = 'idle';
    this.attackCd = 0;
    this.vocalCd = 2 + Math.random() * 4;
    this.anim = Math.random() * 10;
    this.alerted = false;
    this.drop = opts.drop;
    this.radius = def.radius;
    this.height = def.height;
    this.onGround = !opts.drop;
    this.flashT = 0;
    this.lastKnown = new THREE.Vector3();
    if (opts.drop) this.vel.y = -1;
  }

  damage(amount, dir, game) {
    this.hp -= amount;
    this.flashT = 0.09;
    this.alerted = true;
    this.stagger = 0.18;
    if (this.hp <= 0) this.die(dir, game);
    else if (this.def.sound && Math.random() < 0.5) game.audio.play(this.def.sound, 0.7);
  }

  die(dir, game) {
    this.dead = true;
    game.audio.play(this.type === 'headcrab' ? 'splat' : 'zombie', 0.9);
    game.spawnBlood(this.pos.clone().add(new THREE.Vector3(0, this.height * 0.5, 0)), dir || new THREE.Vector3(0, 0, 1), this.type === 'headcrab' ? 10 : 18);
    game.spawnGibCloud(this.group, this.pos, dir);
    game.world.root.remove(this.group);
    if (this.type === 'headcrab' && Math.random() < 0.5) game.dropAmmo('ammo', this.pos);
    if (this.type === 'alienslave') game.dropAmmo('ammo', this.pos);
    game.killCount++;
  }

  update(dt, t, game) {
    if (this.dead) return;
    const p = game.player;
    if (this.flashT > 0) {
      this.flashT -= dt;
      this.group.traverse(o => { if (o.isMesh && o.material && o.material.emissive) o.material.emissive.setHex(this.flashT > 0 ? 0x551515 : 0x000000); });
    }
    this.anim += dt * (this.state === 'chase' ? 9 : 4);
    this.vocalCd -= dt;
    this.attackCd -= dt;

    const toPlayer = new THREE.Vector3(p.pos.x - this.pos.x, 0, p.pos.z - this.pos.z);
    const dist = toPlayer.length();
    const eyeY = p.pos.y;
    this.visCd = (this.visCd || 0) - dt;
    if (this.visCd <= 0) {
      this.visCd = 0.13 + Math.random() * 0.1;
      this.visible = dist < this.def.sight && eyeY - this.pos.y < 4.5 && game.canSee(this.pos, p.pos);
    }
    const canSee = this.visible;

    if (canSee) { this.alerted = true; this.lastKnown.copy(p.pos); }
    else if (game.noisePositions.length) {
      for (const n of game.noisePositions) {
        if (n.distanceTo(this.pos) < 16) { this.alerted = true; this.lastKnown.copy(n); break; }
      }
    }
    if (this.vocalCd <= 0 && canSee) {
      game.audio.play(this.def.sound, 0.8);
      this.vocalCd = 2.5 + Math.random() * 4;
    }

    let target;
    if (this.drop && this.pos.y > 0.3) this.state = 'fall';
    else if (this.alerted && dist > (this.def.meleeReach || 2.2) * 1.4) this.state = 'chase';
    else if (this.alerted && this.attackCd <= 0) this.state = 'attack';
    else this.state = canSee ? 'chase' : 'search';

    // movement
    let moveDir = new THREE.Vector3();
    if (this.state === 'chase' || this.state === 'search') {
      const goal = this.state === 'search' ? this.lastKnown : p.pos;
      moveDir.set(goal.x - this.pos.x, 0, goal.z - this.pos.z);
      if (moveDir.length() > 0.1) moveDir.normalize();
      if (this.state === 'search' && moveDir.lengthSq() > 0 && goal.distanceTo(this.pos) < 1.2) this.alerted = false;
    } else if (this.state === 'attack' && this.def.ranged) {
      moveDir.copy(toPlayer).multiplyScalar(-0.2);
    }
    if (this.state === 'idle') moveDir.set(0, 0, 0);

    const speed = this.def.speed * (this.state === 'search' ? 0.55 : 1);
    if (this.stagger > 0) { this.stagger -= dt; moveDir.multiplyScalar(0.2); }

    this.vel.x += (moveDir.x * speed - this.vel.x) * Math.min(1, dt * 6);
    this.vel.z += (moveDir.z * speed - this.vel.z) * Math.min(1, dt * 6);
    if (this.state === 'fall' || this.pos.y > 0.2) this.vel.y -= GRAVITY * dt;

    // hop for headcrabs
    if (this.type === 'headcrab' && this.onGround) {
      this.hopCd = (this.hopCd || 0) - dt;
      if ((this.state === 'chase' || this.state === 'attack') && this.hopCd <= 0 && dist < 9) {
        this.vel.y = 5.4;
        this.vel.x += moveDir.x * 3;
        this.vel.z += moveDir.z * 3;
        this.hopCd = 0.9 + Math.random() * 0.9;
        this.onGround = false;
      }
    }

    const next = this.pos.clone();
    next.x += this.vel.x * dt;
    next.z += this.vel.z * dt;
    next.y += this.vel.y * dt;

    // simple collision against world boxes (feet plane)
    const feet = Math.max(next.y, 0);
    let hit = false;
    for (const c of game.world.colliders) {
      if (!c.enabled) continue;
      if (c.tag === 'floor' || c.tag === 'ceil') continue;
      if (feet + this.height < c.minY || feet + 0.15 > c.maxY) continue;
      if (next.x > c.minX - this.radius && next.x < c.maxX + this.radius &&
          next.z > c.minZ - this.radius && next.z < c.maxZ + this.radius) { hit = true; break; }
    }
    if (!hit) { this.pos.x = next.x; this.pos.z = next.z; }
    else {
      // slide: try axes separately
      const ax = this.pos.clone(); ax.x += this.vel.x * dt;
      let hx = false;
      for (const c of game.world.colliders) {
        if (!c.enabled || c.tag === 'floor' || c.tag === 'ceil') continue;
        if (feet + this.height < c.minY || feet + 0.15 > c.maxY) continue;
        if (ax.x > c.minX - this.radius && ax.x < c.maxX + this.radius && ax.z > c.minZ - this.radius && ax.z < c.maxZ + this.radius) { hx = true; break; }
      }
      if (!hx) this.pos.x = ax.x; else this.vel.x = 0;
      const az = this.pos.clone(); az.z += this.vel.z * dt;
      let hz = false;
      for (const c of game.world.colliders) {
        if (!c.enabled || c.tag === 'floor' || c.tag === 'ceil') continue;
        if (feet + this.height < c.minY || feet + 0.15 > c.maxY) continue;
        if (az.x > c.minX - this.radius && az.x < c.maxX + this.radius && az.z > c.minZ - this.radius && az.z < c.maxZ + this.radius) { hz = true; break; }
      }
      if (!hz) this.pos.z = az.z; else this.vel.z = 0;
    }
    // step-up onto catwalks/stairs: snap to walkable surfaces
    const groundY = game.groundHeightAt(this.pos.x, this.pos.z, this.pos.y);
    this.pos.y += this.vel.y * dt;
    if (this.pos.y <= groundY) {
      if (this.vel.y < -7) {
        this.game.audio.play('hit', 0.5);
        this.hp -= 15;
        if (this.hp <= 0) { this.die(null, this.game); return; }
      }
      this.pos.y = groundY;
      this.vel.y = 0;
      this.onGround = true;
      this.drop = false;
    } else this.onGround = false;

    // clamp inside level bounds
    this.pos.x = THREE.MathUtils.clamp(this.pos.x, -13.4, 13.4);
    this.pos.z = THREE.MathUtils.clamp(this.pos.z, -11.4, 143.4);

    // face the player / movement
    const faceTarget = this.alerted ? new THREE.Vector3(p.pos.x, 0, p.pos.z) : new THREE.Vector3(this.pos.x + this.vel.x, 0, this.pos.z + this.vel.z);
    const want = Math.atan2(faceTarget.x - this.pos.x, faceTarget.z - this.pos.z);
    let d = want - this.group.rotation.y;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    this.group.rotation.y += d * Math.min(1, dt * 6);

    // animation of limbs
    const moving = Math.hypot(this.vel.x, this.vel.z) > 0.4;
    const ud = this.group.userData;
    if (ud.legs) {
      ud.legs.forEach((l, i) => {
        const base = l.userData.baseRotX ?? (l.userData.baseRotX = l.rotation.x);
        const amp = this.type === 'headcrab' ? 0.55 : this.type === 'houndeye' ? 0.35 : 0.7;
        l.rotation.x = base + (moving || !this.onGround ? Math.sin(this.anim * 1.6 + i * 1.7) * amp : Math.sin(t * 1.4 + i) * 0.04);
      });
    }
    if (ud.arms) {
      ud.arms.forEach((a, i) => {
        const base = a.userData.baseRotX ?? (a.userData.baseRotX = a.rotation.x);
        const swing = this.state === 'attack' ? Math.sin(Math.min(1, (1 - this.attackCd / this.def.attackRate)) * Math.PI) * -0.9 : Math.sin(this.anim * 1.1 + i) * 0.18;
        a.rotation.x = base + swing;
      });
    }
    if (ud.body && this.type === 'headcrab') {
      ud.body.position.y = 0.24 + Math.sin(this.anim * 1.7) * 0.03;
    }

    // attack
    const reach = this.def.meleeReach || 1.8;
    if (this.state === 'attack' && this.attackCd <= 0 && dist < reach && Math.abs(eyeY - (this.pos.y + this.height * 0.5)) < 2.4) {
      this.attackCd = this.def.attackRate;
      if (this.def.blast) {
        game.audio.play('houndeye', 1);
        game.explode(this.pos.clone().add(new THREE.Vector3(0, 0.4, 0)), this.def.blast, this.def.damage, false);
        this.hp -= 20; // houndeyes die from their own blast
        if (this.hp <= 0) this.die(null, game);
      } else if (this.def.ranged && canSee) {
        game.audio.play('splat', 0.8);
        game.enemyShoot(this, p.pos.clone());
      } else {
        game.audio.play(this.type === 'headcrab' ? 'splat' : 'zombie', 0.9);
        game.damagePlayer(this.def.damage, new THREE.Vector3(-this.pos.x + p.pos.x, 0, -this.pos.z + p.pos.z).normalize(), this.type);
        if (this.type === 'headcrab') {
          this.vel.y = 4.2;
          this.pos.add(new THREE.Vector3(0, 0.1, 0));
        }
      }
    }
  }
}

class Projectile {
  constructor(game, kind, pos, dir, opts = {}) {
    this.game = game; this.kind = kind;
    this.pos = pos.clone();
    this.dir = dir.clone().normalize();
    this.vel = this.dir.clone().multiplyScalar(kind === 'rocket' ? 30 : 15);
    this.time = 0;
    this.fuse = opts.fuse || (kind === 'grenade' ? 2.6 : 6);
    this.damage = kind === 'rocket' ? 110 : kind === 'grenade' ? 90 : 30;
    const m = kind === 'rocket'
      ? new THREE.Group()
      : new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), game.M.plain(kind === 'grenade' ? 0x4d5a3a : 0x8ad6c8, { emissive: kind === 'plasma' ? 0x2fa894 : 0x000000, emissiveIntensity: 0.9 }));
    if (kind === 'rocket') {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.36, 10), game.M.plain(0x7d3b22));
      body.rotation.x = Math.PI / 2; m.add(body);
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.14, 10), game.M.plain(0x9a5b2c));
      nose.rotation.x = -Math.PI / 2; nose.position.z = -0.25; m.add(nose);
      for (const [fx, fy] of [[0.06, 0], [-0.06, 0], [0, 0.06], [0, -0.06]]) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.09, 0.1), game.M.plain(0x3f4a44));
        fin.position.set(fx, fy, 0.18); m.add(fin);
      }
    }
    m.position.copy(this.pos);
    this.mesh = m;
    game.world.root.add(m);
    this.smokeT = 0;
  }

  explode() {
    this.game.explode(this.pos, this.kind === 'rocket' ? 4.2 : 4.6, this.damage, true);
    this.dead = true;
  }

  update(dt) {
    const g = this.game;
    this.time += dt;
    if (this.kind === 'grenade') this.vel.y -= GRAVITY * 0.75 * dt;
    if (this.kind === 'rocket') this.vel.y -= GRAVITY * 0.05 * dt;
    const step = this.vel.clone().multiplyScalar(dt);
    const next = this.pos.clone().add(step);

    // world collision
    for (const c of g.world.colliders) {
      if (!c.enabled) continue;
      if (next.x > c.minX && next.x < c.maxX && next.y > c.minY && next.y < c.maxY && next.z > c.minZ && next.z < c.maxZ) {
        this.explode(); return;
      }
    }
    this.pos.copy(next);
    this.mesh.position.copy(this.pos);
    if (this.kind === 'rocket') {
      this.mesh.lookAt(this.pos.clone().add(this.vel));
      this.smokeT += dt;
      if (this.smokeT > 0.03) {
        this.smokeT = 0;
        g.spawnPuff(this.pos.clone().addScaledVector(this.vel.clone().normalize(), -0.25), 0x9a9a92, 0.3, 0.9);
      }
      g.audio.play('rpg', 0.25);
    } else if (this.kind === 'grenade') {
      // bounce off floor
      const gy = g.groundHeightAt(this.pos.x, this.pos.z, this.pos.y + 0.4);
      if (this.pos.y < gy + 0.08) {
        this.pos.y = gy + 0.08;
        this.vel.y = Math.abs(this.vel.y) * 0.35;
        this.vel.x *= 0.6; this.vel.z *= 0.6;
        if (Math.abs(this.vel.y) < 0.4) this.vel.y = 0;
        g.audio.play('button', 0.15);
      }
      this.mesh.rotation.x += dt * 7; this.mesh.rotation.z += dt * 5;
    }
    if (this.time > this.fuse) this.explode();
    if (this.pos.y < -6 || this.pos.length() > 300) this.dead = true;
  }
}

class Particle {
  constructor(game, pos, vel, opts = {}) {
    const size = opts.size || 0.05;
    const geo = opts.kind === 'spark' ? new THREE.BoxGeometry(size * 0.35, size * 0.35, size * 2) : new THREE.BoxGeometry(size, size, size);
    const color = opts.color ?? 0xffcc66;
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: opts.opacity ?? 1, depthWrite: opts.kind === 'smoke' ? false : true,
    }));
    m.position.copy(pos);
    game.world.root.add(m);
    this.mesh = m;
    this.baseOpacity = opts.opacity ?? 1;
    m.material.opacity = this.baseOpacity;
    this.vel = vel;
    this.life = opts.life || 0.7;
    this.age = 0;
    this.gravity = opts.gravity ?? (opts.kind === 'smoke' ? -0.5 : 14);
    this.drag = opts.kind === 'smoke' ? 1.2 : 0.2;
    this.grow = opts.kind === 'smoke' ? 2.2 : 0;
    this.spin = (Math.random() - 0.5) * 12;
  }
  update(dt) {
    this.age += dt;
    const k = this.age / this.life;
    if (k >= 1) { this.dead = true; return; }
    this.vel.y -= this.gravity * dt;
    this.vel.multiplyScalar(Math.max(0, 1 - this.drag * dt));
    this.mesh.position.addScaledVector(this.vel, dt);
    this.mesh.material.opacity = this.baseOpacity * (1 - k * k);
    if (this.grow) this.mesh.scale.setScalar(1 + k * this.grow);
    if (this.spin) { this.mesh.rotation.x += this.spin * dt; this.mesh.rotation.z += this.spin * dt * 0.7; }
    // floor collision for gibs
    if (this.vel.y < 0 && this.mesh.position.y < 0.03 && Math.abs(this.mesh.position.z) < 145) {
      this.mesh.position.y = 0.03;
      this.vel.y *= -0.25;
      this.vel.x *= 0.5; this.vel.z *= 0.5;
      this.gravity = 0; this.spin *= 0.4;
    }
  }
}

class Decal {
  constructor(game, pos, normal, size, texture, life = 26) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), texture.clone());
    m.material.transparent = true;
    m.material.depthWrite = false;
    m.material.polygonOffset = true;
    m.material.polygonOffsetFactor = -4;
    m.position.copy(pos).addScaledVector(normal, 0.012);
    m.lookAt(pos.clone().add(normal));
    m.rotateZ(Math.random() * Math.PI * 2);
    game.world.root.add(m);
    this.mesh = m; this.life = life; this.age = 0;
  }
  update(dt) {
    this.age += dt;
    if (this.age > this.life) { this.dead = true; return; }
    if (this.age > this.life - 3) this.mesh.material.opacity = Math.max(0, (this.life - this.age) / 3);
  }
}

class NPC {
  constructor(game, def) {
    this.game = game;
    this.def = def;
    this.group = NPC_BUILDERS[def.type](game.M, def.variant || 0);
    this.group.position.set(def.x, def.y, def.z);
    game.world.root.add(this.group);
    this.baseRot = def.type === 'gman' ? Math.PI : (Math.random() - 0.5) * 1.2;
    this.group.rotation.y = this.baseRot;
    this.talkCd = 3 + Math.random() * 6;
    this.arm = null;
    this.group.traverse(o => { if (o.isMesh && o.position.y > 1.1 && Math.abs(o.position.x) > 0.28) this.arm = o; });
    this.gone = false;
  }
  update(dt, t, game) {
    if (this.def.type === 'gman') {
      this.group.position.y = this.def.y + Math.sin(t * 0.8) * 0.02;
      return;
    }
    const p = game.player.pos;
    const d = Math.hypot(p.x - this.group.position.x, p.z - this.group.position.z);
    // look at player when close
    if (d < 7) {
      const want = Math.atan2(p.x - this.group.position.x, p.z - this.group.position.z);
      this.group.rotation.y += (want - this.group.rotation.y) * Math.min(1, dt * 2.5);
    }
    // idle fidget
    const f = Math.sin(t * 1.3 + this.def.x) * 0.06;
    if (this.arm) this.arm.rotation.x = f;
    this.group.position.y = this.def.y + Math.abs(Math.sin(t * 2.2 + this.def.x)) * 0.006;

    this.talkCd -= dt;
    if (this.talkCd <= 0 && d < 9 && !game.cascade) {
      this.talkCd = 9 + Math.random() * 12;
      const lines = this.def.type === 'scientist'
        ? ['Spectrometer readings are off the chart.', 'The sample has to go into the chamber, not the cart.', 'We ran this analysis a hundred times without incident.']
        : ['Sector is not secure. Stay behind me.', 'Charger on the wall there will top up your suit.', 'If the bulkhead jams, there is always a button nearby.'];
      game.say(this.def.type === 'scientist' ? 'НАУЧНЫЙ СОТРУДНИК' : 'ОХРАННИК', lines[Math.floor(Math.random() * lines.length)]);
    }
    // flee after cascade
    if (game.cascade && d < 14 && !this.fled) {
      this.fled = true;
      game.say(this.def.type === 'scientist' ? 'НАУЧНЫЙ СОТРУДНИК' : 'ОХРАННИК', this.def.type === 'scientist' ? 'О нет... это невозможно!' : 'Все погибли! Бежим!');
      setTimeout(() => { if (!this.gone) { game.world.root.remove(this.group); this.gone = true; } }, 1500);
    }
  }
}

function stubRenderer() {
  const noop = () => {};
  return {
    domElement: null, autoClear: true, toneMapping: null, toneMappingExposure: 1, outputColorSpace: '',
    setPixelRatio: noop, setSize: noop, render: noop, clear: noop, clearDepth: noop, capabilities: { isStub: true },
  };
}

export class Game {
  constructor(opts = {}) {
    this.headless = !!opts.headless;
    this.canvas = this.headless ? { requestPointerLock: () => {}, addEventListener: () => {} } : $('game');
    if (this.headless) {
      this.renderer = stubRenderer();
    } else {
      this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
      this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      this.renderer.setSize(innerWidth, innerHeight);
      this.renderer.autoClear = false;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.06;
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    }

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0a0d0c);
    this.scene.fog = new THREE.Fog(0x0d1211, 18, 68);
    this.camera = new THREE.PerspectiveCamera(76, innerWidth / innerHeight, 0.05, 260);

    this.audio = new AudioEngine();
    this.T = makeTextures();
    this.M = createMaterials(this.T);
    this.world = new World(this.scene, this.T, this.M, this.audio);
    this.world.game = this;

    this.player = new Player(this);
    this.weapons = new WeaponSystem(this.camera, this.M, this.audio, this.world);

    // flashlight
    this.flashlightObj = new THREE.SpotLight(0xfff0cc, 0, 26, 0.42, 0.55, 1.4);
    this.flashlightObj.position.set(0, 0, 0);
    this.flashlightTarget = new THREE.Object3D();
    this.scene.add(this.flashlightObj, this.flashlightTarget);
    this.flashlightObj.target = this.flashlightTarget;

    // Fixed pool of real lights: the count never changes, so Three.js never
    // recompiles shaders mid-game. The world's 30+ fixtures are probes that
    // these pooled lights are attached to each frame.
    this.lightPool = [];
    for (let i = 0; i < 6; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 12, 1.7);
      l.visible = true;
      this.scene.add(l);
      this.lightPool.push(l);
    }
    this.fxLight = new THREE.PointLight(0xffa040, 0, 20, 2);
    this.scene.add(this.fxLight);
    this.fxLife = 0;

    this.enemies = [];
    this.projectiles = [];
    this.particles = [];
    this.decals = [];
    this.pickups = [];
    this.npcs = [];
    this.noisePositions = [];
    this.cascade = false;
    this.killCount = 0;
    this.time = 0;
    this.started = false;
    this.paused = false;
    this.dead = false;
    this.won = false;
    this.specularNormal = false;
    this.hitMarkers = [];
    this.lookDelta = new THREE.Vector2();
    this.pendingReload = null;
    this.waterLevel = -100;
    this.alarmed = false;
    this.alarmTimer = 0;
    this.tmpV = new THREE.Vector3();
    this.tmpV2 = new THREE.Vector3();
    this.raycaster = new THREE.Raycaster();
    this.keys = {};
    this.mouseDown = false;
    this.rmbDown = false;
    this.fps = { frames: 0, last: performance.now(), value: 0 };

    this.world.build();
    this.spawnLevelEntities();
    this.bindUI();
    this.bindInput();
    addEventListener('resize', () => this.onResize());
    this.animate = this.animate.bind(this);
    requestAnimationFrame(this.animate);
  }

  spawnLevelEntities() {
    for (const s of this.world.npcSpawns) this.npcs.push(new NPC(this, s));
    for (const p of this.world.pickupDefs) this.spawnPickup(p.type, p.x, p.y, p.z);
  }

  spawnPickup(type, x, y, z) {
    const g = buildPickup(type, this.M);
    g.position.set(x, y, z);
    this.world.root.add(g);
    this.pickups.push({ mesh: g, type, pos: g.position, base: y, taken: false });
    return g;
  }

  dropAmmo(type, pos) {
    this.spawnPickup('ammo', pos.x, 0.05, pos.z);
  }

  spawnAdditionalEnemies() {
    this.world.enemySpawns.push(
      { type: 'houndeye', x: -6, y: 0, z: 60 },
      { type: 'headcrab', x: 4, y: 0, z: 78 },
      { type: 'alienslave', x: -2, y: 0, z: 96 },
      { type: 'zombie', x: 5, y: 0, z: 88 },
      { type: 'headcrab', x: -8, y: 0, z: 104 },
      { type: 'houndeye', x: 8, y: 0, z: 108 },
      { type: 'zombie', x: -10, y: 0, z: 124 },
      { type: 'headcrab', x: 9, y: 0, z: 132 }
    );
  }

  // ---------------- UI ----------------
  bindUI() {
    $('btn-start').addEventListener('click', () => this.start());
    $('btn-resume').addEventListener('click', () => this.setPaused(false));
    $('btn-restart').addEventListener('click', () => location.reload());
    $('btn-respawn').addEventListener('click', () => this.respawn());
    $('btn-again').addEventListener('click', () => location.reload());
  }

  bindInput() {
    addEventListener('keydown', (e) => {
      if (e.code === 'Escape') {
        if (this.started && !this.dead && !this.won && performance.now() - (this._pauseAt || 0) > 350) {
          this.setPaused(!this.paused);
        }
        return;
      }
      if (e.repeat) return;
      this.keys[e.code] = true;
      if (!this.started || this.paused || this.dead) return;
      if (e.code === 'KeyE') this.tryUse();
      if (e.code === 'KeyR') this.tryReload();
      if (e.code === 'KeyG') this.quickThrow();
      if (e.code === 'KeyF') this.toggleFlashlight();
      if (e.code === 'KeyV') this.toggleReflections();
      if (e.code === 'ControlLeft' || e.code === 'KeyC') this.setCrouch(true);
      if (e.code.startsWith('Digit')) {
        const n = +e.code.slice(5);
        const w = WEAPONS.find(w => w.slot === n);
        if (w) this.selectWeapon(w.id);
      }
      if (e.code === 'Space') { e.preventDefault(); }
    });
    addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
      if (e.code === 'ControlLeft' || e.code === 'KeyC') this.setCrouch(false);
    });
    this.canvas.addEventListener('mousedown', (e) => {
      if (!this.started || this.paused || this.dead) return;
      if (document.pointerLockElement !== this.canvas) { this.canvas.requestPointerLock(); return; }
      if (e.button === 0) this.mouseDown = true;
      if (e.button === 2) this.rmbDown = true;
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
      if (e.button === 2) this.rmbDown = false;
    });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== this.canvas) return;
      const sens = 0.0021;
      this.player.yaw -= e.movementX * sens;
      this.player.pitch -= e.movementY * sens;
      this.player.pitch = THREE.MathUtils.clamp(this.player.pitch, -1.5, 1.5);
      this.lookDelta.x = THREE.MathUtils.clamp(this.lookDelta.x + e.movementX * 0.02, -2.2, 2.2);
      this.lookDelta.y = THREE.MathUtils.clamp(this.lookDelta.y + e.movementY * 0.02, -2.2, 2.2);
    });
    addEventListener('wheel', (e) => {
      if (!this.started || this.paused || this.dead) return;
      const owned = WEAPONS.filter(w => this.player.owned[w.id]);
      let idx = owned.findIndex(w => w.id === this.weapons.current);
      idx = (idx + (e.deltaY > 0 ? 1 : owned.length - 1)) % owned.length;
      this.selectWeapon(owned[idx].id);
    }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement !== this.canvas && this.started && !this.dead && !this.won) this.setPaused(true);
    });
  }

  start() {
    $('menu').classList.add('hidden');
    $('loading').classList.remove('hidden');
    this.audio.init();
    const fill = $('loading-bar-fill');
    const statusEl = $('loading-status');
    const steps = [
      [18, 'ЗАГРУЗКА TEXTURES.WAD · процедурные материалы'],
      [42, 'ПОСТРОЕНИЕ LEVEL GRAPH · SECTOR C'],
      [64, 'ИНИЦИАЛИЗАЦИЯ HEV MARK IV'],
      [84, 'SYNCHRONISATION: ANTI-MASS SPECTROMETER'],
      [100, 'ГОТОВО'],
    ];
    let i = 0;
    const tick = () => {
      if (i < steps.length) {
        const [p, txt] = steps[i++];
        if (fill) fill.style.width = p + '%';
        if (statusEl) statusEl.textContent = txt;
        setTimeout(tick, 240 + Math.random() * 180);
      } else {
        $('loading').classList.add('hidden');
        $('hud').classList.remove('hidden');
        this.started = true;
        this.tramRide = true;
        this.world.tramRunning = true;
        this.introSequence();
        this.canvas.requestPointerLock();
        this.setLocation(LOCATIONS[0]);
      }
    };
    setTimeout(tick, 260);
  }

  introSequence() {
    this.setObjective('Доехать на монорельсе до сектора C');
    this.say('HEV', 'HEV suit online. Vital signs nominal.');
    setTimeout(() => this.say('HEV', 'Welcome to Black Mesa. Sector C test lab is scheduled for a standard resonance analysis.'), 4200);
    setTimeout(() => { if (this.tramRide) this.say('HEV', 'Tram approaching Anomalous Materials station.'); }, 9500);
  }

  onTramArrival() {
    this.tramRide = false;
    this.player.pos.set(0, EYE_STAND, -13.2);
    this.player.vel.set(0, 0, 0);
    this.player.yaw = 0;
    this.player.pitch = 0;
    this.say('HEV', 'Tram arrived. Disembark and report to the Anomalous Materials lab.');
    this.setObjective('Выйти из вагона и проследовать в лабораторию');
    this.audio.play('door');
    this.world.tram.doorOpen = 0.2;
  }

  setPaused(v) {
    this.paused = v;
    this._pauseAt = performance.now();
    $('pause').classList.toggle('hidden', !v);
    if (v && document.pointerLockElement) document.exitPointerLock();
    if (!v) this.canvas.requestPointerLock();
  }

  say(speaker, text) {
    const el = $('subtitle');
    el.innerHTML = `<span class="spk">${speaker}:</span> ${text}`;
    el.classList.add('show');
    clearTimeout(this._sayTimer);
    this._sayTimer = setTimeout(() => el.classList.remove('show'), Math.max(3600, text.length * 65));
    this.audio.speak(text, speaker === 'G-MAN' || speaker === 'Л-МЕН' ? 'G-MAN' : speaker === 'HEV' ? 'HEV' : 'scientist');
  }

  notify(text) {
    const el = $('notification');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(this._notifyTimer);
    this._notifyTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  setObjective(text) {
    $('objective-text').textContent = text;
    $('objective-box').classList.add('show');
    this.currentObjective = text;
  }

  setLocation(entry) {
    const el = $('location-tag');
    const name = Array.isArray(entry) ? entry[1] : entry;
    if (el.textContent === name) return;
    el.textContent = name;
    el.classList.add('show');
    clearTimeout(this._locTimer);
    this._locTimer = setTimeout(() => el.classList.remove('show'), 3600);
  }

  toggleReflections() {
    this.specularNormal = !this.specularNormal;
    specUniform.value = this.specularNormal ? SPEC_NORMAL : SPEC_TINY;
    this.notify(this.specularNormal ? 'ОТРАЖЕНИЯ: НОРМАЛЬНЫЕ' : 'ОТРАЖЕНИЯ: МИНИМАЛЬНЫЕ (от всех источников)');
    this.audio.play('beep', 0.6);
  }

  toggleFlashlight() {
    this.flashlight = !this.flashlight;
    this.audio.play('flashlight');
    if (this.flashlight && this.player.battery <= 0) { this.flashlight = false; this.notify('БАТАРЕЯ РАЗРЯЖЕНА'); }
  }

  setCrouch(v) {
    if (this.player.crouch === v) return;
    this.player.crouch = v;
  }

  selectWeapon(id) {
    if (!this.player.owned[id]) { this.notify('ОРУЖИЕ НЕДОСТУПНО'); return; }
    this.weapons.setWeapon(id);
    this.updateHudWeapon();
  }

  quickThrow() {
    if (this.player.reserve.grenade > 0 && this.player.owned.grenade) {
      const prev = this.weapons.current;
      this.weapons.setWeapon('grenade');
      this.throwGrenade(this.weapons);
      setTimeout(() => { if (prev !== 'grenade') this.weapons.setWeapon(prev); }, 900);
    }
  }

  // ---------------- Physics / collision ----------------
  groundHeightAt(x, z, fromY) {
    let best = -100;
    for (const c of this.world.colliders) {
      if (!c.enabled) continue;
      if (c.tag === 'wall' || c.tag === 'door') continue;
      if (x < c.minX - PLAYER_R || x > c.maxX + PLAYER_R || z < c.minZ - PLAYER_R || z > c.maxZ + PLAYER_R) continue;
      const top = c.maxY;
      if (top <= fromY + 0.55 && top > best) best = top;
    }
    return best === -100 ? 0 : best;
  }

  blockedAt(x, z, feetY, height) {
    for (const c of this.world.colliders) {
      if (!c.enabled) continue;
      if (c.tag === 'floor' || c.tag === 'ceil') continue;
      if (feetY + height < c.minY || feetY + 0.05 > c.maxY) continue;
      if (x > c.minX - PLAYER_R && x < c.maxX + PLAYER_R && z > c.minZ - PLAYER_R && z < c.maxZ + PLAYER_R) return c;
    }
    return null;
  }

  movePlayer(dt) {
    const p = this.player;

    // --- scripted tram ride: camera rides the car, player may look around ---
    if (this.tramRide) {
      const tram = this.world.tram;
      p.pos.x = THREE.MathUtils.clamp(p.pos.x, -0.9, 0.9);
      p.pos.z = (tram ? tram.group.position.z : -46) + 0.15;
      p.pos.y = p.eye + 0.01;
      p.vel.set(0, 0, 0);
      p.stepPhase = 0;
      const sway = Math.sin(this.time * 8.5) * 0.0045 + Math.sin(this.time * 3.1) * 0.0025;
      this.camera.position.set(p.pos.x + Math.sin(this.time * 6) * 0.004, p.pos.y + sway, p.pos.z);
      this.camera.rotation.set(0, 0, 0);
      this.camera.rotateY(p.yaw);
      this.camera.rotateX(p.pitch);
      this.camera.rotateZ(Math.sin(this.time * 2.2) * 0.004);
      if (!this._tramRumble || this.time - this._tramRumble > 1.4) { this._tramRumble = this.time; this.audio.play('tram', 0.45); }
      return;
    }

    const forward = (this.keys.KeyW ? 1 : 0) - (this.keys.KeyS ? 1 : 0);
    const strafe = (this.keys.KeyD ? 1 : 0) - (this.keys.KeyA ? 1 : 0);
    const wish = new THREE.Vector3(strafe, 0, -forward);
    wish.applyAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw);
    if (wish.lengthSq() > 0) wish.normalize();

    p.running = !!(this.keys.ShiftLeft || this.keys.ShiftRight) && forward > 0 && p.armor >= 0;
    const crouch = p.crouch;
    let speed = crouch ? 2.1 : (p.running ? 6.6 : 4.35);
    if (this.inWater) speed *= 0.62;
    const accel = this.onGround ? 22 : 5;
    const target = wish.multiplyScalar(speed);
    p.vel.x += (target.x - p.vel.x) * Math.min(1, dt * accel * 0.5);
    p.vel.z += (target.z - p.vel.z) * Math.min(1, dt * accel * 0.5);
    if (wish.lengthSq() < 0.001 && this.onGround) {
      const fr = Math.max(0, 1 - dt * (crouch ? 14 : 11));
      p.vel.x *= fr; p.vel.z *= fr;
    }

    // jump / gravity
    if (this.keys.Space && this.onGround && !crouch) { p.vel.y = JUMP_V; this.onGround = false; }
    p.vel.y -= GRAVITY * dt;

    const eyeTarget = crouch ? EYE_CROUCH : EYE_STAND;
    p.eye += (eyeTarget - p.eye) * Math.min(1, dt * 11);

    const feet = p.pos.y - p.eye;
    const h = crouch ? 1.2 : 1.75;
    let nx = p.pos.x + p.vel.x * dt;
    let nz = p.pos.z + p.vel.z * dt;
    let ny = p.pos.y - (p.eye - (crouch ? EYE_CROUCH : EYE_STAND)); // keep eye anchored
    // step-up allowance
    const stepUp = this.groundHeightAt(nx, nz, feet - 0.1);
    const canStep = stepUp - feet <= 0.45 && stepUp > feet;
    if (!this.blockedAt(nx, p.pos.z, canStep ? stepUp - 0.02 : feet, h)) p.pos.x = nx; else p.vel.x *= -0.05;
    if (!this.blockedAt(p.pos.x, nz, canStep ? stepUp - 0.02 : feet, h)) p.pos.z = nz; else p.vel.z *= -0.05;

    p.pos.y += p.vel.y * dt;
    const gy = this.groundHeightAt(p.pos.x, p.pos.z, feet) + p.eye;
    if (p.pos.y <= gy) {
      const fallSpeed = p.vel.y;
      p.pos.y = gy;
      p.vel.y = 0;
      if (!this.onGround) {
        if (fallSpeed < -9) {
          const dmg = Math.floor((-fallSpeed - 9) * 3.2);
          if (dmg > 0) this.damagePlayer(dmg, new THREE.Vector3(0, 0, 1), 'fall');
          this.audio.play('hit', 0.7);
        }
        this.landTime = this.time;
      }
      this.onGround = true;
    } else this.onGround = false;

    // water: toxic canal
    const inCanal = p.pos.z > 74.5 && p.pos.z < 86.5 && Math.abs(p.pos.x) < 3.3;
    const inHall = p.pos.z > 86 && p.pos.z < 112 && Math.abs(p.pos.x) < 8;
    this.inWater = (inCanal && p.pos.y - p.eye < -0.2) || inHall;
    if (this.inWater) {
      p.vel.y *= 0.86;
      if (this.keys.Space) p.vel.y = Math.min(p.vel.y + 26 * dt, 2.4);
      if (!this._waterTimer || this.time - this._waterTimer > 1.1) { this._waterTimer = this.time; this.audio.play('drip', 0.6); }
    }

    // footsteps
    const moveSpeed = Math.hypot(p.vel.x, p.vel.z);
    if (this.onGround && moveSpeed > 0.8) {
      p.stepPhase += dt * moveSpeed * (crouch ? 1.1 : 1.7);
      if (p.stepPhase > 1) {
        p.stepPhase = 0;
        const surface = this.groundSurfaceAt(p.pos);
        this.audio.play(surface, crouch ? 0.35 : 0.6);
        this.noisePositions.push(this.tmpV.copy(p.pos).clone());
      }
    }

    // view bob
    const bob = this.onGround ? Math.sin(this.time * (p.running ? 15 : 10.5)) * (crouch ? 0.008 : 0.016) * Math.min(1, moveSpeed / 4) : 0;
    const sway = this.onGround ? Math.cos(this.time * (p.running ? 7.5 : 5.2)) * 0.012 * Math.min(1, moveSpeed / 4) : 0;
    const landDip = Math.max(0, 1 - (this.time - (this.landTime || -9)) * 6) * 0.09;
    this.camera.position.set(p.pos.x + sway * 0.4, p.pos.y + bob - landDip, p.pos.z);
    this.camera.rotation.set(0, 0, 0);
    this.camera.rotateY(p.yaw);
    this.camera.rotateX(p.pitch);
    this.camera.rotateZ(-sway * 0.25 + (this.damageShakeX || 0));
    if (this.damageShakeX) this.damageShakeX *= Math.max(0, 1 - dt * 8);

    // flashlight
    if (this.flashlight) {
      if (this.time - (this._battTick || 0) > 1) {
        this._battTick = this.time;
        this.player.battery = Math.max(0, this.player.battery - 1.6);
        if (this.player.battery <= 0) { this.flashlight = false; this.notify('БАТАРЕЯ РАЗРЯЖЕНА'); }
      }
      const dir = new THREE.Vector3();
      this.camera.getWorldDirection(dir);
      this.flashlightObj.position.copy(this.camera.position).addScaledVector(dir, 0.2);
      this.flashlightTarget.position.copy(this.camera.position).addScaledVector(dir, 14);
      this.flashlightObj.intensity = 26 + Math.sin(this.time * 40) * 1.2;
    } else this.flashlightObj.intensity = 0;

    // triggers
    for (const tr of this.world.triggers) {
      if (tr.fired && tr.once) continue;
      const b = tr.box;
      const feetY = p.pos.y - p.eye;
      if (p.pos.x > b.minX && p.pos.x < b.maxX && p.pos.z > b.minZ && p.pos.z < b.maxZ && feetY >= b.minY - 0.12 && feetY < b.maxY) {
        if (tr.once) tr.fired = true;
        tr.fn();
      }
    }
    // proximity doors
    for (const d of this.world.doors) {
      if (!d.auto || d.open) continue;
      const dd = Math.hypot(p.pos.x - d.x, p.pos.z - d.z);
      if (dd < d.width * 1.15 + 1.6) {
        d.open = true;
        this.audio.play('door');
        setTimeout(() => { d.open = false; }, 2600);
      }
    }
    // pickups
    for (const it of this.pickups) {
      if (it.taken) continue;
      const dd = it.pos.distanceTo(p.pos);
      if (dd < 1.5) this.takePickup(it);
    }
    // location tag
    const feetPos = new THREE.Vector3(p.pos.x, p.pos.y - p.eye, p.pos.z);
    for (const loc of LOCATIONS) if (loc[0].containsPoint(feetPos)) { this.setLocation(loc); break; }
  }

  groundSurfaceAt(pos) {
    for (const c of this.world.colliders) {
      if (!c.enabled || (c.tag !== 'floor' && c.tag !== 'catwalk')) continue;
      if (pos.x > c.minX && pos.x < c.maxX && pos.z > c.minZ && pos.z < c.maxZ && Math.abs(pos.y - c.maxY) < 0.6) {
        return c.tag === 'catwalk' ? 'grate' : 'step';
      }
    }
    return 'step';
  }

  takePickup(it) {
    const def = PICKUP_DEFS[it.type];
    if (!def) return;
    const p = this.player;
    let consumed = true;
    if (def.kind === 'health') {
      if (p.health >= 100 && !(def.amount === 75)) consumed = false;
      p.health = Math.min(def.kind === 'health' && it.type === 'battery' ? 150 : 100, p.health + def.amount);
      if (it.type === 'battery') p.battery = Math.min(100, p.battery + 75);
    } else if (def.kind === 'armor') {
      if (p.armor >= 100) consumed = false;
      p.armor = Math.min(100, p.armor + def.amount);
    } else if (def.kind === 'ammo') {
      const w = def.weapon;
      if (w === 'grenade') {
        if (p.reserve.grenade >= 10) consumed = false;
        else { p.reserve.grenade += def.amount; p.owned.grenade = true; }
      }
      else {
        if (!p.owned[w]) { p.owned[w] = true; p.clips[w] = Math.min(999, def.amount); }
        else if (p.reserve[w] >= 250) consumed = false;
        else p.reserve[w] = Math.min(250, p.reserve[w] + def.amount);
      }
    } else if (def.kind === 'weapon') {
      const w = def.gives;
      p.owned[w] = true;
      p.reserve[w] = Math.min(250, (p.reserve[w] || 0) + (WEAPONS.find(x => x.id === w).clip || 0) + def.amount);
      this.selectWeapon(w);
    }
    if (!consumed) return;
    it.taken = true;
    this.world.root.remove(it.mesh);
    this.audio.play(def.sound, 0.9);
    this.notify(def.label);
    this.updateHudWeapon();
  }

  // ---------------- Combat ----------------
  ammoAvailable(w, isAlt) {
    const p = this.player;
    if (w.type === 'melee') return true;
    if (w.type === 'projectile') return p.reserve.grenade > 0;
    if (w.clip === Infinity) return true;
    if (p.clips[w.id] > 0) return true;
    if (isAlt) return p.reserve[w.id] > 0;
    return false;
  }

  consumeAmmo(w, isAlt) {
    const p = this.player;
    if (w.type === 'melee') return;
    if (w.type === 'projectile') { p.reserve.grenade--; this.updateHudWeapon(); return; }
    if (isAlt && p.clips[w.id] === 0 && p.reserve[w.id] > 0) { this.weapons.reload(this); return; }
    p.clips[w.id] = Math.max(0, p.clips[w.id] - 1);
    this.updateHudWeapon();
  }

  hitscan(w, spread, dmgMul) {
    const origin = this.camera.position.clone();
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    dir.x += (Math.random() - 0.5) * spread * 2;
    dir.y += (Math.random() - 0.5) * spread * 2;
    dir.z += (Math.random() - 0.5) * spread * 2;
    dir.normalize();
    this.raycaster.set(origin, dir);
    this.raycaster.far = 90;
    const targets = [];
    for (const e of this.enemies) if (!e.dead) targets.push(e.group);
    const hits = this.raycaster.intersectObjects(targets, true);
    const wallHit = this.raycaster.intersectObject(this.world.root, true).find(h => !this.isEnemyObject(h.object));
    const wallDist = wallHit ? wallHit.distance : Infinity;
    this.muzzleWorld = this.camera.position.clone().addScaledVector(dir, 0.4);
    this.noisePositions.push(this.camera.position.clone().addScaledVector(dir, 8));
    if (hits.length && hits[0].distance < wallDist) {
      const hit = hits[0];
      const enemy = this.findEnemy(hit.object);
      if (enemy) {
        const dmg = w.damage * dmgMul * (hit.distance > 30 ? 0.6 : 1);
        enemy.damage(dmg, dir, this);
        this.spawnBlood(hit.point, dir, 6);
        this.addDecal(hit.point, hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : dir.clone().negate(), 0.5, this.M.blood());
        this.showHitMarker();
        this.audio.play('hit', 0.5);
      }
    } else if (wallHit) {
      this.spawnSparks(wallHit.point, wallHit.face ? wallHit.face.normal.clone().transformDirection(wallHit.object.matrixWorld) : dir.clone().negate(), 6);
      this.addDecal(wallHit.point, wallHit.face ? wallHit.face.normal.clone().transformDirection(wallHit.object.matrixWorld) : dir.clone().negate(), 0.28, this.M.scorch());
      this.audio.play('hit', 0.35);
    }
  }

  isEnemyObject(obj) {
    let o = obj;
    while (o) { if (o.userData && o.userData.__enemy) return true; o = o.parent; }
    return false;
  }

  findEnemy(obj) {
    let o = obj;
    while (o) {
      const found = this.enemies.find(e => e.group === o);
      if (found) return found;
      o = o.parent;
    }
    return null;
  }

  meleeSwing(from, dir, range, dmg) {
    this.raycaster.set(from, dir);
    this.raycaster.far = range;
    const targets = this.enemies.filter(e => !e.dead).map(e => e.group);
    const hits = this.raycaster.intersectObjects(targets, true);
    this.noisePositions.push(from.clone().addScaledVector(dir, 3));
    if (hits.length) {
      const hit = hits[0];
      const enemy = this.findEnemy(hit.object);
      if (enemy) {
        enemy.damage(dmg, dir, this);
        this.spawnBlood(hit.point, dir, 8);
        this.showHitMarker();
        this.audio.play('hit', 0.8);
        if (enemy.type === 'headcrab') enemy.vel.addScaledVector(dir, 4).setY(3);
      }
    } else {
      // hitting a breakable crate?
      const crate = (this.world.crates || []).find(c => !c.broken && Math.hypot(c.x - (from.x + dir.x * 1.6), c.z - (from.z + dir.z * 1.6)) < 1.1);
      if (crate) { this.breakCrate(crate); return; }
      this.audio.play('crowbar', 0.5);
    }
  }

  breakCrate(crate) {
    crate.broken = true;
    this.audio.play('hit', 1);
    for (let i = 0; i < 14; i++) {
      this.particles.push(new Particle(this,
        new THREE.Vector3(crate.x, crate.y + crate.size / 2, crate.z),
        new THREE.Vector3((Math.random() - 0.5) * 4, 1 + Math.random() * 4, (Math.random() - 0.5) * 4),
        { color: 0x8a6a3a, size: 0.09 + Math.random() * 0.08, life: 1.4 }));
    }
    this.world.root.remove(crate.mesh);
    this.world.colliders = this.world.colliders.filter(c => !(c.minX === crate.x - crate.size / 2 && c.maxZ === crate.z + crate.size / 2));
    if (crate.loot) {
      const map = { health: 'health', armor: 'armor', pistol: 'pistol', shotgun: 'shotgun', mp5: 'mp5', rpg: 'rpg', grenade: 'grenade' };
      this.spawnPickup(map[crate.loot] || 'ammo', crate.x, 0.05, crate.z);
      this.notify('ЯЩИК РАЗБИТ');
    }
  }

  throwGrenade(ws) {
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    const pos = this.camera.position.clone().addScaledVector(dir, 0.45);
    const pr = new Projectile(this, 'grenade', pos, dir.clone().multiplyScalar(1).add(new THREE.Vector3(0, 0.32, 0)));
    pr.vel.setLength(13);
    pr.vel.y = 5;
    this.projectiles.push(pr);
    this.updateHudWeapon();
  }

  fireRocket(ws) {
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    const pos = this.camera.position.clone().addScaledVector(dir, 0.5);
    this.projectiles.push(new Projectile(this, 'rocket', pos, dir, { fuse: 6 }));
    this.addCameraShake(0.06);
    this.noisePositions.push(this.camera.position.clone().addScaledVector(dir, 12));
  }

  enemyShoot(enemy, targetPos) {
    const from = enemy.pos.clone().add(new THREE.Vector3(0, enemy.height * 0.75, 0));
    const dir = targetPos.clone().sub(from).normalize();
    dir.x += (Math.random() - 0.5) * 0.06;
    dir.y += (Math.random() - 0.5) * 0.05;
    const pr = new Projectile(this, 'plasma', from, dir, { fuse: 4 });
    pr.damage = enemy.def.damage;
    this.projectiles.push(pr);
  }

  explode(pos, radius, damage, playerOwned) {
    this.audio.play('explosion');
    this.addCameraShake(0.5, pos);
    const flash = this.addExplosionLight(pos);
    // particles
    for (let i = 0; i < 26; i++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).normalize().multiplyScalar(2 + Math.random() * 9);
      this.particles.push(new Particle(this, pos.clone(), v, { color: 0xffb14a, size: 0.06, life: 0.55 }));
    }
    for (let i = 0; i < 12; i++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 1.2, Math.random() - 0.5).normalize().multiplyScalar(1 + Math.random() * 2.5);
      this.particles.push(new Particle(this, pos.clone(), v, { color: 0x5d5a52, size: 0.4, life: 1.6, kind: 'smoke', opacity: 0.4 }));
    }
    for (const e of this.enemies) {
      if (e.dead) continue;
      const d = e.pos.distanceTo(pos);
      if (d < radius) {
        const f = 1 - d / radius;
        e.damage(damage * f, e.pos.clone().sub(pos).normalize(), this);
        e.vel.addScaledVector(e.pos.clone().sub(pos).normalize(), 6 * f);
        e.vel.y += 3 * f;
      }
    }
    const pd = this.player.pos.distanceTo(pos);
    if (pd < radius) {
      const f = 1 - pd / radius;
      const dir = this.player.pos.clone().sub(pos).normalize();
      this.damagePlayer(Math.floor(damage * f * 0.8), dir, 'explosion');
      this.player.vel.addScaledVector(dir, 7 * f);
      this.player.vel.y += 4 * f;
    }
    // nearby crates break
    for (const c of (this.world.crates || [])) {
      if (!c.broken && new THREE.Vector3(c.x, c.y + c.size / 2, c.z).distanceTo(pos) < radius * 1.1) this.breakCrate(c);
    }
    this.addDecal(pos.clone().add(new THREE.Vector3(0, -Math.min(pos.y - 0.02, 0.0), 0)), new THREE.Vector3(0, 1, 0), radius * 1.4, this.M.scorch(), 18);
  }

  addExplosionLight(pos) {
    this.fxLight.position.copy(pos);
    this.fxLight.color.setHex(0xffa040);
    this.fxLight.distance = 18;
    this.fxLight.intensity = 55;
    this.fxLife = 0.42;
  }

  addCameraShake(amount, from) {
    this.shake = Math.min(1.2, (this.shake || 0) + amount);
  }

  spawnSparks(pos, normal, count) {
    for (let i = 0; i < count; i++) {
      const v = normal.clone().multiplyScalar(2 + Math.random() * 4);
      v.x += (Math.random() - 0.5) * 3; v.y += Math.random() * 2.5; v.z += (Math.random() - 0.5) * 3;
      this.particles.push(new Particle(this, pos.clone(), v, { color: 0xffcf7a, size: 0.05, life: 0.4 + Math.random() * 0.3, kind: 'spark' }));
    }
  }

  spawnPuff(pos, color, size, life) {
    const p = new Particle(this, pos, new THREE.Vector3((Math.random() - 0.5) * 0.6, 0.4 + Math.random() * 0.5, (Math.random() - 0.5) * 0.6),
      { color, size, life, kind: 'smoke', opacity: 0.28 });
    p.baseOpacity = 0.28;
    p.mesh.material.opacity = 0.28;
    this.particles.push(p);
  }

  spawnBlood(pos, dir, count) {
    for (let i = 0; i < count; i++) {
      const v = dir.clone().multiplyScalar(1 + Math.random() * 4);
      v.x += (Math.random() - 0.5) * 3.2; v.y = Math.random() * 4; v.z += (Math.random() - 0.5) * 3.2;
      const p = new Particle(this, pos.clone(), v, { color: 0x8e1c16, size: 0.05 + Math.random() * 0.05, life: 0.8 + Math.random() * 0.5 });
      p.baseOpacity = 1;
      this.particles.push(p);
    }
    this.addDecal(pos.clone().sub(new THREE.Vector3(0, Math.min(pos.y, 0.05), 0)), new THREE.Vector3(0, 1, 0), 0.9 + Math.random(), this.M.blood());
  }

  spawnGibCloud(group, pos, dir) {
    // detach a couple of limbs as flying gibs
    const ud = group.userData;
    const parts = [...(ud.legs || []), ...(ud.arms || [])].slice(0, 3);
    for (const part of parts) {
      const world = new THREE.Vector3();
      part.getWorldPosition(world);
      group.remove(part);
      const v = new THREE.Vector3((Math.random() - 0.5) * 4, 2.5 + Math.random() * 3, (Math.random() - 0.5) * 4);
      const p = new Particle(this, world, v, { color: 0x9a2420, size: 0.16, life: 2.2 });
      p.baseOpacity = 1;
      p.gravity = 12;
      this.particles.push(p);
    }
  }

  addDecal(pos, normal, size, material, life) {
    if (this.decals.length > 60) { const old = this.decals.shift(); this.world.root.remove(old.mesh); }
    this.decals.push(new Decal(this, pos, normal, size, material, life));
  }

  showHitMarker() {
    const el = $('crosshair-hit');
    el.classList.add('show');
    setTimeout(() => el.classList.remove('show'), 110);
  }

  canSee(from, to) {
    const o = from.clone().add(new THREE.Vector3(0, 0.5, 0));
    const d = to.clone().sub(o);
    const dist = d.length();
    if (dist < 0.5) return true;
    this.raycaster.set(o, d.normalize());
    this.raycaster.far = dist;
    const hits = this.raycaster.intersectObject(this.world.root, true);
    for (const h of hits) {
      if (this.isEnemyObject(h.object)) continue;
      let o2 = h.object;
      let isGlass = false;
      while (o2) { if (o2.material && o2.material.transparent) isGlass = true; o2 = o2.parent; }
      if (h.distance < dist - 0.3 && !isGlass) return false;
    }
    return true;
  }

  damagePlayer(amount, dir, source) {
    const p = this.player;
    if (!p.alive || this.won) return;
    let dmg = amount;
    if (p.armor > 0) {
      const absorbed = Math.min(p.armor, dmg * 0.85);
      p.armor = Math.max(0, p.armor - absorbed);
      dmg -= absorbed;
    }
    p.health = Math.max(0, p.health - Math.round(dmg));
    p.damageDirs.push(dir);
    this.showDamageDirection(dir);
    this.flashDamage(Math.min(0.7, dmg / 45));
    this.audio.play('hurt', 0.8);
    this.damageShakeX = (Math.random() - 0.5) * 0.03;
    this.addCameraShake(0.12);
    if (source === 'toxic') this.notify('ОПАСНОСТЬ: ТОКСИЧНЫЕ ОТХОДЫ');
    if (p.health <= 0) this.die();
    this.updateHudStats();
  }

  showDamageDirection(dir) {
    const el = $('damage-dir');
    if (!el || !dir) return;
    const camYaw = this.player.yaw;
    const ang = Math.atan2(dir.x, -dir.z) - camYaw;
    el.style.transform = `translate(-50%,-50%) rotate(${(-ang * 180 / Math.PI + 180).toFixed(1)}deg)`;
    el.classList.add('show');
    clearTimeout(this._dirTimer);
    this._dirTimer = setTimeout(() => el.classList.remove('show'), 900);
  }

  flashDamage(k) {
    const el = $('damage-flash');
    el.style.opacity = k;
    clearTimeout(this._dmgTimer);
    this._dmgTimer = setTimeout(() => { el.style.opacity = 0; }, 160);
  }

  die() {
    this.player.alive = false;
    this.dead = true;
    this.audio.play('hurt', 1);
    this.audio.speak('Vital signs critical. Automated emergency beacon activated.', 'HEV');
    $('death').classList.remove('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
    this.camera.rotation.z = 0.6;
  }

  respawn() {
    location.reload();
  }

  onWin() {
    if (this.won) return;
    this.won = true;
    this.audio.play('portal');
    $('cascade-flash').style.opacity = 1;
    setTimeout(() => { $('cascade-flash').style.opacity = 0; }, 700);
    $('ending-text').innerHTML = `РЕЗОНАНСНЫЙ КАСКАД: ПОСЛЕДСТВИЯ УСТРАНЕНЫ<br>
      ГОВАРД ФРИМЕН ПРОШЁЛ СЕКТОР C<br><br>
      УНИЧТОЖЕНО СУЩНОСТЕЙ: ${this.killCount}<br>
      ZDOROVIE: ${Math.round(this.player.health)}% · БРОНЯ: ${Math.round(this.player.armor)}%<br><br>
      <span class="dim">Сектор C: карантин. Further evaluation pending.</span>`;
    $('ending').classList.remove('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
    this.say('G-MAN', 'Time to get up, Mr. Freeman. You have done... adequately. Further evaluation will follow.');
  }

  onCascade() {
    this.cascade = true;
    $('cascade-flash').style.opacity = 1;
    setTimeout(() => { $('cascade-flash').style.opacity = 0; }, 1400);
    this.shake = 1.6;
    this.scene.fog.color.setHex(0x1a0d18);
    this.say('HEV', 'Warning. Anti-mass spectrometer overload. Resonance cascade imminent.');
    setTimeout(() => this.notify('ПРЕДУПРЕЖДЕНИЕ: РЕЗОНАНСНЫЙ КАСКАД'), 1200);
    setTimeout(() => this.say('HEV', 'Structural integrity compromised. Xen lifeforms detected inside the chamber.'), 3400);
  }

  triggerAlarmLoop() {
    if (this.alarmed) return;
    this.alarmed = true;
    this.alarmTimer = 0;
  }

  updateHudStats() {
    const p = this.player;
    $('health-value').textContent = Math.max(0, Math.round(p.health)).toString().padStart(2, '0');
    $('armor-value').textContent = Math.round(p.armor).toString().padStart(2, '0');
    $('led-health').classList.toggle('warn', p.health < 35);
    $('led-armor').classList.toggle('warn', p.armor > 0 && p.armor < 25);
    $('led-bio').classList.toggle('warn', p.health < 20);
    $('led-rad').classList.toggle('warn', this.inWater);
    $('led-thermal').classList.toggle('warn', this.cascade);
    const barMax = Math.max(p.health, p.armor);
    $('suit-bar-fill').style.width = Math.min(100, barMax) + '%';
    $('suit-bar-fill').style.background = p.health < 25 ? '#ff4430' : '#f0b429';
  }

  updateHudWeapon() {
    const p = this.player;
    const w = this.weapons.def;
    $('weapon-name').textContent = w.name;
    if (w.type === 'melee') { $('clip-value').textContent = '∞'; $('reserve-value').textContent = ''; }
    else if (w.type === 'projectile') { $('clip-value').textContent = '—'; $('reserve-value').textContent = '/ ' + p.reserve.grenade; }
    else { $('clip-value').textContent = String(p.clips[w.id] || 0); $('reserve-value').textContent = '/ ' + (p.reserve[w.id] || 0); }
    $('grenade-count').textContent = p.reserve.grenade ? 'ГРАНАТЫ: ' + p.reserve.grenade : '';
    const slotsEl = $('weapon-slots');
    if (slotsEl) {
      for (const el of slotsEl.children) {
        const id = el.dataset.wid;
        el.classList.toggle('active', id === w.id);
        el.classList.toggle('owned', !!p.owned[id]);
      }
    }
    const specEl = $('spec-mode');
    if (specEl) {
      specEl.textContent = this.specularNormal ? 'REFL: NORMAL' : 'REFL: MICRO';
      specEl.className = this.specularNormal ? 'normal' : 'micro';
    }
  }

  tryReload() {
    const w = this.weapons.def;
    if (!w.reload || w.clip === Infinity) return;
    const p = this.player;
    if (this.weapons.state.reloadT > 0 || this.weapons.state.actionT > 0.25) return;
    if ((p.clips[w.id] || 0) >= w.clip) { this.notify('МАГАЗИН ПОЛНЫЙ'); return; }
    if ((p.reserve[w.id] || 0) <= 0) { this.notify('НЕТ ПАТРОНОВ'); return; }
    this.weapons.state.reloadT = w.reload;
    this.audio.play('reload', 0.7);
    this.pendingReload = { weapon: w.id };
    this.reloadAt = this.time + w.reload * 0.78;
  }

  finishReload() {
    this.reloadAt = 0;
    const pr = this.pendingReload;
    this.pendingReload = null;
    if (!pr) return;
    const def = WEAPONS.find(x => x.id === pr.weapon);
    const p = this.player;
    const need = def.clip - (p.clips[pr.weapon] || 0);
    const give = Math.min(need, p.reserve[pr.weapon]);
    p.clips[pr.weapon] = (p.clips[pr.weapon] || 0) + give;
    p.reserve[pr.weapon] -= give;
    this.updateHudWeapon();
    this.audio.play('reload', 0.6);
  }

  splashAt(pos) {
    for (let i = 0; i < 10; i++) {
      this.particles.push(new Particle(this, pos.clone(),
        new THREE.Vector3((Math.random() - 0.5) * 2, 1 + Math.random() * 2.5, (Math.random() - 0.5) * 2),
        { color: 0x8fd6c8, size: 0.05, life: 0.5 }));
    }
    this.audio.play('drip', 0.8);
  }

  tryUse() {
    const p = this.player;
    let best = null, bestD = Infinity;
    for (const it of this.world.interactables) {
      const d = it.pos.distanceTo(p.pos);
      if (d < it.radius && d < bestD && it.canUse()) { best = it; bestD = d; }
    }
    if (best) { best.use(); this.lastUse = best; return true; }
    // crates: punch with hand
    const crate = (this.world.crates || []).find(c => !c.broken && Math.hypot(c.x - p.pos.x, c.z - p.pos.z) < 1.6);
    if (crate) { this.weapons.current = 'crowbar'; this.meleeSwing(p.pos.clone(), new THREE.Vector3(Math.sin(p.yaw), 0, -Math.cos(p.yaw)), 2.4, 25); return true; }
    return false;
  }

  updateInteractPrompt() {
    const p = this.player;
    let best = null, bestD = Infinity;
    for (const it of this.world.interactables) {
      const d = it.pos.distanceTo(p.pos);
      if (d < it.radius && d < bestD) { best = it; bestD = d; }
    }
    const el = $('interact-prompt');
    if (best) {
      el.textContent = best.label();
      el.classList.add('show');
      el.classList.toggle('disabled', !best.canUse());
    } else el.classList.remove('show');
  }

  // ---------------- Main loop ----------------
  animate(now) {
    requestAnimationFrame(this.animate);
    const dt = Math.min(0.05, (now - (this.lastNow || now)) / 1000);
    this.lastNow = now;
    if (this.paused && this.started) { this.render(); return; }
    this.tick(dt, now);
    this.render();
  }

  tick(dt, now) {
    this.time += dt;

    if (this.started && !this.dead && !this.won) {
      this.movePlayer(dt);
      // fire input
      const w = this.weapons.def;
      if (this.mouseDown) {
        if (w.id === 'crowbar' || w.type !== 'melee') this.weapons.tryFire(this, this.time, false);
      }
      if (this.rmbDown) {
        if (w.id === 'shotgun' || w.id === 'rpg') this.weapons.tryFire(this, this.time, true);
        else if (w.type === 'hitscan') this.weapons.tryFire(this, this.time, true);
      }
      // reload completion
      if (this.reloadAt > 0 && this.time >= this.reloadAt) {
        this.finishReload();
      }
    } else if (!this.started) {
      // menu camera: slow orbit through the station
      const a = this.time * 0.12;
      this.camera.position.set(Math.cos(a) * 6, 2.6 + Math.sin(a * 1.7) * 0.3, -2 + Math.sin(a) * 6);
      this.camera.lookAt(0, 1.7, 4);
    }

    // shake
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 1.6);
      this.camera.position.x += (Math.random() - 0.5) * this.shake * 0.1;
      this.camera.position.y += (Math.random() - 0.5) * this.shake * 0.1;
      this.camera.rotation.z += (Math.random() - 0.5) * this.shake * 0.03;
    }

    // weapon viewmodel
    this.weapons.update(dt, this, Math.hypot(this.player.vel.x, this.player.vel.z) / 6);

    // world
    this.world.update(dt, this.time);
    this.world.syncRealLights(this.camera, this.lightPool);
    // explosion / muzzle flash slot
    if (this.fxLife > 0) {
      this.fxLife -= dt;
      this.fxLight.intensity = Math.max(0, this.fxLight.intensity - dt * 140);
      if (this.fxLife <= 0) this.fxLight.intensity = 0;
    }

    // spawn queued enemies as the player advances
    this.spawnQueueUpdate();

    for (const e of this.enemies) if (!e.dead) e.update(dt, this.time, this);
    this.enemies = this.enemies.filter(e => !e.dead);
    // enemy objects marker
    for (const e of this.enemies) e.group.userData.__enemy = true;

    for (const p of this.projectiles) p.update(dt);
    this.projectiles = this.projectiles.filter(p => !p.dead);

    for (const p of this.particles) p.update(dt);
    this.particles = this.particles.filter(p => {
      if (p.dead) { this.world.root.remove(p.mesh); p.mesh.material.dispose(); }
      return !p.dead;
    });
    for (const d of this.decals) d.update(dt);
    this.decals = this.decals.filter(d => { if (d.dead) this.world.root.remove(d.mesh); return !d.dead; });

    for (const n of this.npcs) n.update(dt, this.time, this);

    // noise memory decay
    if (this.time - (this._noiseTick || 0) > 0.12) {
      this._noiseTick = this.time;
      this.noisePositions = this.noisePositions.slice(-8);
    }

    // alarm beeping
    if (this.alarmed) {
      this.alarmTimer -= dt;
      if (this.alarmTimer <= 0) { this.alarmTimer = 2.1; this.audio.play('alarm', 0.45); }
    }
    // passive regen-ish: HEV auto-heal is not in HL1, but toxic damage applies
    if (this.inWater) {
      this._toxicTick = (this._toxicTick || 0) - dt;
      if (this._toxicTick <= 0) { this._toxicTick = 1.6; this.damagePlayer(4, new THREE.Vector3(0, 0, 1), 'toxic'); }
    }
    // health LED pulse
    if (this.player.health < 25 && Math.floor(this.time * 2) % 2 === 0 && this.started) {
      $('led-health').style.opacity = 0.35;
    } else $('led-health').style.opacity = 1;

    this.fps.frames++;
    if (now - this.fps.last > 1000) {
      this.fps.value = Math.round(this.fps.frames * 1000 / (now - this.fps.last));
      this.fps.frames = 0; this.fps.last = now;
      const f = $('fps-line');
      if (f) f.textContent = this.fps.value + ' FPS';
    }

    this.updateInteractPrompt();
    this.updateHudStats();
    if (!this._hudWeaponInit) { this.updateHudWeapon(); this._hudWeaponInit = true; }
  }

  spawnQueueUpdate() {
    const p = this.player.pos;
    const list = this.world.enemySpawns;
    for (let i = list.length - 1; i >= 0; i--) {
      const s = list[i];
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      if (d < (s.type === 'headcrab' && s.drop ? 26 : 30)) {
        const e = new Enemy(this, s.type, s.x, s.y, s.z, { drop: s.drop });
        e.group.userData.__enemy = true;
        this.enemies.push(e);
        list.splice(i, 1);
      }
    }
  }

  render() {
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.renderer.clearDepth();
    this.renderer.render(this.weapons.viewScene, this.weapons.viewCam);
  }

  onResize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.weapons.viewCam.aspect = innerWidth / innerHeight;
    this.weapons.viewCam.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight);
  }
}

// Boot
const status = typeof $ === 'function' ? $('loading-status') : null;
let started = false;
function boot() {
  if (started || globalThis.__BLACKMESA_HEADLESS__) return;
  started = true;
  try {
    window.GAME = new Game();
    status.textContent = 'СИСТЕМА ГОТОВА';
  } catch (err) {
    console.error(err);
    status.textContent = 'ОШИБКА ИНИЦИАЛИЗАЦИИ: ' + err.message;
  }
}
if (document.readyState === 'complete') boot();
else addEventListener('load', boot);
