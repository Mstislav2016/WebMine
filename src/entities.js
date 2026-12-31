import * as THREE from 'three';
import { rng } from './textures.js';

const G = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 12),
  sph: new THREE.SphereGeometry(0.5, 12, 10),
  cone: new THREE.ConeGeometry(0.5, 1, 12),
};

function B(parent, mtl, x, y, z, w, h, d, rot) {
  const m = new THREE.Mesh(G.box, mtl);
  m.position.set(x, y, z);
  m.scale.set(w, h, d);
  if (rot) m.rotation.set(rot[0] || 0, rot[1] || 0, rot[2] || 0);
  parent.add(m);
  return m;
}
function S(parent, mtl, x, y, z, r, sy = 1) {
  const m = new THREE.Mesh(G.sph, mtl);
  m.position.set(x, y, z);
  m.scale.set(r * 2, r * 2 * sy, r * 2);
  parent.add(m);
  return m;
}
function C(parent, mtl, x, y, z, r, len, axis = 'y') {
  const m = new THREE.Mesh(G.cyl, mtl);
  m.position.set(x, y, z);
  m.scale.set(r * 2, len, r * 2);
  if (axis === 'z') m.rotation.x = Math.PI / 2;
  if (axis === 'x') m.rotation.z = Math.PI / 2;
  parent.add(m);
  return m;
}

// ---------------------------------------------------------------------------
// ENEMY TYPES
// ---------------------------------------------------------------------------
export const ENEMY_DEFS = {
  headcrab: {
    name: 'Headcrab', hp: 25, height: 0.45, radius: 0.3, speed: 2.6, damage: 12,
    attackRate: 1.5, sight: 18, sound: 'headcrab', credits: 'headcrab',
  },
  zombie: {
    name: 'Zombie', hp: 55, height: 1.85, radius: 0.42, speed: 1.5, damage: 22,
    attackRate: 1.6, sight: 16, sound: 'zombie', meleeReach: 2.0,
  },
  houndeye: {
    name: 'Houndeye', hp: 38, height: 0.75, radius: 0.5, speed: 2.2, damage: 26,
    attackRate: 2.6, sight: 14, sound: 'houndeye', blast: 4.5,
  },
  alienslave: {
    name: 'Alien Slave', hp: 75, height: 1.85, radius: 0.45, speed: 2.0, damage: 20,
    attackRate: 0.9, sight: 24, sound: 'splat', ranged: 16,
  },
};

function buildHeadcrab(M) {
  const g = new THREE.Group();
  const skin = M.plain(0xb08a62, { roughness: 0.95 });
  const skinDark = M.plain(0x8a6748, { roughness: 0.95 });
  const maw = M.plain(0x5a2b2b, { roughness: 0.9 });
  // torus-shaped body
  const body = S(g, skin, 0, 0.24, 0, 0.32, 0.72);
  B(g, skinDark, 0, 0.3, -0.02, 0.5, 0.12, 0.44);
  // underside maw
  const mouth = new THREE.Mesh(G.cone, maw);
  mouth.position.set(0, 0.08, 0.18);
  mouth.rotation.x = Math.PI * 0.85;
  mouth.scale.set(0.3, 0.2, 0.3);
  g.add(mouth);
  // four legs (two front, two back)
  for (const [lx, lz, dir] of [[-0.24, 0.2, 1], [0.24, 0.2, 1], [-0.26, -0.2, -1], [0.26, -0.2, -1]]) {
    const upper = C(g, skinDark, lx, 0.2, lz, 0.035, 0.26);
    upper.rotation.z = lx > 0 ? -0.7 : 0.7;
    upper.rotation.x = dir * 0.4;
    const lower = C(g, skinDark, lx * 1.5, 0.09, lz + dir * 0.12, 0.028, 0.22);
    lower.rotation.x = dir * -0.9;
    lower.userData.leg = dir;
    lower.userData.phase = lx > 0 ? 0 : Math.PI;
    g.userData.legs = g.userData.legs || [];
    g.userData.legs.push(lower);
  }
  // sensory bumps on top
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * Math.PI * 2;
    S(g, skinDark, Math.cos(a) * 0.16, 0.4, Math.sin(a) * 0.16, 0.04);
  }
  g.userData.body = body;
  return g;
}

