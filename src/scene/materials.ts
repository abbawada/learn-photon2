import * as THREE from 'three';

const std = (color: string, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0, ...extra });

export const M = {
  plastic: std('#ecebe6', { roughness: 0.8 }),
  plasticSide: std('#e3e1da', { roughness: 0.85 }),
  pcbSide: std('#202328', { roughness: 0.7 }),
  black: std('#1e2125', { roughness: 0.55 }),
  header: std('#25282c', { roughness: 0.7 }),
  gold: std('#d6ae4c', { roughness: 0.35, metalness: 0.75 }),
  metal: std('#c9ced3', { roughness: 0.3, metalness: 0.85 }),
  darkMetal: std('#8e959b', { roughness: 0.35, metalness: 0.8 }),
  leg: std('#b9bfc4', { roughness: 0.35, metalness: 0.85 }),
  white: std('#f2f1ed', { roughness: 0.6 }),
  potBlue: std('#2f5fb3', { roughness: 0.55 }),
  resistorBody: std('#d8bd8e', { roughness: 0.6 }),
  shadow: new THREE.ShadowMaterial({ opacity: 0.14 }),
};

export const EDGE = '#2a3540';

export const BAND_COLORS = ['#1d1d1d', '#7a4a21', '#d62e2e', '#ee7d1e', '#f3cf2b', '#2f9e46', '#2f5fd0', '#8b4ccf', '#8f959a', '#f4f4f4'];
export const GOLD_BAND = '#c9a541';

/** Resistor color bands for a value: [digit1, digit2, multiplier] colors + gold tolerance. */
export function resistorBands(ohms: number): string[] {
  let exp = 0;
  let v = ohms;
  while (v >= 100) {
    v /= 10;
    exp++;
  }
  while (v < 10 && exp > 0) {
    v *= 10;
    exp--;
  }
  const digits = Math.round(v);
  const d1 = Math.floor(digits / 10) % 10;
  const d2 = digits % 10;
  return [BAND_COLORS[d1], BAND_COLORS[d2], BAND_COLORS[Math.max(0, Math.min(9, exp))], GOLD_BAND];
}

export function ohmsLabel(ohms: number): string {
  if (ohms >= 1e6) return `${+(ohms / 1e6).toFixed(1)} MΩ`;
  if (ohms >= 1000) return `${+(ohms / 1000).toFixed(1)} kΩ`;
  return `${ohms} Ω`;
}

const BAND_NAMES = ['black', 'brown', 'red', 'orange', 'yellow', 'green', 'blue', 'violet', 'gray', 'white'];
export function bandNames(ohms: number): string {
  const cols = resistorBands(ohms).slice(0, 3);
  return cols.map((c) => BAND_NAMES[BAND_COLORS.indexOf(c)]).join('-');
}

export const LED_HEX: Record<string, string> = {
  red: '#ff2a1f',
  yellow: '#ffd21f',
  green: '#3bff5a',
  blue: '#2f7bff',
  white: '#ffffff',
};

/** Unlit lens colors: deeper than the lit color so on and off read clearly. */
export const LED_BODY: Record<string, string> = {
  red: '#b8231b',
  yellow: '#d9a514',
  green: '#2f9a45',
  blue: '#2a5fc4',
  white: '#dfe5ea',
};
