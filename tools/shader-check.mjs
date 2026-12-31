// Verifies the micro-specular shader patch against the real Three.js shader
// sources: every replacement anchor must exist and the injected code must land.
// Run: node tools/shader-check.mjs

import fs from 'node:fs';
import * as THREE from 'three';
import { applyMicroSpecular, specUniform } from '../src/materials.js';

const frag = THREE.ShaderLib.physical.fragmentShader;
const checks = [];
function ok(name, cond, extra = '') {
  checks.push([cond, name, extra]);
}

const CHUNK_DIR = 'node_modules/three/src/renderers/shaders/ShaderChunk/';
const chunkCache = new Map();
function chunkOf(name, existsOnly = false) {
  const file = CHUNK_DIR + name + '.glsl.js';
  if (existsOnly) { try { fs.accessSync(file); return true; } catch { return false; } }
  if (!chunkCache.has(name)) chunkCache.set(name, fs.readFileSync(file, 'utf8'));
  return chunkCache.get(name);
}

const m = applyMicroSpecular(new THREE.MeshStandardMaterial());
ok('patch installs customProgramCacheKey', typeof m.customProgramCacheKey === 'function');
ok('envMapIntensity forced to 0', m.envMapIntensity === 0);

const shader = {
  uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.physical.uniforms),
  vertexShader: THREE.ShaderLib.physical.vertexShader,
  fragmentShader: frag,
};
m.onBeforeCompile(shader, { capabilities: { isWebGL2: true } });

const out = shader.fragmentShader;
ok('uniform shared with global specUniform', shader.uniforms.uSpecScale === specUniform, 'value=' + specUniform.value);
ok('uniform declared in fragment', out.includes('uniform float uSpecScale;'));
ok('roughness lobe narrowed', out.includes('material.roughness = clamp( material.roughness * 0.24, 0.05, 0.10 );'));
ok('specularColor scaled', /material\.specularColor \*= uSpecScale;/.test(out));
ok('specularColorBlended scaled', /material\.specularColorBlended \*= uSpecScale;/.test(out));
ok('specularF90 scaled', /material\.specularF90 \*= uSpecScale;/.test(out));
ok('direct specular attenuated', /reflectedLight\.directSpecular \*= uSpecScale;/.test(out));
ok('indirect (env) specular zeroed', /reflectedLight\.indirectSpecular \*= 0\.0;/.test(out));

// three resolves #include directives AFTER onBeforeCompile, so the injected
// code must be anchored right after the includes it depends on.
const iPhysInc = out.indexOf('#include <lights_physical_fragment>');
const iRough = out.indexOf('material.roughness = clamp(');
const iEndInc = out.indexOf('#include <lights_fragment_end>');
const iDir = out.indexOf('reflectedLight.directSpecular *= uSpecScale;');
ok('roughness patch anchored after lights_physical_fragment', iRough > iPhysInc && iPhysInc > -1);
ok('specular attenuation anchored after lights_fragment_end', iDir > iEndInc && iEndInc > -1);
ok('uniform declared exactly once', (out.match(/uniform float uSpecScale;/g) || []).length === 1);
ok('injected material.* fields exist in the physical chunk', ['material.roughness', 'material.specularColor', 'material.specularColorBlended', 'material.specularF90']
  .every(n => chunkOf('lights_physical_fragment').includes(n)));
ok('injected reflectedLight fields exist', ['reflectedLight.directSpecular', 'reflectedLight.indirectSpecular']
  .every(n => chunkOf('lights_physical_pars_fragment').includes(n)));

// integrity: all include names must still resolve, braces must stay balanced
const incNames = [...out.matchAll(/#include <([a-z0-9_]+)>/g)].map(m2 => m2[1]);
const unresolved = incNames.filter(n => !chunkOf(n, true));
ok('all #include anchors still resolve', unresolved.length === 0, unresolved.join(','));
const nOpen = (out.match(/\{/g) || []).length, nClose = (out.match(/\}/g) || []).length;
ok('braces balanced after patching', nOpen === nClose, nOpen + '/' + nClose);

// every standard material in the build shares the same uniform object
const mats = new Set();
let shared = 0, total = 0;
const { makeTextures } = await import('../src/textures.js');
const { createMaterials } = await import('../src/materials.js');
globalThis.document = globalThis.document || {
  createElement: () => ({ width: 1, height: 1, getContext: () => ({
    beginPath: () => {}, arc: () => {}, fill: () => {}, stroke: () => {}, fillRect: () => {},
    strokeRect: () => {}, fillText: () => {}, createRadialGradient: () => ({ addColorStop: () => {} }),
    getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(4, w * h * 4)) }),
    putImageData: () => {}, set fillStyle(v) {}, get fillStyle() { return ''; },
    set strokeStyle(v) {}, get strokeStyle() { return ''; }, set font(v) {}, get font() { return ''; },
    set lineWidth(v) {}, get lineWidth() { return 1; }, set textAlign(v) {}, get textAlign() { return ''; },
    moveTo: () => {}, lineTo: () => {}, closePath: () => {},
  }) }),
};
const T = makeTextures();
const M = createMaterials(T);
for (const k of Object.keys(M)) {
  try {
    const mat = M[k](2, 2);
    if (mat && mat.isMaterial && mat.onBeforeCompile && mat.type !== 'MeshBasicMaterial') {
      total++;
      const sh = { uniforms: {}, fragmentShader: THREE.ShaderLib.physical.fragmentShader, vertexShader: '' };
      mat.onBeforeCompile(sh, {});
      if (sh.uniforms.uSpecScale === specUniform) shared++;
      else mats.add(k);
    }
  } catch (e) { /* sign()/plain() need args; skip */ }
}
ok('all factory materials share the one specular uniform', mats.size === 0, 'checked ' + total + ', shared ' + shared + (mats.size ? ', missing: ' + [...mats].join(',') : ''));

const fails = checks.filter(c => !c[0]);
for (const [pass, name, extra] of checks) console.log((pass ? 'PASS  ' : 'FAIL  ') + name + (extra ? '  (' + extra + ')' : ''));
console.log(fails.length ? `\n${fails.length} shader check(s) FAILED` : '\nshader patch verified against three ' + THREE.REVISION);
process.exit(fails.length ? 1 : 0);