function buildZombie(M) {
  const g = new THREE.Group();
  const skin = M.plain(0xc7a98a, { roughness: 0.98 });
  const skinBad = M.plain(0x9d7f63, { roughness: 1 });
  const cloth = M.plain(0x4a4f52, { roughness: 1 });
  const bloodMat = M.blood();
  // torso slumped forward
  B(g, cloth, 0, 1.25, -0.05, 0.5, 0.65, 0.34, [0.22, 0, 0]);
  B(g, skin, 0, 1.0, 0.02, 0.46, 0.25, 0.32, [0.22, 0, 0]);
  // exposed ribs / wound
  B(g, bloodMat, 0.06, 1.28, -0.22, 0.26, 0.3, 0.03, { });
  for (let i = 0; i < 4; i++) B(g, M.plain(0xe4dcc8), 0.06, 1.16 + i * 0.07, -0.24, 0.22, 0.022, 0.02);
  // head with jaw hanging
  B(g, skin, 0, 1.72, -0.02, 0.28, 0.34, 0.3, [0.3, 0, 0]);
  B(g, skinBad, 0, 1.6, -0.16, 0.2, 0.12, 0.14, [0.5, 0, 0]);
  S(g, M.plain(0x120e0c), -0.07, 1.76, -0.16, 0.035);
  S(g, M.plain(0x120e0c), 0.07, 1.76, -0.16, 0.035);
  // arms outstretched
  for (const sx of [-1, 1]) {
    const up = C(g, cloth, sx * 0.32, 1.45, -0.1, 0.075, 0.5, 'z');
    up.rotation.x = -1.35;
    up.rotation.y = sx * 0.18;
    const lo = C(g, skin, sx * 0.34, 1.5, -0.5, 0.062, 0.48, 'z');
    lo.rotation.x = -1.55;
    lo.rotation.y = sx * 0.3;
    up.userData.arm = sx; lo.userData.arm = sx;
    g.userData.arms = g.userData.arms || [];
    g.userData.arms.push(up, lo);
    // claws
    for (let i = 0; i < 3; i++) C(g, skinBad, sx * 0.34 + (i - 1) * 0.05, 1.5, -0.74, 0.016, 0.12, 'z');
  }
  // legs
  for (const sx of [-1, 1]) {
    const leg = C(g, cloth, sx * 0.14, 0.6, 0.02, 0.09, 1.1);
    leg.userData.leg = sx;
    g.userData.legs = g.userData.legs || [];
    g.userData.legs.push(leg);
    B(g, M.plain(0x2c2a26), sx * 0.14, 0.06, -0.06, 0.16, 0.12, 0.32);
  }
  return g;
}

function buildHoundeye(M) {
  const g = new THREE.Group();
  const shell = M.plain(0x6f7f5c, { roughness: 0.8 });
  const shellDark = M.plain(0x54613f, { roughness: 0.85 });
  const eye = M.plain(0xd9c04a, { emissive: 0x8a6a10, emissiveIntensity: 0.4 });
  S(g, shell, 0, 0.5, 0, 0.45, 0.8);
  // three eye stalks
  for (let i = 0; i < 3; i++) {
    const a = (i - 1) * 0.55;
    const stalk = C(g, shellDark, Math.sin(a) * 0.28, 0.82, -Math.cos(a) * 0.12, 0.05, 0.28);
    stalk.rotation.z = -Math.sin(a) * 0.4;
    S(g, eye, Math.sin(a) * 0.36, 0.98, -Math.cos(a) * 0.16, 0.09);
    S(g, M.plain(0x14120c), Math.sin(a) * 0.36, 0.98, -Math.cos(a) * 0.16 - 0.07, 0.04);
  }
  // mouth flaps
  for (let i = 0; i < 4; i++) {
    const a = i / 4 * Math.PI * 2;
    B(g, shellDark, Math.cos(a) * 0.2, 0.26, Math.sin(a) * 0.2, 0.16, 0.16, 0.16, [0.4, a, 0]);
  }
  // legs
  g.userData.legs = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const l = C(g, shellDark, Math.cos(a) * 0.34, 0.16, Math.sin(a) * 0.34, 0.035, 0.32);
    l.rotation.z = -Math.cos(a) * 0.9;
    l.rotation.x = Math.sin(a) * 0.9;
    l.userData.phase = i;
    g.userData.legs.push(l);
  }
  return g;
}

