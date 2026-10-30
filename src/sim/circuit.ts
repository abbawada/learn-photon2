// Breadboard netlist + DC nodal-analysis solver. LEDs are piecewise-linear diodes, sources are
// Norton equivalents, so the whole circuit reduces to G·V = I and solves in microseconds.
import { PINS, PinDef, pinHole } from './board';

export type Hole = string;

export type LedColor = 'red' | 'yellow' | 'green' | 'blue' | 'white';

export type Part =
  | { id: string; type: 'resistor'; ohms: number; a: Hole; b: Hole; cycle?: number[] }
  | { id: string; type: 'led'; color: LedColor; anode: Hole; cathode: Hole; colors?: LedColor[] }
  | { id: string; type: 'rgbled'; r: Hole; common: Hole; g: Hole; b: Hole }
  | { id: string; type: 'button'; a: [Hole, Hole]; b: [Hole, Hole]; color?: string }
  | { id: string; type: 'switch'; common: Hole; left: Hole; right: Hole }
  | { id: string; type: 'pot'; pins: [Hole, Hole, Hole] }
  | { id: string; type: 'photoresistor'; a: Hole; b: Hole }
  | { id: string; type: 'tmp36'; pins: [Hole, Hole, Hole] }
  | { id: string; type: 'buzzer'; plus: Hole; minus: Hole }
  | { id: string; type: 'wire'; from: Hole; to: Hole; color: string; via?: [number, number][]; lift?: number };

export const LED_MODEL: Record<LedColor | 'rgb-r' | 'rgb-g' | 'rgb-b', { vk: number; rs: number }> = {
  red: { vk: 1.75, rs: 12 },
  yellow: { vk: 1.85, rs: 12 },
  green: { vk: 1.9, rs: 14 },
  blue: { vk: 2.55, rs: 25 },
  white: { vk: 2.6, rs: 25 },
  'rgb-r': { vk: 1.8, rs: 12 },
  'rgb-g': { vk: 2.5, rs: 25 },
  'rgb-b': { vk: 2.55, rs: 25 },
};

const PIN_ROUT = 40; // ohms, Photon 2 GPIO in normal drive
const WIRE_G = 1000; // 1 mΩ
const GMIN = 1e-12;
export const VDD = 3.3;

/** Which electrical strip a hole belongs to. */
export function stripOf(h: Hole): string {
  const rail = /^([TB][+-])(\d+)$/.exec(h);
  if (rail) return 'R' + rail[1];
  const m = /^([A-J])(\d+)$/.exec(h);
  if (!m) throw new Error(`bad hole ${h}`);
  const half = m[1] <= 'E' ? 'b' : 't';
  return `S${m[2]}${half}`;
}

export interface PinDrive {
  /** 'out' drives 0/3.3 V; 'pullup'/'pulldown' adds the internal resistor; 'in' is high-impedance */
  mode: 'out' | 'in' | 'pullup' | 'pulldown';
  level: 0 | 1;
  /** PWM duty 0..1 when analogWrite is active */
  pwm: number | null;
}

export interface Inputs {
  pressed: Record<string, boolean>;
  /** potentiometer position 0..1 */
  knob: Record<string, number>;
  /** light on photoresistors 0..1 */
  light: Record<string, number>;
  /** temperature at TMP36 parts in °C */
  tempC: Record<string, number>;
  /** slide switch position: false = left, true = right */
  slide: Record<string, boolean>;
}

interface Element {
  kind: 'g' | 'diode' | 'src';
  a: number;
  b: number; // -1 = ground
  g: number;
  v?: number; // source voltage (a relative to b) or diode knee
  on?: boolean;
  owner?: string;
  sub?: 'r' | 'g' | 'b';
}

export interface SolveResult {
  /** node voltages by strip id */
  volts: Map<string, number>;
  /** current through each part (A), positive in the part's natural direction */
  current: Map<string, number>;
  /** LED brightness 0..1 by part id; RGB LEDs report id:r, id:g, id:b */
  led: Map<string, number>;
  /** pin numbers whose strip has no DC path to any source */
  floating: Set<number>;
}

export class Circuit {
  parts: Part[];
  /** pin number → strip */
  pinStrip = new Map<number, string>();
  powerStrips: { strip: string; kind: PinDef['kind'] }[] = [];
  private nodes = new Map<string, number>();
  private dirty = true;
  private last: SolveResult | null = null;
  drives = new Map<number, PinDrive>();
  inputs: Inputs = { pressed: {}, knob: {}, light: {}, tempC: {}, slide: {} };
  usbVolts = 5.0;

