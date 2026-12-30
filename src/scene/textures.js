import * as THREE from 'three';
import { BALL_SPECS, CLOTH_THEMES } from '../physics/constants.js';

/**
 * Photorealistic Procedural Textures for AAA Pool Hall, Cloth Themes, Pro Cues, AO & VFX
 */

const feltCache = new Map();
const cueCache = new Map();

export function createFeltTexture(themeId = 'tournament_teal') {
  if (feltCache.has(themeId)) return feltCache.get(themeId);
  const theme = CLOTH_THEMES[themeId] || CLOTH_THEMES.tournament_teal;

  const w = 1536;
  const h = 768;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Authentic Simonis 860 radial overhead lamp falloff
  const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, 50, w * 0.5, h * 0.5, w * 0.64);
  grad.addColorStop(0, theme.center);
  grad.addColorStop(0.52, theme.mid);
  grad.addColorStop(0.85, theme.edge);
  grad.addColorStop(1, theme.dark);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Fine directional worsted wool twill weave
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  for (let y = 0; y < h; y++) {
    const rowTwill = (y & 3) * 0.5;
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const diag = ((x + y) & 3) === 0 ? 2.1 : -1.0;
      const fineNoise = ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1) * 4.8 - 2.4;
      const d = diag + fineNoise + rowTwill * 0.3;
      data[idx] = Math.max(0, Math.min(255, data[idx] + d));
      data[idx + 1] = Math.max(0, Math.min(255, data[idx + 1] + d));
      data[idx + 2] = Math.max(0, Math.min(255, data[idx + 2] + d));
    }
  }
  ctx.putImageData(imgData, 0, 0);

  // Subtle chalk dust wear patina near break spot & rack foot spot
  const chalkPatches = [
    { x: w * 0.25, y: h * 0.5, r: 78, a: 0.036 },
    { x: w * 0.75, y: h * 0.5, r: 95, a: 0.044 },
    { x: w * 0.5, y: h * 0.5, r: 120, a: 0.018 },
  ];
  for (const cp of chalkPatches) {
    const cg = ctx.createRadialGradient(cp.x, cp.y, 4, cp.x, cp.y, cp.r);
    cg.addColorStop(0, `rgba(205, 240, 250, ${cp.a})`);
    cg.addColorStop(1, 'rgba(205, 240, 250, 0)');
    ctx.fillStyle = cg;
    ctx.fillRect(cp.x - cp.r, cp.y - cp.r, cp.r * 2, cp.r * 2);
  }

  // Deep realistic ambient occlusion right under cushion overhang
  const aoDepth = 42;
  const drawEdgeAO = (x0, y0, x1, y1, rx, ry, rw, rh) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, 'rgba(0, 6, 10, 0.58)');
    g.addColorStop(0.5, 'rgba(0, 6, 10, 0.18)');
    g.addColorStop(1, 'rgba(0, 6, 10, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(rx, ry, rw, rh);
  };
  drawEdgeAO(0, 0, 0, aoDepth, 0, 0, w, aoDepth);
  drawEdgeAO(0, h, 0, h - aoDepth, 0, h - aoDepth, w, aoDepth);
  drawEdgeAO(0, 0, aoDepth, 0, 0, 0, aoDepth, h);
  drawEdgeAO(w, 0, w - aoDepth, 0, w - aoDepth, 0, aoDepth, h);

  // Crisp Tailor's Chalk Head String (Baulk Line)
  ctx.strokeStyle = 'rgba(235, 248, 252, 0.26)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(w * 0.25, 18);
  ctx.lineTo(w * 0.25, h - 18);
  ctx.stroke();

  // Head Spot
  ctx.fillStyle = 'rgba(235, 248, 252, 0.36)';
  ctx.beginPath();
  ctx.arc(w * 0.25, h * 0.5, 4.5, 0, Math.PI * 2);
  ctx.fill();

  // Authentic Woven Black Foot-Spot Sticker
  ctx.fillStyle = 'rgba(14, 15, 18, 0.84)';
  ctx.beginPath();
  ctx.arc(w * 0.75, h * 0.5, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(244, 248, 246, 0.9)';
  ctx.beginPath();
  ctx.arc(w * 0.75, h * 0.5, 3.5, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 12;
  feltCache.set(themeId, tex);
  return tex;
}

export function createWoodTexture() {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#3d1f13';
  ctx.fillRect(0, 0, w, h);

  for (let y = 0; y < h; y++) {
    const wave = Math.sin(y * 0.06) * 9 + Math.sin(y * 0.019) * 22 + Math.cos(y * 0.14) * 3;
    const tone = Math.sin((y + wave) * 0.11) * 16 + Math.sin(y * 0.03) * 8;
    const r = Math.max(24, Math.min(120, 68 + tone));
    const g = Math.max(12, Math.min(64, 33 + tone * 0.52));
    const b = Math.max(7, Math.min(40, 19 + tone * 0.30));
    ctx.fillStyle = `rgb(${r | 0}, ${g | 0}, ${b | 0})`;
    ctx.fillRect(0, y, w, 1);
  }

  for (let i = 0; i < 95; i++) {
    const y0 = (i / 95) * h;
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(18, 7, 4, 0.32)' : 'rgba(110, 58, 30, 0.16)';
    ctx.lineWidth = i % 4 === 0 ? 2.2 : 1.1;
    ctx.beginPath();
    ctx.moveTo(0, y0);
    for (let x = 0; x <= w; x += 32) {
      ctx.lineTo(x, y0 + Math.sin(x * 0.012 + i * 0.7) * 7 + Math.cos(x * 0.03 - i) * 2.5);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Luxury Billiards Club Dark Oak Plank Floor Texture
 */
export function createParquetFloorTexture() {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#181310';
  ctx.fillRect(0, 0, w, h);

  const plankH = 64;
  for (let row = 0; row < h / plankH; row++) {
    const y = row * plankH;
    const offset = (row % 2) * 128;
    for (let col = -1; col < 3; col++) {
      const x = col * 256 + offset;
      const shade = ((row * 17 + col * 31) & 7) * 2.5;
      ctx.fillStyle = `rgb(${26 + shade | 0}, ${20 + shade * 0.75 | 0}, ${16 + shade * 0.55 | 0})`;
      ctx.fillRect(x + 1, y + 1, 254, plankH - 2);

      // Subtle wood grain lines
      ctx.strokeStyle = 'rgba(0,0,0,0.22)';
      ctx.lineWidth = 1;
      for (let g = 8; g < plankH; g += 9) {
        ctx.beginPath();
        ctx.moveTo(x + 2, y + g);
        ctx.lineTo(x + 254, y + g + Math.sin(row + g) * 2);
        ctx.stroke();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.anisotropy = 4;
  return tex;
}

/**
 * Radial Contact Ambient-Occlusion Disk Texture (grounds every ball cleanly onto the felt!)
 */
export function createBallShadowTexture() {
  const s = 128;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d');

  const g = ctx.createRadialGradient(s / 2, s / 2, 2, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
  g.addColorStop(0.45, 'rgba(0, 0, 0, 0.42)');
  g.addColorStop(0.75, 'rgba(0, 0, 0, 0.12)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);

  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

/**
 * Soft Chalk Dust Particle Texture
 */
export function createChalkParticleTexture() {
  const s = 64;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(s / 2, s / 2, 1, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(130, 198, 255, 0.95)');
  g.addColorStop(0.45, 'rgba(92, 168, 238, 0.45)');
  g.addColorStop(1, 'rgba(92, 168, 238, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  return new THREE.CanvasTexture(canvas);
}

/**
 * Handcrafted Pro Cue Stick Texture — Supports 3 Iconic Pro Cue Styles!
 */
export function createProCueTexture(styleId = 'ebony_turquoise') {
  if (cueCache.has(styleId)) return cueCache.get(styleId);

  const w = 512;
  const h = 2048;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const L = 1.47;
  const toY = (meters) => Math.round((meters / L) * h);

  // 1. Tip (0 .. 0.0085m): Layered Kamui leather + Master blue chalk crown
  const yTipEnd = toY(0.0085);
  ctx.fillStyle = '#3b2416';
  ctx.fillRect(0, 0, w, yTipEnd);
  ctx.fillStyle = '#523421';
  ctx.fillRect(0, Math.round(yTipEnd * 0.45), w, 2);
  ctx.fillRect(0, Math.round(yTipEnd * 0.72), w, 2);
  const tipChalk = ctx.createLinearGradient(0, 0, 0, yTipEnd * 0.68);
  tipChalk.addColorStop(0, '#2a6bb5');
  tipChalk.addColorStop(0.65, '#3b7dc7');
  tipChalk.addColorStop(1, 'rgba(59, 125, 199, 0)');
  ctx.fillStyle = tipChalk;
  ctx.fillRect(0, 0, w, yTipEnd);

  const yPadEnd = toY(0.0108);
  const yFerruleEnd = toY(0.027);
  const yJointStart = toY(0.735);
  const yJointEnd = toY(0.772);
  const yWrapStart = toY(1.005);
  const yWrapEnd = toY(1.325);
  const yButtCapStart = toY(1.430);
  const yBumperStart = toY(1.454);

  if (styleId === 'carbon_pro') {
    // === PREDATOR REVO STYLE CARBON FIBER PRO CUE ===
    // Signature red vault plate + short white sighting ferrule
    ctx.fillStyle = '#d92626';
    ctx.fillRect(0, yTipEnd, w, yPadEnd - yTipEnd + 3);
    ctx.fillStyle = '#f5f6f8';
    ctx.fillRect(0, yPadEnd + 3, w, toY(0.0165) - (yPadEnd + 3));

    // Matte woven aerospace carbon-fiber shaft
    ctx.fillStyle = '#181b20';
    ctx.fillRect(0, toY(0.0165), w, yJointStart - toY(0.0165));
    for (let y = toY(0.0165); y < yJointStart; y += 6) {
      for (let x = ((y % 12) === 0 ? 0 : 6); x < w; x += 12) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
        ctx.fillRect(x, y, 6, 3);
      }
    }
    // Faint blue chalk trace near front 6cm of carbon shaft
    const cPatina = ctx.createLinearGradient(0, toY(0.0165), 0, toY(0.09));
    cPatina.addColorStop(0, 'rgba(65, 130, 200, 0.16)');
    cPatina.addColorStop(1, 'rgba(65, 130, 200, 0)');
    ctx.fillStyle = cPatina;
    ctx.fillRect(0, toY(0.0165), w, toY(0.09) - toY(0.0165));

    // Titanium dark chrome joint collar with cyan/silver tech rings
    ctx.fillStyle = '#111419';
    ctx.fillRect(0, yJointStart, w, yJointEnd - yJointStart);
    ctx.fillStyle = '#8b96a6';
    ctx.fillRect(0, toY(0.744), w, toY(0.762) - toY(0.744));
    ctx.fillStyle = '#22d39c';
    ctx.fillRect(0, toY(0.739), w, 4);
    ctx.fillRect(0, toY(0.766), w, 4);

    // Sleek stealth matte-black forearm with angular metallic silver & emerald racing stripes
    ctx.fillStyle = '#12151a';
    ctx.fillRect(0, yJointEnd, w, yWrapStart - yJointEnd);
    for (let i = 0; i < 4; i++) {
      const cx = (i + 0.5) * (w / 4);
      ctx.fillStyle = '#22d39c';
      ctx.beginPath();
      ctx.moveTo(cx - 18, yWrapStart);
      ctx.lineTo(cx, toY(0.81));
      ctx.lineTo(cx + 18, yWrapStart);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#202630';
      ctx.beginPath();
      ctx.moveTo(cx - 11, yWrapStart);
      ctx.lineTo(cx, toY(0.83));
      ctx.lineTo(cx + 11, yWrapStart);
      ctx.closePath();
      ctx.fill();
    }

    // Perforated sport-rubber pro wrap
    ctx.fillStyle = '#14161a';
    ctx.fillRect(0, yWrapStart, w, yWrapEnd - yWrapStart);
    for (let y = yWrapStart; y < yWrapEnd; y += 6) {
      for (let x = (y % 12 === 0 ? 0 : 5); x < w; x += 10) {
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fillRect(x, y, 2, 2);
      }
    }

    // Stealth carbon butt sleeve + emerald rings + dark titanium butt cap
    ctx.fillStyle = '#101318';
    ctx.fillRect(0, yWrapEnd, w, yButtCapStart - yWrapEnd);
    ctx.fillStyle = '#22d39c';
    ctx.fillRect(0, yWrapEnd + 3, w, 5);
    ctx.fillRect(0, yButtCapStart - 8, w, 5);
    ctx.fillStyle = '#2a303b';
    ctx.fillRect(0, yButtCapStart, w, yBumperStart - yButtCapStart);
    ctx.fillStyle = '#0e0f12';
    ctx.fillRect(0, yBumperStart, w, h - yBumperStart);
  } else if (styleId === 'rosewood_vintage') {
    // === VINTAGE COCOBOLO / ROSEWOOD & GOLD HANDCRAFTED CUE ===
    ctx.fillStyle = '#181412';
    ctx.fillRect(0, yTipEnd, w, yPadEnd - yTipEnd);
    ctx.fillStyle = '#f4efe3';
    ctx.fillRect(0, yPadEnd, w, yFerruleEnd - yPadEnd);

    // Warm aged honey-maple shaft
    const sGrad = ctx.createLinearGradient(0, yFerruleEnd, 0, yJointStart);
    sGrad.addColorStop(0, '#ecd29f');
    sGrad.addColorStop(1, '#d4a864');
    ctx.fillStyle = sGrad;
    ctx.fillRect(0, yFerruleEnd, w, yJointStart - yFerruleEnd);
    for (let x = 0; x < w; x += 4) {
      ctx.fillStyle = x % 8 === 0 ? 'rgba(130, 80, 32, 0.1)' : 'rgba(255, 240, 200, 0.07)';
      ctx.fillRect(x, yFerruleEnd, 2, yJointStart - yFerruleEnd);
    }

    // Polished brass joint collar
    ctx.fillStyle = '#26140c';
    ctx.fillRect(0, yJointStart, w, yJointEnd - yJointStart);
    ctx.fillStyle = '#d4af5a';
    ctx.fillRect(0, toY(0.742), w, toY(0.764) - toY(0.742));

    // Rich crimson cocobolo / rosewood forearm with golden spliced veneers
    ctx.fillStyle = '#5e1f14';
    ctx.fillRect(0, yJointEnd, w, yWrapStart - yJointEnd);
    for (let y = yJointEnd; y < yWrapStart; y += 4) {
      ctx.fillStyle = y % 8 === 0 ? 'rgba(25, 6, 3, 0.25)' : 'rgba(160, 72, 35, 0.12)';
      ctx.fillRect(0, y, w, 2);
    }
    const slotW = w / 4;
    for (let i = 0; i < 4; i++) {
      const cx = (i + 0.5) * slotW;
      ctx.fillStyle = '#d4af5a';
      ctx.beginPath();
      ctx.moveTo(cx - slotW * 0.36, yWrapStart);
      ctx.lineTo(cx, toY(0.81));
      ctx.lineTo(cx + slotW * 0.36, yWrapStart);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#2e0e09';
      ctx.beginPath();
      ctx.moveTo(cx - slotW * 0.26, yWrapStart);
      ctx.lineTo(cx, toY(0.835));
      ctx.lineTo(cx + slotW * 0.26, yWrapStart);
      ctx.closePath();
      ctx.fill();
    }

    // Chestnut pebbled leather grip wrap
    ctx.fillStyle = '#331a10';
    ctx.fillRect(0, yWrapStart, w, yWrapEnd - yWrapStart);
    for (let y = yWrapStart; y < yWrapEnd; y += 3) {
      ctx.fillStyle = y % 6 === 0 ? 'rgba(255, 200, 150, 0.06)' : 'rgba(0,0,0,0.22)';
      ctx.fillRect(0, y, w, 1.5);
    }

    // Rosewood butt sleeve + gold inlays + cream cap
    ctx.fillStyle = '#4a170e';
    ctx.fillRect(0, yWrapEnd, w, yButtCapStart - yWrapEnd);
    ctx.fillStyle = '#d4af5a';
    ctx.fillRect(0, yWrapEnd + 2, w, 5);
    ctx.fillRect(0, yButtCapStart - 7, w, 5);
    ctx.fillStyle = '#f3ebd8';
    ctx.fillRect(0, yButtCapStart, w, yBumperStart - yButtCapStart);
    ctx.fillStyle = '#141212';
    ctx.fillRect(0, yBumperStart, w, h - yBumperStart);
  } else {
    // === CLASSIC EBONY & TURQUOISE 4-POINT HANDCRAFTED CUE ===
    ctx.fillStyle = '#151517';
    ctx.fillRect(0, yTipEnd, w, yPadEnd - yTipEnd);
    ctx.fillStyle = '#f3efe6';
    ctx.fillRect(0, yPadEnd, w, yFerruleEnd - yPadEnd);

    const shaftGrad = ctx.createLinearGradient(0, yFerruleEnd, 0, yJointStart);
    shaftGrad.addColorStop(0, '#e9d4ad');
    shaftGrad.addColorStop(0.5, '#e2c593');
    shaftGrad.addColorStop(1, '#d8b47c');
    ctx.fillStyle = shaftGrad;
    ctx.fillRect(0, yFerruleEnd, w, yJointStart - yFerruleEnd);

    for (let x = 0; x < w; x += 4) {
      const shade = Math.sin(x * 0.17) * 10 + Math.cos(x * 0.43) * 6;
      ctx.fillStyle = shade > 0 ? 'rgba(145, 98, 48, 0.09)' : 'rgba(255, 244, 218, 0.08)';
      ctx.fillRect(x, yFerruleEnd, 2, yJointStart - yFerruleEnd);
    }

    const yPatinaEnd = toY(0.14);
    const patinaGrad = ctx.createLinearGradient(0, yFerruleEnd, 0, yPatinaEnd);
    patinaGrad.addColorStop(0, 'rgba(72, 130, 185, 0.24)');
    patinaGrad.addColorStop(0.45, 'rgba(72, 130, 185, 0.08)');
    patinaGrad.addColorStop(1, 'rgba(72, 130, 185, 0)');
    ctx.fillStyle = patinaGrad;
    ctx.fillRect(0, yFerruleEnd, w, yPatinaEnd - yFerruleEnd);

    ctx.fillStyle = '#141518';
    ctx.fillRect(0, yJointStart, w, yJointEnd - yJointStart);
    ctx.fillStyle = '#cdd3db';
    ctx.fillRect(0, toY(0.744), w, toY(0.763) - toY(0.744));
    ctx.fillStyle = '#e8ecf0';
    ctx.fillRect(0, toY(0.737), w, 3);
    ctx.fillRect(0, toY(0.768), w, 3);
    ctx.fillStyle = '#d4af5a';
    for (let x = 0; x < w; x += 24) {
      ctx.fillRect(x, toY(0.740), 12, 4);
      ctx.fillRect(x, toY(0.765), 12, 4);
    }

    const forearmGrad = ctx.createLinearGradient(0, yJointEnd, 0, yWrapStart);
    forearmGrad.addColorStop(0, '#c89250');
    forearmGrad.addColorStop(0.5, '#b87d3d');
    forearmGrad.addColorStop(1, '#9f662e');
    ctx.fillStyle = forearmGrad;
    ctx.fillRect(0, yJointEnd, w, yWrapStart - yJointEnd);

    for (let y = yJointEnd; y < yWrapStart; y += 5) {
      const alpha = 0.05 + 0.05 * Math.sin(y * 0.28);
      ctx.fillStyle = `rgba(60, 28, 8, ${alpha.toFixed(3)})`;
      ctx.fillRect(0, y, w, 3);
    }

    const slotW = w / 4;
    const ptBaseY = yWrapStart + 4;
    const ptTipY = toY(0.805);
    for (let i = 0; i < 4; i++) {
      const cx = (i + 0.5) * slotW;
      ctx.fillStyle = '#111214';
      ctx.beginPath();
      ctx.moveTo(cx - slotW * 0.44, ptBaseY);
      ctx.lineTo(cx, ptTipY - 10);
      ctx.lineTo(cx + slotW * 0.44, ptBaseY);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#22b8a0';
      ctx.beginPath();
      ctx.moveTo(cx - slotW * 0.37, ptBaseY);
      ctx.lineTo(cx, ptTipY + 6);
      ctx.lineTo(cx + slotW * 0.37, ptBaseY);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#f2ead8';
      ctx.beginPath();
      ctx.moveTo(cx - slotW * 0.31, ptBaseY);
      ctx.lineTo(cx, ptTipY + 20);
      ctx.lineTo(cx + slotW * 0.31, ptBaseY);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#161414';
      ctx.beginPath();
      ctx.moveTo(cx - slotW * 0.25, ptBaseY);
      ctx.lineTo(cx, ptTipY + 34);
      ctx.lineTo(cx + slotW * 0.25, ptBaseY);
      ctx.closePath();
      ctx.fill();

      const dy = (ptBaseY + ptTipY + 60) * 0.52;
      ctx.fillStyle = '#f5efe0';
      ctx.beginPath();
      ctx.moveTo(cx, dy - 18);
      ctx.lineTo(cx + 8, dy);
      ctx.lineTo(cx, dy + 18);
      ctx.lineTo(cx - 8, dy);
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = '#17171a';
    ctx.fillRect(0, yWrapStart, w, yWrapEnd - yWrapStart);
    for (let y = yWrapStart; y < yWrapEnd; y += 2) {
      ctx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.35)';
      ctx.fillRect(0, y, w, 1);
      for (let x = (y * 37) % 29; x < w; x += 29) {
        if ((x * 13 + y * 7) % 5 === 0) {
          ctx.fillStyle = 'rgba(218, 222, 228, 0.36)';
          ctx.fillRect(x, y, 5, 1.5);
        }
      }
    }

    ctx.fillStyle = '#141213';
    ctx.fillRect(0, yWrapEnd, w, yButtCapStart - yWrapEnd);
    ctx.fillStyle = '#e6ebf0';
    ctx.fillRect(0, yWrapEnd + 2, w, 4);
    ctx.fillRect(0, yButtCapStart - 6, w, 4);
    ctx.fillStyle = '#d4af5a';
    for (let x = 0; x < w; x += 24) {
      ctx.fillRect(x, yWrapEnd + 8, 12, 4);
      ctx.fillRect(x, yButtCapStart - 12, 12, 4);
    }
    const bMidY = (yWrapEnd + yButtCapStart) * 0.5;
    for (let i = 0; i < 4; i++) {
      const cx = (i + 0.5) * (w / 4);
      ctx.fillStyle = '#f4eee0';
      ctx.beginPath();
      ctx.moveTo(cx, bMidY - 26);
      ctx.lineTo(cx + 14, bMidY);
      ctx.lineTo(cx, bMidY + 26);
      ctx.lineTo(cx - 14, bMidY);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#22b8a0';
      ctx.beginPath();
      ctx.moveTo(cx, bMidY - 12);
      ctx.lineTo(cx + 6, bMidY);
      ctx.lineTo(cx, bMidY + 12);
      ctx.lineTo(cx - 6, bMidY);
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = '#f2ede0';
    ctx.fillRect(0, yButtCapStart, w, yBumperStart - yButtCapStart);
    ctx.fillStyle = '#141517';
    ctx.fillRect(0, yBumperStart, w, h - yBumperStart);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  cueCache.set(styleId, tex);
  return tex;
}

export function createNameplateTexture() {
  const w = 512;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#c7ccd4');
  g.addColorStop(0.5, '#eef1f5');
  g.addColorStop(1, '#9ea5b0');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#3c424c';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  ctx.fillStyle = '#1d222b';
  ctx.font = 'bold 34px "Georgia", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('REALPOOL  ·  PRO IX', w * 0.5, h * 0.52);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createBallTexture(ballId) {
  const spec = BALL_SPECS[ballId];
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ballId === 0) {
    ctx.fillStyle = '#f7f4ea';
    ctx.fillRect(0, 0, w, h);

    const spots = [
      { u: 0.125, v: 0.5, rx: 13, ry: 13 },
      { u: 0.375, v: 0.5, rx: 13, ry: 13 },
      { u: 0.625, v: 0.5, rx: 13, ry: 13 },
      { u: 0.875, v: 0.5, rx: 13, ry: 13 },
    ];
    ctx.fillStyle = '#cc2020';
    for (const s of spots) {
      ctx.beginPath();
      ctx.ellipse(s.u * w, s.v * h, s.rx, s.ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillRect(0, 0, w, 14);
    ctx.fillRect(0, h - 14, w, 14);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  if (spec.stripe) {
    ctx.fillStyle = '#f6f2e5';
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = spec.color;
    ctx.fillRect(0, h * 0.23, w, h * 0.54);

    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(0, h * 0.23, w, 2);
    ctx.fillRect(0, h * 0.77 - 2, w, 2);
  } else {
    ctx.fillStyle = spec.color;
    ctx.fillRect(0, 0, w, h);
  }

  const centers = [w * 0.25, w * 0.75];
  for (const cx of centers) {
    const cy = h * 0.5;
    ctx.fillStyle = '#f8f5ec';
    ctx.beginPath();
    ctx.arc(cx, cy, 36, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#111318';
    ctx.font = 'bold 42px "Segoe UI", system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(ballId), cx, cy + 2);

    if (ballId === 6 || ballId === 9) {
      ctx.fillRect(cx - 11, cy + 20, 22, 3.5);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createPoolHallEnvMap(renderer, bounceColor = '#0f6148') {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#0c1117');

  const lightMat = new THREE.MeshBasicMaterial({ color: '#fff7e6', side: THREE.DoubleSide });
  for (const x of [-1.45, 0, 1.45]) {
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.9), lightMat);
    panel.position.set(x, 4.0, 0);
    panel.rotation.x = Math.PI / 2;
    envScene.add(panel);
  }

  const wallLightMat = new THREE.MeshBasicMaterial({ color: '#6b492b', side: THREE.DoubleSide });
  for (const angle of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.4), wallLightMat);
    wall.position.set(Math.cos(angle) * 6, 1.4, Math.sin(angle) * 6);
    wall.lookAt(0, 0, 0);
    envScene.add(wall);
  }

  const feltBounce = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 3),
    new THREE.MeshBasicMaterial({ color: bounceColor, side: THREE.DoubleSide })
  );
  feltBounce.position.set(0, -2, 0);
  feltBounce.rotation.x = -Math.PI / 2;
  envScene.add(feltBounce);

  const envRT = pmrem.fromScene(envScene, 0.03);
  pmrem.dispose();
  return envRT.texture;
}