function buildAlienSlave(M) {
  const g = new THREE.Group();
  const skin = M.plain(0x9c8f6a, { roughness: 0.92 });
  const skinDark = M.plain(0x6f6448, { roughness: 0.95 });
  const suit = M.plain(0x3f4a44, { roughness: 0.75, metalness: 0.2 });
  const glow = M.plain(0x6ad0a0, { emissive: 0x2f7a55, emissiveIntensity: 0.6 });
  B(g, suit, 0, 1.2, 0, 0.6, 0.8, 0.42);
  B(g, skin, 0, 1.62, -0.02, 0.34, 0.36, 0.34);
  // alien head crest
  B(g, skinDark, 0, 1.86, 0.02, 0.2, 0.22, 0.4, [0.5, 0, 0]);
  S(g, glow, -0.09, 1.66, -0.19, 0.05);
  S(g, glow, 0.09, 1.66, -0.19, 0.05);
  // breathing apparatus tubes
  C(g, skinDark, 0, 1.5, -0.2, 0.06, 0.16, 'z');
  C(g, suit, -0.22, 1.3, -0.18, 0.05, 0.4, 'z');
  C(g, suit, 0.22, 1.3, -0.18, 0.05, 0.4, 'z');
  // arms with claw weapon
  for (const sx of [-1, 1]) {
    const up = C(g, suit, sx * 0.38, 1.35, -0.05, 0.08, 0.5, 'z');
    up.rotation.x = -1.1;
    const lo = C(g, skin, sx * 0.4, 1.42, -0.45, 0.07, 0.45, 'z');
    lo.rotation.x = -1.4;
    g.userData.arms = g.userData.arms || [];
    g.userData.arms.push(up, lo);
  }
  // alien blaster
  const gun = B(g, M.plain(0x37302a, { metalness: 0.4 }), 0.42, 1.44, -0.72, 0.14, 0.14, 0.4);
  B(g, glow, 0.42, 1.44, -0.94, 0.08, 0.08, 0.06);
  g.userData.gun = gun;
  // legs (digitigrade)
  for (const sx of [-1, 1]) {
    const thigh = C(g, suit, sx * 0.17, 0.72, 0.04, 0.11, 0.7);
    thigh.rotation.x = 0.28;
    const shin = C(g, skin, sx * 0.17, 0.3, -0.06, 0.08, 0.6);
    shin.rotation.x = -0.35;
    B(g, skinDark, sx * 0.17, 0.05, -0.12, 0.2, 0.1, 0.36);
    g.userData.legs = g.userData.legs || [];
    g.userData.legs.push(thigh, shin);
  }
  return g;
}

export const BUILDERS = {
  headcrab: buildHeadcrab, zombie: buildZombie, houndeye: buildHoundeye, alienslave: buildAlienSlave,
};

