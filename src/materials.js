import * as THREE from 'three';

// One shared uniform controls the size/intensity of ALL light reflections in the game.
// Default is deliberately extremely small ("отражения света совсем маленькие от всего").
export const specUniform = { value: 0.006 };
export const SPEC_TINY = 0.006;
export const SPEC_NORMAL = 1.0;

export function applyMicroSpecular(mat) {
  mat.envMapIntensity = 0;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSpecScale = specUniform;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      '#include <common>\nuniform float uSpecScale;'
    );
    // Force a razor-narrow specular lobe and attenuate its energy to a tiny pinpoint.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_physical_fragment>',
      `#include <lights_physical_fragment>
      material.roughness = clamp( material.roughness * 0.24, 0.05, 0.10 );
      material.specularColor *= uSpecScale;
      material.specularColorBlended *= uSpecScale;
      material.specularF90 *= uSpecScale;`
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      reflectedLight.directSpecular *= uSpecScale;
      reflectedLight.indirectSpecular *= 0.0;`
    );
  };
  mat.customProgramCacheKey = () => 'microspec-v2';
  return mat;
}

export function mat(opts = {}) {
  const m = new THREE.MeshStandardMaterial({
    roughness: 0.9,
    metalness: 0.0,
    envMapIntensity: 0,
    ...opts,
  });
  return applyMicroSpecular(m);
}

export function createMaterials(T) {
  const repeat = (tex, x, y) => {
    const t = tex.clone();
    t.needsUpdate = true;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(x, y);
    return t;
  };
  return {
    wall: (x = 1, y = 1) => mat({ map: repeat(T.wall, x, y), color: 0xffffff }),
    floor: (x = 1, y = 1) => mat({ map: repeat(T.floor, x, y) }),
    ceiling: (x = 1, y = 1) => mat({ map: repeat(T.ceiling, x, y) }),
    metal: (x = 1, y = 1) => mat({ map: repeat(T.metal, x, y), metalness: 0.35 }),
    hazard: (x = 1, y = 1) => mat({ map: repeat(T.hazard, x, y) }),
    grate: (x = 1, y = 1) => mat({ map: repeat(T.grate, x, y), metalness: 0.45 }),
    crate: () => mat({ map: T.crate }),
    hev: () => mat({ map: T.hev }),
    monitor: () => mat({ map: T.monitor, emissive: 0x0e3a1c, emissiveIntensity: 0.7 }),
    toxic: (x = 2, y = 2) => mat({ map: repeat(T.toxic, x, y), emissive: 0x163a16, emissiveIntensity: 0.45 }),
    portal: () => mat({ map: T.portal, emissive: 0x3a2070, emissiveIntensity: 0.9, side: THREE.DoubleSide }),
    crystal: () => mat({ map: T.crystal, emissive: 0x0f7a74, emissiveIntensity: 0.6, metalness: 0.1 }),
    blood: () => mat({ map: T.blood, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    scorch: () => mat({ map: T.scorch, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    sign: (title, sub, opts) => mat({ map: T.sign(title, sub, opts) }),
    plain: (color, opts = {}) => mat({ color, ...opts }),
    glass: () => mat({ color: 0x8fb4b0, transparent: true, opacity: 0.22, metalness: 0.1, side: THREE.DoubleSide }),
    light: (color = 0xfff4d6) => new THREE.MeshBasicMaterial({ color }),
  };
}