  constructor(parts: Part[], boardPlaced = true) {
    this.parts = parts;
    if (boardPlaced) {
      for (const pin of PINS) {
        const strip = stripOf(pinHole(pin));
        if (pin.num !== null) this.pinStrip.set(pin.num, strip);
        else if (pin.kind === '3v3' || pin.kind === 'gnd' || pin.kind === 'vusb') this.powerStrips.push({ strip, kind: pin.kind });
      }
    }
    const add = (s: string) => {
      if (!this.nodes.has(s)) this.nodes.set(s, this.nodes.size);
    };
    for (const pin of this.pinStrip.values()) add(pin);
    for (const ps of this.powerStrips) add(ps.strip);
    for (const p of parts) for (const h of partHoles(p)) add(stripOf(h));
  }

  markDirty() {
    this.dirty = true;
  }

  setDrive(pin: number, d: PinDrive) {
    const prev = this.drives.get(pin);
    if (prev && prev.mode === d.mode && prev.level === d.level && prev.pwm === d.pwm) return;
    this.drives.set(pin, d);
    this.dirty = true;
  }

  setInput<K extends keyof Inputs>(kind: K, id: string, value: Inputs[K][string]) {
    (this.inputs[kind] as Record<string, unknown>)[id] = value;
    this.dirty = true;
  }

  /** Is anything other than the board itself connected to this pin's strip? */
  pinUsed(pin: number): boolean {
    const s = this.pinStrip.get(pin);
    if (!s) return false;
    return this.parts.some((p) => partHoles(p).some((h) => stripOf(h) === s));
  }

  result(): SolveResult {
    if (!this.dirty && this.last) return this.last;
    this.last = this.solveAll();
    this.dirty = false;
    return this.last;
  }

  volts(strip: string): number {
    return this.result().volts.get(strip) ?? 0;
  }

  pinVolts(pin: number): number | null {
    const s = this.pinStrip.get(pin);
    if (!s) return null;
    return this.volts(s);
  }

  // ---------------- solving ----------------

  private build(pwmLow: Set<number>): Element[] {
    const n = (h: Hole) => this.nodes.get(stripOf(h))!;
    const els: Element[] = [];
    const conductor = (a: number, b: number, g: number, owner?: string) => els.push({ kind: 'g', a, b, g, owner });
    const source = (a: number, b: number, v: number, r: number, owner?: string) => els.push({ kind: 'src', a, b, g: 1 / r, v, owner });

    for (const ps of this.powerStrips) {
      const node = this.nodes.get(ps.strip)!;
      if (ps.kind === 'gnd') conductor(node, -1, 1e4);
      else if (ps.kind === '3v3') source(node, -1, VDD, 0.05);
      else if (ps.kind === 'vusb') source(node, -1, this.usbVolts, 0.2);
    }
    for (const [pin, strip] of this.pinStrip) {
      const d = this.drives.get(pin);
      if (!d) continue;
      const node = this.nodes.get(strip)!;
      const pd = PINS.find((x) => x.num === pin)!;
      if (d.mode === 'out') {
        let level = d.level;
        if (d.pwm !== null) level = pwmLow.has(pin) || d.pwm <= 0 ? 0 : 1;
        source(node, -1, level ? VDD : 0, PIN_ROUT);
      } else if (d.mode === 'pullup') source(node, -1, VDD, pd.pull);
      else if (d.mode === 'pulldown') conductor(node, -1, 1 / pd.pull);
    }
    for (const p of this.parts) {
      switch (p.type) {
        case 'wire': conductor(n(p.from), n(p.to), WIRE_G, p.id); break;
        case 'resistor': conductor(n(p.a), n(p.b), 1 / Math.max(p.ohms, 0.01), p.id); break;
        case 'led': {
          const m = LED_MODEL[p.color];
          els.push({ kind: 'diode', a: n(p.anode), b: n(p.cathode), g: 1 / m.rs, v: m.vk, on: false, owner: p.id });
          break;
        }
        case 'rgbled': {
          const c = n(p.common);
          for (const [sub, hole] of [['r', p.r], ['g', p.g], ['b', p.b]] as const) {
            const m = LED_MODEL[`rgb-${sub}`];
            els.push({ kind: 'diode', a: n(hole), b: c, g: 1 / m.rs, v: m.vk, on: false, owner: p.id, sub });
          }
          break;
        }
        case 'button': {
          conductor(n(p.a[0]), n(p.a[1]), WIRE_G);
          conductor(n(p.b[0]), n(p.b[1]), WIRE_G);
          if (this.inputs.pressed[p.id]) conductor(n(p.a[0]), n(p.b[0]), WIRE_G, p.id);
          break;
        }
        case 'switch': {
          const right = this.inputs.slide[p.id] ?? false;
          conductor(n(p.common), n(right ? p.right : p.left), WIRE_G, p.id);
          break;
        }
        case 'pot': {
          const pos = clamp01(this.inputs.knob[p.id] ?? 0.5);
          const R = 10000;
          // pos = 1 puts the wiper at pins[0]
          conductor(n(p.pins[0]), n(p.pins[1]), 1 / Math.max(R * (1 - pos), 1), p.id);
          conductor(n(p.pins[1]), n(p.pins[2]), 1 / Math.max(R * pos, 1));
          break;
        }
        case 'photoresistor': {
          const light = clamp01(this.inputs.light[p.id] ?? 0.55);
          conductor(n(p.a), n(p.b), 1 / photoOhms(light), p.id);
          break;
        }
        case 'tmp36': {
          // powered check happens after a first solve; model the output as a stiff source to its GND pin
          const t = this.inputs.tempC[p.id] ?? 22;
          els.push({ kind: 'src', a: n(p.pins[1]), b: n(p.pins[2]), g: 1 / 60, v: 0.5 + 0.01 * t, owner: p.id });
          // supply current draw ~50 µA, negligible: tie +Vs to GND through 66 kΩ
          conductor(n(p.pins[0]), n(p.pins[2]), 1 / 66000);
          break;
        }
        case 'buzzer': conductor(n(p.plus), n(p.minus), 1 / 42, p.id); break;
      }
    }
    return els;
  }