// ---------------------------------------------------------------------------
// NPC (scientist / guard / G-Man) — simple procedural humanoids
// ---------------------------------------------------------------------------
function buildScientist(M, variant = 0) {
  const g = new THREE.Group();
  const coat = M.plain(0xe6e4dc, { roughness: 0.95 });
  const skin = M.plain([0xd8a582, 0xc99270, 0xe8bfa0][variant % 3], { roughness: 0.95 });
  const hair = M.plain([0x4a3b2a, 0x8a8a86, 0x2f2620][variant % 3]);
  const pants = M.plain(0x54585c);
  B(g, coat, 0, 1.25, 0, 0.5, 0.78, 0.34);
  B(g, M.plain(0xa9b8c4), 0, 1.36, -0.18, 0.26, 0.24, 0.04); // shirt front
  B(g, M.plain(0x6b3a2a), 0, 1.5, -0.19, 0.07, 0.2, 0.03);   // tie
  B(g, skin, 0, 1.75, 0, 0.26, 0.3, 0.26);
  B(g, hair, 0, 1.88, 0.02, 0.28, 0.1, 0.28);
  S(g, M.plain(0x1b1b18), -0.06, 1.77, -0.14, 0.025);
  S(g, M.plain(0x1b1b18), 0.06, 1.77, -0.14, 0.025);
  // glasses
  B(g, M.plain(0x2b2b2b), 0, 1.77, -0.16, 0.22, 0.015, 0.02);
  // ID badge
  B(g, M.plain(0xdcdcdc), 0.12, 1.42, -0.19, 0.08, 0.11, 0.015);
  for (const sx of [-1, 1]) {
    C(g, coat, sx * 0.32, 1.35, 0, 0.07, 0.6);
    C(g, skin, sx * 0.33, 0.95, -0.05, 0.06, 0.42);
  }
  for (const sx of [-1, 1]) {
    C(g, pants, sx * 0.13, 0.45, 0, 0.09, 0.85);
    B(g, M.plain(0x241f1c), sx * 0.13, 0.04, -0.05, 0.15, 0.09, 0.3);
  }
  return g;
}

function buildGuard(M) {
  const g = new THREE.Group();
  const uniform = M.plain(0x3a4658, { roughness: 0.9 });
  const skin = M.plain(0xd0a07c, { roughness: 0.95 });
  const vest = M.plain(0x27303a, { roughness: 0.8, metalness: 0.15 });
  B(g, uniform, 0, 1.24, 0, 0.52, 0.78, 0.36);
  B(g, vest, 0, 1.26, -0.01, 0.55, 0.5, 0.4);
  B(g, M.plain(0xd4b02a), -0.16, 1.42, -0.21, 0.09, 0.11, 0.02); // badge
  B(g, skin, 0, 1.76, 0, 0.26, 0.3, 0.26);
  B(g, M.plain(0x2b3440), 0, 1.9, 0.01, 0.3, 0.12, 0.32);        // cap
  B(g, M.plain(0x232b34), 0, 1.86, -0.14, 0.28, 0.05, 0.12);     // visor
  for (const sx of [-1, 1]) {
    C(g, uniform, sx * 0.33, 1.34, 0, 0.075, 0.6);
    C(g, skin, sx * 0.34, 0.94, -0.04, 0.06, 0.4);
  }
  // baton in right hand
  C(g, M.plain(0x1d1f22), 0.36, 0.86, -0.14, 0.022, 0.34);
  for (const sx of [-1, 1]) {
    C(g, M.plain(0x2c3540), sx * 0.13, 0.45, 0, 0.1, 0.85);
    B(g, M.plain(0x14161a), sx * 0.13, 0.04, -0.05, 0.16, 0.09, 0.31);
  }
  // radio on shoulder
  B(g, M.plain(0x1a1c1e), -0.28, 1.55, 0.05, 0.08, 0.12, 0.06);
  C(g, M.plain(0x101214), -0.28, 1.66, 0.05, 0.012, 0.14);
  return g;
}

