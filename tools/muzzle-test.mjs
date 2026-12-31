import * as THREE from 'three';
const noop = () => {};
const grad = { addColorStop: noop };
function make2d(cv) {
  return new Proxy({ canvas: cv, fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '', globalAlpha: 1,
    createLinearGradient: () => grad, createRadialGradient: () => grad, measureText: () => ({ width: 10 }),
    getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(4, w * h * 4)), width: w, height: h }) },
    { get: (t, k) => (k in t ? t[k] : noop), set: (t, k, v) => { t[k] = v; return true; } });
}
globalThis.document = {
  createElement: () => { const cv = { width: 1, height: 1 }; cv.getContext = () => make2d(cv); return cv; },
};
const { WeaponSystem } = await import('../src/weapons.js');
const { makeTextures } = await import('../src/textures.js');
const { createMaterials } = await import('../src/materials.js');
const T = makeTextures(), M = createMaterials(T);
const cam = new THREE.PerspectiveCamera(76, 1, 0.05, 100);
const ws = new WeaponSystem(cam, M, { play() {} }, {});

function check(label, camPos, euler, expectSide) {
  cam.position.copy(camPos);
  cam.rotation.set(...euler);
  cam.updateMatrixWorld(true);
  const { pos, dir } = ws.worldMuzzle(new THREE.Vector3());
  const rel = pos.clone().sub(camPos);
  const fwd = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(...euler));
  const along = rel.dot(fwd);            // must be in front of the camera
  const lateral = rel.clone().addScaledVector(fwd, -along).length();
  const right = new THREE.Vector3(1, 0, 0).applyEuler(new THREE.Euler(...euler));
  console.log(`${label}: along=${along.toFixed(3)}m lateral=${lateral.toFixed(3)}m right=${rel.dot(right).toFixed(3)} up=${rel.dot(new THREE.Vector3(0,1,0).applyEuler(new THREE.Euler(...euler))).toFixed(3)} dirLen=${dir.length().toFixed(3)}`);
  const ok = along > 0.15 && along < 1.2 && lateral < 0.6;
  console.log('  ->', ok ? 'OK' : 'BAD');
  return ok;
}
let allOk = true;
allOk &= check('facing +z  ', new THREE.Vector3(0, 1.62, 0), [0, 0, 0]);
allOk &= check('facing -z  ', new THREE.Vector3(0, 1.62, 0), [0, Math.PI, 0]);
allOk &= check('facing +x  ', new THREE.Vector3(5, 1.62, -3), [0, Math.PI / 2, 0]);
allOk &= check('looking up ', new THREE.Vector3(0, 1.62, 0), [-0.9, 0, 0]);
allOk &= check('rolled/dup ', new THREE.Vector3(-8, 4, 40), [0.4, 2.2, 0.3]);
console.log(allOk ? '\nALL MUZZLE TRANSFORMS OK' : '\nFAILURES');
process.exit(allOk ? 0 : 1);