  private solveOnce(els: Element[]): Float64Array {
    const N = this.nodes.size;
    // iterate diode states until consistent
    let V: Float64Array = new Float64Array(N);
    for (let iter = 0; iter < 12; iter++) {
      V = this.nodal(els, N);
      let changed = false;
      for (const e of els) {
        if (e.kind !== 'diode') continue;
        const va = V[e.a];
        const vb = e.b < 0 ? 0 : V[e.b];
        const d = va - vb;
        if (!e.on && d > e.v! + 1e-6) {
          e.on = true;
          changed = true;
        } else if (e.on && (d - e.v!) * e.g < -1e-9) {
          e.on = false;
          changed = true;
        }
      }
      if (!changed) break;
    }
    return V;
  }

  private nodal(els: Element[], N: number): Float64Array {
    const G = Array.from({ length: N }, () => new Float64Array(N));
    const I = new Float64Array(N);
    for (let i = 0; i < N; i++) G[i][i] += GMIN;
    const stamp = (a: number, b: number, g: number) => {
      if (a >= 0) G[a][a] += g;
      if (b >= 0) G[b][b] += g;
      if (a >= 0 && b >= 0) {
        G[a][b] -= g;
        G[b][a] -= g;
      }
    };
    for (const e of els) {
      if (e.kind === 'g') stamp(e.a, e.b, e.g);
      else if (e.kind === 'src') {
        stamp(e.a, e.b, e.g);
        if (e.a >= 0) I[e.a] += e.g * e.v!;
        if (e.b >= 0) I[e.b] -= e.g * e.v!;
      } else if (e.kind === 'diode') {
        if (!e.on) {
          stamp(e.a, e.b, 1e-9);
          continue;
        }
        stamp(e.a, e.b, e.g);
        if (e.a >= 0) I[e.a] += e.g * e.v!;
        if (e.b >= 0) I[e.b] -= e.g * e.v!;
      }
    }
    return gauss(G, I);
  }

  private elementCurrent(e: Element, V: Float64Array): number {
    const va = e.a < 0 ? 0 : V[e.a];
    const vb = e.b < 0 ? 0 : V[e.b];
    if (e.kind === 'g') return (va - vb) * e.g;
    if (e.kind === 'src') return (e.v! - (va - vb)) * e.g; // current delivered out of terminal a
    return e.on ? (va - vb - e.v!) * e.g : 0;
  }