function buildGMan(M) {
  const g = new THREE.Group();
  const suit = M.plain(0x2f3a4a, { roughness: 0.8 });
  const skin = M.plain(0xc6a58c, { roughness: 0.95 });
  B(g, suit, 0, 1.24, 0, 0.54, 0.82, 0.36);
  B(g, M.plain(0x232c39), 0, 1.6, -0.05, 0.6, 0.28, 0.44); // broad shoulders
  B(g, M.plain(0xdfe6ea), 0, 1.44, -0.19, 0.2, 0.24, 0.03); // shirt
  B(g, M.plain(0x5b6f5f), 0, 1.44, -0.21, 0.07, 0.28, 0.02); // green tie
  B(g, skin, 0, 1.8, 0, 0.26, 0.34, 0.26);
  B(g, M.plain(0x2a2f38), 0, 1.96, 0.02, 0.28, 0.1, 0.28);
  S(g, M.plain(0x2f4f6a), -0.06, 1.82, -0.14, 0.026);
  S(g, M.plain(0x2f4f6a), 0.06, 1.82, -0.14, 0.026);
  for (const sx of [-1, 1]) {
    C(g, suit, sx * 0.34, 1.32, 0.02, 0.08, 0.66);
    C(g, skin, sx * 0.35, 0.9, 0.04, 0.06, 0.4);
  }
  for (const sx of [-1, 1]) {
    C(g, M.plain(0x27303c), sx * 0.14, 0.45, 0, 0.1, 0.86);
    B(g, M.plain(0x101216), sx * 0.14, 0.04, -0.06, 0.16, 0.09, 0.32);
  }
  // briefcase
  B(g, M.plain(0x241d18), 0.42, 0.78, 0.1, 0.14, 0.34, 0.26);
  return g;
}

export const NPC_BUILDERS = { scientist: buildScientist, guard: buildGuard, gman: buildGMan };

// ---------------------------------------------------------------------------
// Pickups
// ---------------------------------------------------------------------------
function buildPickup(type, M) {
  const g = new THREE.Group();
  switch (type) {
    case 'health': {
      B(g, M.plain(0xf2f0e8, { roughness: 0.7 }), 0, 0.16, 0, 0.34, 0.3, 0.22);
      B(g, M.plain(0xd63a2f), 0, 0.16, -0.115, 0.09, 0.2, 0.02);
      B(g, M.plain(0xd63a2f), 0, 0.16, -0.115, 0.2, 0.07, 0.02);
      break;
    }
    case 'armor': {
      const hev = M.hev();
      B(g, hev, 0, 0.24, 0, 0.42, 0.44, 0.26);
      B(g, M.plain(0xd69a24), 0, 0.46, 0, 0.24, 0.08, 0.22);
      B(g, M.plain(0x9aa09a, { metalness: 0.5 }), 0, 0.24, -0.14, 0.26, 0.22, 0.04);
      break;
    }
    case 'ammo9mm':
    case 'ammo': {
      B(g, M.plain(0x4a4f47), 0, 0.12, 0, 0.3, 0.22, 0.18);
      for (let i = 0; i < 4; i++) C(g, M.plain(0xb08a3c, { metalness: 0.6 }), -0.1 + i * 0.065, 0.26, 0, 0.026, 0.12);
      break;
    }
    case 'ammoShotgun': {
      B(g, M.plain(0x5c4a34), 0, 0.12, 0, 0.32, 0.22, 0.2);
      for (let i = 0; i < 4; i++) C(g, M.plain(0xa8342a), -0.11 + i * 0.073, 0.25, 0, 0.03, 0.1);
      break;
    }
    case 'ammoRPG': {
      C(g, M.plain(0x4d5748), 0, 0.16, 0, 0.12, 0.5, 'z');
      const nose = new THREE.Mesh(G.cone, M.plain(0x9a5b2c));
      nose.position.set(0, 0.16, -0.3); nose.rotation.x = -Math.PI / 2;
      nose.scale.set(0.24, 0.3, 0.24); g.add(nose);
      break;
    }
    case 'grenade': {
      S(g, M.plain(0x4d5a3a), 0, 0.14, 0, 0.1, 1.3);
      C(g, M.plain(0x8a8f84, { metalness: 0.5 }), 0, 0.26, 0, 0.03, 0.06);
      break;
    }
    case 'battery': {
      B(g, M.plain(0x2f3a34), 0, 0.2, 0, 0.26, 0.34, 0.16);
      B(g, M.plain(0xe8c23a), 0, 0.32, 0, 0.1, 0.06, 0.18);
      B(g, M.plain(0xb9d8c8), 0, 0.24, -0.09, 0.16, 0.1, 0.02);
      break;
    }
    case 'pistol': case 'shotgun': case 'mp5': case 'rpg': {
      const w = new THREE.Group();
      if (type === 'pistol') {
        B(w, M.plain(0x24282a, { metalness: 0.5 }), 0, 0.2, -0.06, 0.06, 0.08, 0.26);
        B(w, M.plain(0x24282a), 0, 0.12, 0.06, 0.06, 0.14, 0.08, [0.35, 0, 0]);
      } else if (type === 'shotgun') {
        C(w, M.plain(0x2c3032, { metalness: 0.6 }), 0, 0.22, -0.16, 0.03, 0.6, 'z');
        B(w, M.plain(0x6b4a2a), 0, 0.16, 0.16, 0.07, 0.12, 0.28, [0.1, 0, 0]);
        B(w, M.plain(0x6b4a2a), 0, 0.2, -0.1, 0.08, 0.08, 0.18);
      } else if (type === 'mp5') {
        B(w, M.plain(0x22262a, { metalness: 0.5 }), 0, 0.22, -0.1, 0.07, 0.1, 0.42);
        B(w, M.plain(0x1c2022), 0, 0.1, -0.06, 0.06, 0.18, 0.09);
        C(w, M.plain(0x2f3436, { metalness: 0.6 }), 0, 0.24, -0.4, 0.022, 0.28, 'z');
      } else {
        C(w, M.plain(0x39413a, { metalness: 0.4 }), 0, 0.24, 0, 0.07, 0.8, 'z');
        C(w, M.plain(0x7d3b22), 0, 0.24, -0.42, 0.045, 0.22, 'z');
        B(w, M.plain(0x2b302c), 0, 0.12, 0.06, 0.06, 0.16, 0.1);
      }
      w.position.y = 0.02;
      g.add(w);
      break;
    }
    default: {
      B(g, M.plain(0xcccccc), 0, 0.15, 0, 0.3, 0.3, 0.3);
    }
  }
  // glow marker ring on the ground so items read in dark corridors
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffd47a, transparent: true, opacity: 0.16, depthWrite: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.34, 20), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.012;
  g.add(ring);
  g.userData.ring = ringMat;
  return g;
}

