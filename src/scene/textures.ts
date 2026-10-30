// Canvas-drawn textures: breadboard face, Photon 2 silkscreen, module label.
import * as THREE from 'three';
import { BB, colX, railX, ROW_Z, RAIL_Z, BOARD } from './layout';
import { PINS } from '../sim/board';

const cache = new Map<string, THREE.Texture>();

function make(key: string, w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.Texture {
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  draw(ctx);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  cache.set(key, tex);
  return tex;
}

const MONO = '"IBM Plex Mono", ui-monospace, monospace';
const COND = '"IBM Plex Sans Condensed", "Arial Narrow", sans-serif';

export function breadboardTexture(): THREE.Texture {
  const S = 64; // px per unit
  const W = Math.round((BB.x1 - BB.x0) * S);
  const H = Math.round((BB.z1 - BB.z0) * S);
  return make('bb', W, H, (ctx) => {
    const X = (x: number) => (x - BB.x0) * S;
    const Z = (z: number) => (z - BB.z0) * S;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#f6f5f1');
    g.addColorStop(1, '#eeece6');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // center channel
    ctx.fillStyle = '#dcd9d1';
    ctx.fillRect(0, Z(-0.55), W, 1.1 * S);
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    ctx.fillRect(0, Z(-0.55), W, 0.12 * S);
    // rail grooves
    ctx.strokeStyle = 'rgba(0,0,0,0.10)';
    ctx.lineWidth = 3;
    for (const z of [-7.2, 7.25]) {
      ctx.beginPath();
      ctx.moveTo(0, Z(z));
      ctx.lineTo(W, Z(z));
      ctx.stroke();
    }
    // rail stripes
    const stripe = (z: number, color: string) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 0.11 * S;
      ctx.beginPath();
      ctx.moveTo(X(-15.6), Z(z));
      ctx.lineTo(X(15.6), Z(z));
      ctx.stroke();
    };
    stripe(-10.05, '#2f63c9');
    stripe(-7.9, '#d23a33');
    stripe(8.0, '#2f63c9');
    stripe(10.1, '#d23a33');
    ctx.font = `600 ${0.62 * S}px ${COND}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const [z, sign, color] of [[-9.5, '−', '#2f63c9'], [-8.45, '+', '#d23a33'], [8.55, '−', '#2f63c9'], [9.55, '+', '#d23a33']] as const) {
      ctx.fillStyle = color;
      ctx.fillText(sign, X(-15.55), Z(z));
      ctx.fillText(sign, X(15.55), Z(z));
    }
    const hole = (x: number, z: number) => {
      const r = 0.3 * S;
      ctx.fillStyle = '#d9d6ce';
      ctx.beginPath();
      ctx.arc(X(x), Z(z), r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#34363a';
      const s = 0.36 * S;
      ctx.fillRect(X(x) - s / 2, Z(z) - s / 2, s, s);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(X(x) - s / 2, Z(z) + s / 2 - 2, s, 2);
    };
    for (let c = 1; c <= 30; c++) for (const row of Object.keys(ROW_Z)) hole(colX(c), ROW_Z[row]);
    for (let k = 1; k <= 25; k++) for (const rz of Object.values(RAIL_Z)) hole(railX(k), rz);
    // labels
    ctx.fillStyle = '#a3a097';
    ctx.font = `500 ${0.55 * S}px ${COND}`;
    for (const c of [1, 5, 10, 15, 20, 25, 30]) {
      ctx.fillText(String(c), X(colX(c)), Z(-6.6));
      ctx.fillText(String(c), X(colX(c)), Z(6.65));
    }
    for (const row of Object.keys(ROW_Z)) {
      ctx.fillText(row, X(-15.55), Z(ROW_Z[row]));
      ctx.fillText(row, X(15.55), Z(ROW_Z[row]));
    }
  });
}

/** PCB top silkscreen. Texture u runs along the board length (USB end = u 0), v from the 12-pin edge. */
export function photonTexture(): THREE.Texture {
  const S = 96;
  const W = BOARD.len * S;
  const H = BOARD.wid * S;
  return make('photon', W, H, (ctx) => {
    // local coords: x in [-10, 10] (USB at -10), z in [-4.5, 4.5] (12-pin header at -4)
    const X = (x: number) => (x + 10) * S;
    const Z = (z: number) => (z + 4.5) * S;
    ctx.fillStyle = '#17191c';
    ctx.fillRect(0, 0, W, H);
    // faint copper traces
    ctx.strokeStyle = 'rgba(255,255,255,0.045)';
    ctx.lineWidth = 0.09 * S;
    const trace = (pts: [number, number][]) => {
      ctx.beginPath();
      pts.forEach(([x, z], i) => (i ? ctx.lineTo(X(x), Z(z)) : ctx.moveTo(X(x), Z(z))));
      ctx.stroke();
    };
    trace([[-7.5, 3.6], [-7.5, 2.6], [-5.4, 2.6], [-4.6, 1.8]]);
    trace([[-3.5, -3.6], [-3.5, -2.9], [-1.0, -2.9], [0.2, -1.9]]);
    trace([[5.5, -3.7], [5.5, -2.6], [5.0, -2.2]]);
    trace([[-8.6, -1.1], [-6.6, -1.1], [-6.0, -0.5], [-3.6, -0.5]]);
    trace([[1.5, 3.7], [1.5, 2.9], [2.6, 2.4]]);
    // pin pads
    const pad = (x: number, z: number) => {
      ctx.fillStyle = '#c9a54a';
      ctx.beginPath();
      ctx.arc(X(x), Z(z), 0.36 * S, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0d0e10';
      ctx.beginPath();
      ctx.arc(X(x), Z(z), 0.17 * S, 0, Math.PI * 2);
      ctx.fill();
    };
    // mounting holes
    for (const [x, z] of [[-8.55, -3.5], [-8.55, 3.5], [9.0, -3.5], [9.0, 3.5]] as const) {
      ctx.fillStyle = '#c9a54a';
      ctx.beginPath();
      ctx.arc(X(x), Z(z), 0.62 * S, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e9e6dc';
      ctx.beginPath();
      ctx.arc(X(x), Z(z), 0.42 * S, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#eceae4';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${0.4 * S}px ${MONO}`;
    for (const p of PINS) {
      const x = p.header === 'long' ? -7.5 + p.index : -3.5 + p.index;
      const z = p.header === 'long' ? 4.0 : -4.0;
      pad(x, z);
      ctx.fillStyle = '#eceae4';
      const label = p.label === 'MO' ? 'MO' : p.label === 'MI' ? 'MI' : p.label;
      ctx.fillText(label, X(x), Z(p.header === 'long' ? 3.25 : -3.25));
    }
    ctx.font = `600 ${0.52 * S}px ${COND}`;
    ctx.save();
    ctx.translate(X(-1.55), Z(-1.9));
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('RESET', 0, 0);
    ctx.restore();
    ctx.save();
    ctx.translate(X(-1.55), Z(1.95));
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('MODE', 0, 0);
    ctx.restore();
    ctx.font = `600 ${0.4 * S}px ${MONO}`;
    ctx.fillText('D7', X(-9.0), Z(-3.0));
    ctx.fillText('CHG', X(-8.6), Z(3.0));
    ctx.fillText('ANT', X(7.6), Z(2.6));
    ctx.fillText('+', X(-4.1), Z(-1.5));
    ctx.fillText('J1', X(7.95), Z(-1.2));
    // antenna area (white silkscreen block, as on the real board)
    ctx.fillStyle = '#e4e2dc';
    ctx.fillRect(X(6.5), Z(0.6), 2.2 * S, 1.5 * S);
  });
}