  private solveAll(): SolveResult {
    const base = this.build(new Set());
    const V = this.solveOnce(base);
    const volts = new Map<string, number>();
    for (const [s, i] of this.nodes) volts.set(s, V[i]);
    const current = new Map<string, number>();
    const ledI = new Map<string, number>();
    for (const e of base) {
      if (!e.owner) continue;
      const i = this.elementCurrent(e, V);
      if (e.kind === 'diode') {
        const key = e.sub ? `${e.owner}:${e.sub}` : e.owner;
        ledI.set(key, i);
        current.set(key, i);
        if (!e.sub) current.set(e.owner, i);
      } else current.set(e.owner, i);
    }
    // PWM: brightness follows duty cycle. Re-solve with each PWM pin low to see which LEDs it feeds.
    for (const [pin, d] of this.drives) {
      if (d.mode !== 'out' || d.pwm === null) continue;
      const lowEls = this.build(new Set([pin]));
      const VL = this.solveOnce(lowEls);
      for (const e of lowEls) {
        if (e.kind !== 'diode' || !e.owner) continue;
        const key = e.sub ? `${e.owner}:${e.sub}` : e.owner;
        const hi = ledI.get(key) ?? 0;
        const lo = this.elementCurrent(e, VL);
        if (Math.abs(hi - lo) > 1e-6) {
          ledI.set(key, lo + d.pwm * (hi - lo));
          current.set(key, lo + d.pwm * (hi - lo));
          if (!e.sub) current.set(e.owner, lo + d.pwm * (hi - lo));
        }
      }
      for (const e of lowEls) {
        if (e.kind === 'diode' || !e.owner) continue;
        const hi = current.get(e.owner) ?? 0;
        const lo = this.elementCurrent(e, VL);
        if (Math.abs(hi - lo) > 1e-7) current.set(e.owner, lo + d.pwm * (hi - lo));
      }
    }
    const led = new Map<string, number>();
    for (const [k, i] of ledI) led.set(k, ledBrightness(i));
    return { volts, current, led, floating: this.findFloating(base) };
  }

  /** A pin is floating when its strip has no low-resistance path to anything that sets a voltage. */
  private findFloating(els: Element[]): Set<number> {
    const N = this.nodes.size;
    const adj: number[][] = Array.from({ length: N }, () => []);
    const driven = new Uint8Array(N);
    for (const e of els) {
      if (e.kind === 'src' || (e.kind === 'g' && e.b < 0)) {
        if (e.g > 1e-7 && e.a >= 0) driven[e.a] = 1;
        if (e.kind === 'src' && e.b >= 0) {
          adj[e.a].push(e.b);
          adj[e.b].push(e.a);
        }
        continue;
      }
      if (e.kind === 'g' && e.g > 1e-7 && e.b >= 0) {
        adj[e.a].push(e.b);
        adj[e.b].push(e.a);
      }
      if (e.kind === 'diode' && e.on && e.b >= 0) {
        adj[e.a].push(e.b);
        adj[e.b].push(e.a);
      }
    }
    const reach = new Uint8Array(N);
    const stack: number[] = [];
    for (let i = 0; i < N; i++) if (driven[i]) { reach[i] = 1; stack.push(i); }
    while (stack.length) {
      const x = stack.pop()!;
      for (const y of adj[x]) if (!reach[y]) { reach[y] = 1; stack.push(y); }
    }
    const out = new Set<number>();
    for (const [pin, strip] of this.pinStrip) if (!reach[this.nodes.get(strip)!]) out.add(pin);
    return out;
  }
}

/** Mini CdS photocell: about 180 kΩ in the dark, 16 kΩ in room light, 1 kΩ under a flashlight. */
export function photoOhms(light: number): number {
  return Math.pow(10, 5.25 - 2.27 * clamp01(light));
}

export function ledBrightness(amps: number): number {
  if (amps <= 2e-5) return 0;
  return Math.min(1, Math.pow(amps / 0.008, 0.55));
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

export function partHoles(p: Part): Hole[] {
  switch (p.type) {
    case 'resistor': return [p.a, p.b];
    case 'led': return [p.anode, p.cathode];
    case 'rgbled': return [p.r, p.common, p.g, p.b];
    case 'button': return [...p.a, ...p.b];
    case 'switch': return [p.common, p.left, p.right];
    case 'pot': return [...p.pins];
    case 'photoresistor': return [p.a, p.b];
    case 'tmp36': return [...p.pins];
    case 'buzzer': return [p.plus, p.minus];
    case 'wire': return [p.from, p.to];
  }
}

function gauss(A: Float64Array[], b: Float64Array): Float64Array {
  const n = b.length;
  const M = A.map((row) => Float64Array.from(row));
  const x = Float64Array.from(b);
  for (let c = 0; c < n; c++) {
    let piv = c;
    let best = Math.abs(M[c][c]);
    for (let r = c + 1; r < n; r++) {
      const v = Math.abs(M[r][c]);
      if (v > best) {
        best = v;
        piv = r;
      }
    }
    if (best < 1e-300) continue;
    if (piv !== c) {
      [M[c], M[piv]] = [M[piv], M[c]];
      [x[c], x[piv]] = [x[piv], x[c]];
    }
    const d = M[c][c];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / d;
      if (f === 0) continue;
      const Mr = M[r];
      const Mc = M[c];
      for (let k = c; k < n; k++) Mr[k] -= f * Mc[k];
      x[r] -= f * x[c];
    }
  }
  for (let r = n - 1; r >= 0; r--) {
    let s = x[r];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = Math.abs(M[r][r]) < 1e-300 ? 0 : s / M[r][r];
  }
  return x;
}