export const PICKUP_DEFS = {
  health: { amount: 25, sound: 'pickup', label: 'АПТЕЧКА +25', kind: 'health' },
  battery: { amount: 75, sound: 'hev', label: 'ЗАРЯД HEV +75', kind: 'health' },
  armor: { amount: 65, sound: 'hev', label: 'HEV АРМОПАНЕЛЬ +65', kind: 'armor' },
  ammo: { weapon: 'pistol', amount: 34, sound: 'pickup', label: '9ММ ПАТРОНЫ', kind: 'ammo' },
  ammoShotgun: { weapon: 'shotgun', amount: 16, sound: 'pickup', label: 'ПАТРОНЫ 12К', kind: 'ammo' },
  ammoRPG: { weapon: 'rpg', amount: 4, sound: 'pickup', label: 'РАКЕТЫ', kind: 'ammo' },
  grenade: { weapon: 'grenade', amount: 3, sound: 'pickup', label: 'ГРАНАТЫ', kind: 'ammo' },
  pistol: { weapon: 'pistol', gives: 'pistol', amount: 17, sound: 'pickup', label: '9ММ ПИСТОЛЕТ', kind: 'weapon' },
  shotgun: { weapon: 'shotgun', gives: 'shotgun', amount: 8, sound: 'pickup', label: 'ДРОБОВИК', kind: 'weapon' },
  mp5: { weapon: 'mp5', gives: 'mp5', amount: 50, sound: 'pickup', label: 'MP5', kind: 'weapon' },
  rpg: { weapon: 'rpg', gives: 'rpg', amount: 1, sound: 'pickup', label: 'ГРАНАТОМЁТ', kind: 'weapon' },
};

export { buildPickup };