export function stickerTexture(): THREE.Texture {
  const S = 120;
  const W = Math.round(4.4 * S);
  const H = Math.round(5.0 * S);
  return make('sticker', W, H, (ctx) => {
    // the long edge runs along z; text reads bottom-to-top like the real label
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#1d4f9e';
    ctx.fillRect(0, 0, W * 0.47, H);
    // data matrix
    const dm = { x: W * 0.06, y: H * 0.06, s: W * 0.35 };
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(dm.x, dm.y, dm.s, dm.s);
    const n = 14;
    const cell = (dm.s * 0.86) / n;
    let seed = 7;
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    ctx.fillStyle = '#111';
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const edge = i === 0 || j === n - 1;
        const timing = (j === 0 && i % 2 === 0) || (i === n - 1 && j % 2 === 0);
        if (edge || timing || rnd() > 0.55) ctx.fillRect(dm.x + dm.s * 0.07 + i * cell, dm.y + dm.s * 0.07 + j * cell, cell, cell);
      }
    ctx.save();
    ctx.translate(W * 0.235, H * 0.72);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#ffffff';
    ctx.font = `500 ${0.56 * S}px "IBM Plex Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Photon 2', 0, 0);
    ctx.restore();
    ctx.save();
    ctx.translate(W * 0.73, H * 0.5);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#16181b';
    ctx.font = `600 ${0.25 * S}px ${MONO}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const lines = ['MODEL: PHN2', 'SN: P051AF3B4F7C', 'FCC ID: 2AEMI-PHN2', 'IC: 20127-PHN2'];
    lines.forEach((l, i) => ctx.fillText(l, -H * 0.42, (i - 1.5) * 0.36 * S));
    ctx.restore();
  });
}

export function photocellTexture(): THREE.Texture {
  const S = 128;
  return make('photocell', S, S, (ctx) => {
    ctx.fillStyle = '#f1e8d6';
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#b4361f';
    ctx.lineWidth = S * 0.07;
    ctx.beginPath();
    const rows = 6;
    for (let i = 0; i <= rows; i++) {
      const y = S * 0.2 + (i * S * 0.6) / rows;
      const left = S * 0.24;
      const right = S * 0.76;
      if (i % 2 === 0) {
        ctx.moveTo(left, y);
        ctx.lineTo(right, y);
      } else {
        ctx.moveTo(right, y - (S * 0.6) / rows);
        ctx.lineTo(right, y);
        ctx.moveTo(left, y);
        ctx.lineTo(left, y + (S * 0.6) / rows);
      }
    }
    ctx.stroke();
  });
}

/** Soft round glow for LEDs. */
export function glowTexture(): THREE.Texture {
  const S = 128;
  return make('glow', S, S, (ctx) => {
    const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.12)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
  });
}
