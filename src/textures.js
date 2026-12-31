import * as THREE from 'three';

// Deterministic pseudo-random for repeatable procedural textures
export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function canvas(w = 256, h = 256) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

function finish(c, repeatX = 1, repeatY = 1, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function noiseOverlay(ctx, w, h, amount, seed) {
  const r = rng(seed);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * amount;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);
}

function stains(ctx, w, h, count, seed, color = 'rgba(22,20,16,0.18)') {
  const r = rng(seed);
  for (let i = 0; i < count; i++) {
    const x = r() * w, y = r() * h, rad = 6 + r() * 34;
    const g = ctx.createRadialGradient(x, y, 1, x, y, rad);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
  }
}

function rivets(ctx, w, h, step = 32) {
  for (let x = step / 2; x < w; x += step) {
    for (let y = step / 2; y < h; y += step) {
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath(); ctx.arc(x + 1, y + 1, 2.2, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(190,190,180,0.32)';
      ctx.beginPath(); ctx.arc(x, y, 1.6, 0, 7); ctx.fill();
    }
  }
}

export function makeTextures() {
  const T = {};

  // 1. Concrete wall with panel seams, lower wainscot band and grime
  {
    const [c, ctx] = canvas(512, 512);
    ctx.fillStyle = '#87867c'; ctx.fillRect(0, 0, 512, 512);
    stains(ctx, 512, 512, 65, 11);
    // panel seams
    ctx.strokeStyle = 'rgba(30,30,26,0.45)'; ctx.lineWidth = 3;
    for (let x = 0; x <= 512; x += 128) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 512); ctx.stroke(); }
    for (let y = 0; y <= 512; y += 128) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(512, y); ctx.stroke(); }
    // lower dark band
    ctx.fillStyle = 'rgba(44,52,50,0.55)'; ctx.fillRect(0, 340, 512, 172);
    ctx.fillStyle = 'rgba(212,166,44,0.62)'; ctx.fillRect(0, 334, 512, 8);
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(0, 342, 512, 3);
    rivets(ctx, 512, 512, 64);
    noiseOverlay(ctx, 512, 512, 20, 12);
    T.wall = finish(c, 1, 1);
  }

  // 2. Dirty industrial floor tiles
  {
    const [c, ctx] = canvas(512, 512);
    ctx.fillStyle = '#5c5d57'; ctx.fillRect(0, 0, 512, 512);
    const r = rng(21);
    for (let x = 0; x < 512; x += 64) {
      for (let y = 0; y < 512; y += 64) {
        const v = 82 + Math.floor(r() * 18);
        ctx.fillStyle = `rgb(${v},${v + 1},${v - 4})`;
        ctx.fillRect(x + 2, y + 2, 60, 60);
        ctx.strokeStyle = 'rgba(20,20,18,0.5)'; ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, y + 1, 62, 62);
        // corner bolts
        ctx.fillStyle = 'rgba(24,24,22,0.55)';
        for (const [dx, dy] of [[8,8],[56,8],[8,56],[56,56]]) {
          ctx.beginPath(); ctx.arc(x + dx, y + dy, 1.5, 0, 7); ctx.fill();
        }
      }
    }
    stains(ctx, 512, 512, 40, 22, 'rgba(28,24,18,0.22)');
    noiseOverlay(ctx, 512, 512, 22, 23);
    T.floor = finish(c, 1, 1);
  }

  // 3. Metal panel / wall trim
  {
    const [c, ctx] = canvas(256, 256);
    ctx.fillStyle = '#5f6665'; ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(20,24,24,0.5)'; ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, 252, 252);
    ctx.beginPath(); ctx.moveTo(0, 128); ctx.lineTo(256, 128); ctx.stroke();
    rivets(ctx, 256, 256, 32);
    stains(ctx, 256, 256, 22, 31, 'rgba(60,38,20,0.25)');
    noiseOverlay(ctx, 256, 256, 16, 32);
    T.metal = finish(c, 1, 1);
  }

  // 4. Hazard stripes
  {
    const [c, ctx] = canvas(256, 256);
    ctx.fillStyle = '#d8a52a'; ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#1b1b18';
    for (let i = -256; i < 512; i += 64) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 32, 0);
      ctx.lineTo(i + 32 + 256, 256); ctx.lineTo(i + 256, 256); ctx.fill();
    }
    stains(ctx, 256, 256, 20, 41, 'rgba(20,18,14,0.35)');
    noiseOverlay(ctx, 256, 256, 18, 42);
    T.hazard = finish(c, 1, 1);
  }

  // 5. Ceiling tiles
  {
    const [c, ctx] = canvas(256, 256);
    ctx.fillStyle = '#9a9a90'; ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#444640'; ctx.lineWidth = 5;
    ctx.strokeRect(2, 2, 252, 252);
    ctx.beginPath(); ctx.moveTo(128, 0); ctx.lineTo(128, 256); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, 128); ctx.lineTo(256, 128); ctx.stroke();
    stains(ctx, 256, 256, 28, 51, 'rgba(48,40,28,0.28)');
    noiseOverlay(ctx, 256, 256, 24, 52);
    T.ceiling = finish(c, 1, 1);
  }

  // 6. Metal grating
  {
    const [c, ctx] = canvas(128, 128);
    ctx.fillStyle = '#252a28'; ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#69716c';
    for (let i = 0; i < 128; i += 16) {
      ctx.fillRect(i, 0, 5, 128);
      ctx.fillRect(0, i, 128, 5);
    }
    ctx.fillStyle = '#3d4440';
    for (let i = 0; i < 128; i += 16) { ctx.fillRect(i + 5, 0, 1, 128); ctx.fillRect(0, i + 5, 128, 1); }
    noiseOverlay(ctx, 128, 128, 14, 61);
    T.grate = finish(c, 1, 1);
  }

  // 7. HEV orange suit fabric
  {
    const [c, ctx] = canvas(256, 256);
    ctx.fillStyle = '#d46a1c'; ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#222628';
    ctx.fillRect(0, 96, 256, 24); ctx.fillRect(0, 190, 256, 18);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    for (let x = 0; x < 256; x += 8) ctx.fillRect(x, 0, 2, 256);
    noiseOverlay(ctx, 256, 256, 12, 71);
    T.hev = finish(c, 1, 1);
  }

  // 8. Monitor screen
  {
    const [c, ctx] = canvas(256, 192);
    ctx.fillStyle = '#071a10'; ctx.fillRect(0, 0, 256, 192);
    ctx.strokeStyle = '#39d070'; ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = 0; x < 256; x += 2) {
      const y = 96 + Math.sin(x * 0.08) * 30 + Math.sin(x * 0.21) * 11;
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.font = 'bold 12px monospace'; ctx.fillStyle = '#5ef0a0';
    ctx.fillText('ANTI-MASS SPECTROMETER', 12, 20);
    ctx.fillText('STABILITY: 98.4%', 12, 176);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    for (let y = 0; y < 192; y += 3) ctx.fillRect(0, y, 256, 1);
    T.monitor = finish(c, 1, 1);
  }

  // 9. Toxic water / radioactive pool
  {
    const [c, ctx] = canvas(256, 256);
    ctx.fillStyle = '#2a5c32'; ctx.fillRect(0, 0, 256, 256);
    const r = rng(91);
    for (let i = 0; i < 60; i++) {
      const x = r() * 256, y = r() * 256, rad = 10 + r() * 40;
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, 'rgba(135,215,70,0.16)');
      g.addColorStop(1, 'rgba(135,215,70,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rad, 0, 7); ctx.fill();
    }
    noiseOverlay(ctx, 256, 256, 14, 92);
    T.toxic = finish(c, 2, 2);
  }

  // 10. Resonance portal swirl
  {
    const [c, ctx] = canvas(512, 512);
    ctx.fillStyle = '#080514'; ctx.fillRect(0, 0, 512, 512);
    const g = ctx.createRadialGradient(256, 256, 10, 256, 256, 256);
    g.addColorStop(0, '#f0e6ff');
    g.addColorStop(0.16, '#a46cff');
    g.addColorStop(0.42, '#3b2a8c');
    g.addColorStop(0.72, '#151038');
    g.addColorStop(1, '#06040e');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 512);
    const r = rng(101);
    for (let i = 0; i < 90; i++) {
      ctx.strokeStyle = r() > 0.5 ? 'rgba(180,140,255,0.22)' : 'rgba(80,220,255,0.2)';
      ctx.lineWidth = 1 + r() * 3;
      ctx.beginPath();
      const a0 = r() * Math.PI * 2, rad = 20 + r() * 210;
      ctx.arc(256, 256, rad, a0, a0 + 0.5 + r() * 1.8);
      ctx.stroke();
    }
    T.portal = finish(c, 1, 1);
  }

  // 11. Blood splatter (transparent)
  {
    const [c, ctx] = canvas(256, 256);
    const r = rng(111);
    for (let i = 0; i < 34; i++) {
      const x = 128 + (r() - 0.5) * 150, y = 128 + (r() - 0.5) * 150;
      const rad = 3 + r() * 22;
      const g = ctx.createRadialGradient(x, y, 1, x, y, rad);
      g.addColorStop(0, 'rgba(90,8,6,0.85)');
      g.addColorStop(0.7, 'rgba(70,6,4,0.6)');
      g.addColorStop(1, 'rgba(60,4,4,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rad, 0, 7); ctx.fill();
    }
    T.blood = finish(c, 1, 1);
  }

  // 12. Scorch mark (transparent)
  {
    const [c, ctx] = canvas(256, 256);
    const g = ctx.createRadialGradient(128, 128, 4, 128, 128, 120);
    g.addColorStop(0, 'rgba(8,7,6,0.9)');
    g.addColorStop(0.5, 'rgba(20,16,12,0.55)');
    g.addColorStop(1, 'rgba(20,16,12,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
    T.scorch = finish(c, 1, 1);
  }

  // 13. Crate wood/metal with stencil
  {
    const [c, ctx] = canvas(256, 256);
    ctx.fillStyle = '#6d6247'; ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#3c3626'; ctx.lineWidth = 12; ctx.strokeRect(6, 6, 244, 244);
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(14, 14); ctx.lineTo(242, 242); ctx.moveTo(242, 14); ctx.lineTo(14, 242); ctx.stroke();
    ctx.fillStyle = '#d6caa6'; ctx.font = 'bold 26px monospace';
    ctx.fillText('BM-07', 76, 132);
    ctx.font = '12px monospace'; ctx.fillText('ANOMALOUS MATERIALS', 55, 154);
    noiseOverlay(ctx, 256, 256, 20, 121);
    T.crate = finish(c, 1, 1);
  }

  // 14. Xen crystal
  {
    const [c, ctx] = canvas(128, 128);
    ctx.fillStyle = '#4ad9d0'; ctx.fillRect(0, 0, 128, 128);
    const r = rng(131);
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = r() > 0.5 ? 'rgba(200,255,250,0.35)' : 'rgba(10,80,100,0.35)';
      ctx.beginPath(); ctx.moveTo(r()*128, r()*128); ctx.lineTo(r()*128, r()*128); ctx.lineTo(r()*128, r()*128); ctx.fill();
    }
    T.crystal = finish(c, 1, 1);
  }

  // 15. Generic sign generator
  T.sign = (title, sub = '', opts = {}) => {
    const [c, ctx] = canvas(512, 160);
    ctx.fillStyle = opts.bg || '#1c2220'; ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = opts.border || '#d8a52a'; ctx.lineWidth = 6; ctx.strokeRect(5, 5, 502, 150);
    ctx.fillStyle = opts.fg || '#f0e3bc';
    ctx.font = `bold ${opts.size || 40}px monospace`;
    ctx.textAlign = 'center'; ctx.fillText(title, 256, sub ? 78 : 98);
    if (sub) {
      ctx.font = 'bold 20px monospace'; ctx.fillStyle = opts.subColor || '#e0a830';
      ctx.fillText(sub, 256, 124);
    }
    if (opts.lambda) {
      ctx.fillStyle = '#e0a830'; ctx.font = 'bold 44px Georgia';
      ctx.fillText('λ', 44, 62);
    }
    noiseOverlay(ctx, 512, 160, 12, 141);
    return finish(c, 1, 1);
  };

  // Decal helper (reuse textures with alpha)
  T.white = finish((() => { const [c, ctx] = canvas(4, 4); ctx.fillStyle = '#fff'; ctx.fillRect(0,0,4,4); return c; })(), 1, 1);

  return T;
}
