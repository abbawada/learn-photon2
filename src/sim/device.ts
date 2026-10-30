// The simulated Photon 2: pins, USB serial, the Particle Cloud, timing and the built-in API that
// sketches call (pinMode, digitalWrite, Particle.publish, Servo, tone, ...).
import { PIN_BY_NUM, PINS, pinName, ADC_PINS_TEXT, PWM_PINS_TEXT } from './board';
import type { Circuit } from './circuit';
import type { FuncDef } from './ast';
import type { BuiltinFn, Builtins, CallCtx, Interpreter, LRef } from './interpreter';
import { isNum, isText, printFormat, SimError, sprintf, T, textOf, Ty, Val, CharBuf } from './types';
import { PITCHES } from './pitches';

export interface PinState {
  mode: number | null; // INPUT=0, OUTPUT=1, INPUT_PULLUP=2, INPUT_PULLDOWN=3
  out: 0 | 1;
  pwm: number | null; // 0..255
  tone: number | null;
  toneUntilUs: number | null;
  servo: number | null;
}

export type SerialKind = 'out' | 'sys' | 'warn' | 'log';
export interface SerialLine {
  text: string;
  kind: SerialKind;
  ms: number;
}

export interface CloudEvent {
  id: number;
  name: string;
  data: string;
  ms: number;
  sent: boolean;
  wallTime: number;
}

export interface PinChange {
  pin: number;
  ms: number;
  text: string;
}

const INPUT = 0;
const OUTPUT = 1;
const INPUT_PULLUP = 2;
const INPUT_PULLDOWN = 3;

const num = (v: number, t: Ty = T.int): Val => ({ t, v });
const VOID: Val = { t: T.void, v: undefined };

export class Device {
  timeUs = 0;
  pins = new Map<number, PinState>();
  serial: SerialLine[] = [];
  private partial = '';
  serialBegun = false;
  logLevel: number | null = null;
  events: CloudEvent[] = [];
  pinChanges: PinChange[] = [];
  cloudVars = new Map<string, LRef>();
  cloudFns = new Map<string, FuncDef>();
  private pendingCalls: { fn: FuncDef; arg: string; resolve: (r: number) => void }[] = [];
  private publishTokens = 4;
  private lastRefillUs = 0;
  private eventId = 1;
  connected = true;
  systemMode = 'AUTOMATIC';
  /** bump to tell the UI something changed */
  version = 0;
  private rng: (() => number) | null = null;
  private floatSeed = Math.random();
  private floatState = new Map<number, { v: number; until: number }>();
  resetRequested = false;
  onPinWrite: (pin: number) => void = () => {};

  constructor(public circuit: Circuit, private interp: Interpreter) {
    for (const p of PINS) {
      if (p.num !== null) this.pins.set(p.num, { mode: null, out: 0, pwm: null, tone: null, toneUntilUs: null, servo: null });
    }
  }

  get ms(): number {
    return Math.floor(this.timeUs / 1000);
  }

  // ---------------- serial ----------------

  write(text: string, kind: SerialKind = 'out') {
    if (kind !== 'out') {
      this.flushPartial();
      this.pushLine(text, kind);
      return;
    }
    const parts = (this.partial + text).split('\n');
    this.partial = parts.pop() ?? '';
    for (const line of parts) this.pushLine(line.replace(/\r$/, ''), 'out');
    if (this.partial.length > 400) {
      this.pushLine(this.partial, 'out');
      this.partial = '';
    }
    this.version++;
  }

  private flushPartial() {
    if (this.partial) {
      this.pushLine(this.partial, 'out');
      this.partial = '';
    }
  }

  /** The text that has been printed without a newline yet. */
  get pendingText(): string {
    return this.partial;
  }

  private pushLine(text: string, kind: SerialKind) {
    this.serial.push({ text, kind, ms: this.ms });
    if (this.serial.length > 600) this.serial.splice(0, this.serial.length - 500);
    this.version++;
  }

  // ---------------- pins ----------------

  private pinOf(v: Val, line: number, fn: string): number {
    if (!isNum(v.t)) throw new SimError(`${fn}() needs a pin like D2 or A0, not ${v.t.name}`, line);
    const n = Number(v.v);
    if (!PIN_BY_NUM.has(n)) {
      throw new SimError(`pin ${n} doesn't exist on the Photon 2`, line, 'Use a pin name from the board, like D2, A0, or MOSI.');
    }
    return n;
  }

  private st(n: number): PinState {
    return this.pins.get(n)!;
  }

  private updateDrive(n: number) {
    const s = this.st(n);
    const mode = s.mode;
    if (mode === OUTPUT || s.pwm !== null || s.tone !== null || s.servo !== null) {
      const pwm = s.tone !== null ? 0.5 : s.servo !== null ? 0.075 : s.pwm !== null ? s.pwm / 255 : null;
      this.circuit.setDrive(n, { mode: 'out', level: s.out, pwm });
    } else if (mode === INPUT_PULLUP) this.circuit.setDrive(n, { mode: 'pullup', level: 0, pwm: null });
    else if (mode === INPUT_PULLDOWN) this.circuit.setDrive(n, { mode: 'pulldown', level: 0, pwm: null });
    else this.circuit.setDrive(n, { mode: 'in', level: 0, pwm: null });
    this.version++;
    this.onPinWrite(n);
  }

  private logPin(n: number, text: string) {
    this.pinChanges.push({ pin: n, ms: this.ms, text });
    if (this.pinChanges.length > 300) this.pinChanges.splice(0, 100);
  }

  readDigital(n: number): 0 | 1 {
    const s = this.st(n);
    if (s.mode === OUTPUT) return s.out;
    const res = this.circuit.result();
    if (res.floating.has(n)) return this.floatingBit(n);
    const v = this.circuit.pinVolts(n) ?? 0;
    return v >= 1.65 ? 1 : 0;
  }

  readAnalog(n: number): number {
    const res = this.circuit.result();
    if (res.floating.has(n)) return this.floatingAnalog(n);
    const v = this.circuit.pinVolts(n) ?? 0;
    const raw = Math.round((Math.max(0, Math.min(3.3, v)) / 3.3) * 4095);
    const noise = Math.round((this.random() - 0.5) * 6);
    return Math.max(0, Math.min(4095, raw + noise));
  }

  private floatingBit(n: number): 0 | 1 {
    const f = this.floatState.get(n);
    if (f && this.timeUs < f.until) return f.v > 0.5 ? 1 : 0;
    const v = Math.random();
    this.floatState.set(n, { v, until: this.timeUs + 20000 + Math.random() * 80000 });
    return v > 0.5 ? 1 : 0;
  }

  private floatingAnalog(n: number): number {
    const base = 1800 + Math.sin(this.timeUs / 90000 + n + this.floatSeed * 10) * 900;
    return Math.max(0, Math.min(4095, Math.round(base + (Math.random() - 0.5) * 500)));
  }

  random(): number {
    return this.rng ? this.rng() : Math.random();
  }

  // ---------------- cloud ----------------

  private refill() {
    const elapsed = this.timeUs - this.lastRefillUs;
    if (elapsed >= 1e6) {
      const add = Math.floor(elapsed / 1e6);
      this.publishTokens = Math.min(4, this.publishTokens + add);
      this.lastRefillUs += add * 1e6;
    }
  }

  publish(name: string, data: string, line: number): boolean {
    this.refill();
    if (!name) throw new SimError('Particle.publish() needs an event name', line);
    if (name.length > 64) this.interp.warn(line, 'event names can be at most 64 characters');
    let sent = this.publishTokens > 0;
    if (sent) this.publishTokens--;
    else {
      this.interp.warn(line, 'Particle.publish() is limited to about 1 event per second (bursts of 4)',
        'Publish less often, for example with a millis() timer every 1000 ms or more. Extra events are dropped.');
    }
    if (!this.connected) sent = false;
    this.events.push({ id: this.eventId++, name, data, ms: this.ms, sent, wallTime: Date.now() });
    if (this.events.length > 200) this.events.splice(0, 50);
    this.version++;
    return sent;
  }

  /** Called from the UI's Particle Console: queue a cloud function call. */
  callFunction(name: string, arg: string): Promise<number> {
    const fn = this.cloudFns.get(name);
    if (!fn) return Promise.resolve(-1);
    return new Promise((resolve) => this.pendingCalls.push({ fn, arg, resolve }));
  }

  *afterLoop(): Generator<any, void, void> {
    // service tones that finished
    for (const [n, s] of this.pins) {
      if (s.toneUntilUs !== null && this.timeUs >= s.toneUntilUs) {
        s.tone = null;
        s.toneUntilUs = null;
        this.updateDrive(n);
      }
    }
    while (this.pendingCalls.length) {
      const c = this.pendingCalls.shift()!;
      const r = yield* this.interp.callUser(c.fn, [{ t: T.String, v: c.arg }], c.fn.line);
      c.resolve(Number(r.v ?? 0));
      this.version++;
    }
  }

  /** Called by the scheduler every slice to end timed tones even inside delay(). */
  tick() {
    for (const [n, s] of this.pins) {
      if (s.toneUntilUs !== null && this.timeUs >= s.toneUntilUs) {
        s.tone = null;
        s.toneUntilUs = null;
        this.updateDrive(n);
      }
    }
  }

  // ---------------- builtins ----------------

  builtins(): Builtins {
    const dev = this;
    const interp = this.interp;
    const pinOf = (v: Val, ctx: CallCtx, fn: string) => this.pinOf(v, ctx.line, fn);
    const f = (call: (args: any[], ctx: CallCtx) => any, min?: number, max?: number, refArgs?: number[]): BuiltinFn => ({ call, min, max, refArgs });
    const n = (v: Val | undefined, line: number, what = 'value'): number => {
      if (!v) throw new SimError(`missing ${what}`, line);
      if (!isNum(v.t)) throw new SimError(`expected a number for ${what}, got ${v.t.name}`, line);
      return Number(v.v);
    };
    const text = (v: Val | undefined): string => {
      if (!v) return '';
      if (isText(v.t)) return textOf(v);
      return printFormat(v);
    };
    const mathFn = (fn: (...x: number[]) => number, argc: number, ret: Ty = T.double) =>
      f((a: Val[], ctx) => num(fn(...a.map((x, i) => n(x, ctx.line, `argument ${i + 1}`))), ret), argc, argc);

    const functions: Record<string, BuiltinFn> = {
      pinMode: f((a: Val[], ctx) => {
        const p = pinOf(a[0], ctx, 'pinMode');
        const mode = n(a[1], ctx.line, 'mode');
        if (![INPUT, OUTPUT, INPUT_PULLUP, INPUT_PULLDOWN].includes(mode)) throw new SimError('pinMode() needs INPUT, OUTPUT, INPUT_PULLUP or INPUT_PULLDOWN', ctx.line);
        const s = this.st(p);
        s.mode = mode;
        s.pwm = null;
        this.updateDrive(p);
      }, 2, 2),
      digitalWrite: f((a: Val[], ctx) => {
        const p = pinOf(a[0], ctx, 'digitalWrite');
        const level = n(a[1], ctx.line, 'level') ? 1 : 0;
        const s = this.st(p);
        if (s.mode !== OUTPUT) {
          interp.warn(ctx.line, `${pinName(p)} isn't an OUTPUT, so digitalWrite() does nothing`, `Add pinMode(${pinName(p)}, OUTPUT); inside setup().`);
          return;
        }
        if (s.out === level && s.pwm === null) return;
        s.out = level as 0 | 1;
        s.pwm = null;
        this.logPin(p, `${pinName(p)} → ${level ? 'HIGH' : 'LOW'}`);
        this.updateDrive(p);
      }, 2, 2),
      digitalRead: f((a: Val[], ctx) => {
        const p = pinOf(a[0], ctx, 'digitalRead');
        return num(this.readDigital(p));
      }, 1, 1),
      analogRead: f((a: Val[], ctx) => {
        const p = pinOf(a[0], ctx, 'analogRead');
        const pd = PIN_BY_NUM.get(p)!;
        if (!pd.adc) {
          interp.warn(ctx.line, `${pinName(p)} can't read analog voltages on the Photon 2`, `Analog pins: ${ADC_PINS_TEXT}.`);
          return num(0);
        }
        return num(this.readAnalog(p));
      }, 1, 1),
      analogWrite: f((a: Val[], ctx) => {
        const p = pinOf(a[0], ctx, 'analogWrite');
        const pd = PIN_BY_NUM.get(p)!;
        let duty = Math.round(n(a[1], ctx.line, 'value'));
        if (!pd.pwm) {
          interp.warn(ctx.line, `${pinName(p)} can't do PWM on the Photon 2, so analogWrite() does nothing`, `PWM pins: ${PWM_PINS_TEXT}.`);
          return;
        }
        if (duty < 0 || duty > 255) {
          interp.warn(ctx.line, `analogWrite() value ${duty} is outside 0 to 255`, 'Values are clamped. Use map() or a scale factor to keep them in range.');
          duty = Math.max(0, Math.min(255, duty));
        }
        const s = this.st(p);
        if (s.mode !== OUTPUT) s.mode = OUTPUT;
        if (s.pwm === duty) return;
        s.pwm = duty;
        s.out = duty >= 255 ? 1 : 0;
        this.logPin(p, `${pinName(p)} → PWM ${duty}`);
        this.updateDrive(p);
      }, 2, 3),
      delay: f(function* (a: Val[], ctx: CallCtx) {
        const ms = n(a[0], ctx.line, 'milliseconds');
        if (ms < 0) return;
        yield { k: 'delay', us: Math.floor(ms) * 1000 };
      }, 1, 1),
      delayMicroseconds: f(function* (a: Val[], ctx: CallCtx) {
        const us = n(a[0], ctx.line, 'microseconds');
        if (us > 0) yield { k: 'delay', us: Math.floor(us) };
      }, 1, 1),
      millis: f(() => num(this.ms >>> 0, T.ulong), 0, 0),
      micros: f(() => num(Math.floor(this.timeUs) >>> 0, T.ulong), 0, 0),
      map: f((a: Val[], ctx) => {
        const vals = a.map((x, i) => n(x, ctx.line, `argument ${i + 1}`));
        const [x, inMin, inMax, outMin, outMax] = vals;
        const anyFloat = a.some((v) => v.t.k === 'float');
        if (inMax === inMin) return num(outMin, anyFloat ? T.double : T.int);
        if (anyFloat) return num(((x - inMin) * (outMax - outMin)) / (inMax - inMin) + outMin, T.double);
        return num(Math.trunc(((x - inMin) * (outMax - outMin)) / (inMax - inMin)) + outMin);
      }, 5, 5),
      constrain: f((a: Val[], ctx) => {
        const [x, lo, hi] = a.map((v, i) => n(v, ctx.line, `argument ${i + 1}`));
        return { t: a[0].t, v: x < lo ? lo : x > hi ? hi : x };
      }, 3, 3),
      min: f((a: Val[], ctx) => (n(a[0], ctx.line) <= n(a[1], ctx.line) ? a[0] : a[1]), 2, 2),
      max: f((a: Val[], ctx) => (n(a[0], ctx.line) >= n(a[1], ctx.line) ? a[0] : a[1]), 2, 2),
      abs: f((a: Val[], ctx) => ({ t: a[0].t, v: Math.abs(n(a[0], ctx.line)) }), 1, 1),
      random: f((a: Val[], ctx) => {
        let lo = 0;
        let hi: number;
        if (a.length === 1) hi = n(a[0], ctx.line, 'max');
        else {
          lo = n(a[0], ctx.line, 'min');
          hi = n(a[1], ctx.line, 'max');
        }
        if (hi <= lo) return num(lo);
        return num(lo + Math.floor(this.random() * (hi - lo)));
      }, 1, 2),
      randomSeed: f((a: Val[], ctx) => {
        let s = n(a[0], ctx.line, 'seed') >>> 0;
        this.rng = () => {
          s = (s + 0x6d2b79f5) >>> 0;
          let t = s;
          t = Math.imul(t ^ (t >>> 15), t | 1);
          t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
      }, 1, 1),
      pow: mathFn(Math.pow, 2),
      sqrt: mathFn(Math.sqrt, 1),
      sin: mathFn(Math.sin, 1),
      cos: mathFn(Math.cos, 1),
      tan: mathFn(Math.tan, 1),
      atan2: mathFn(Math.atan2, 2),
      exp: mathFn(Math.exp, 1),
      log: mathFn(Math.log, 1),
      log10: mathFn(Math.log10, 1),
      fabs: mathFn(Math.abs, 1),
      floor: mathFn(Math.floor, 1),
      ceil: mathFn(Math.ceil, 1),
      round: mathFn((x) => (x < 0 ? -Math.round(-x) : Math.round(x)), 1),
      fmod: mathFn((x, y) => x % y, 2),
      sq: f((a: Val[], ctx) => ({ t: a[0].t.k === 'float' ? T.double : T.int, v: n(a[0], ctx.line) ** 2 }), 1, 1),
      tone: f((a: Val[], ctx) => {
        const p = pinOf(a[0], ctx, 'tone');
        const pd = PIN_BY_NUM.get(p)!;
        const freq = n(a[1], ctx.line, 'frequency');
        if (!pd.pwm) {
          interp.warn(ctx.line, `tone() needs a PWM pin; ${pinName(p)} isn't one`, `PWM pins: ${PWM_PINS_TEXT}.`);
          return;
        }
        if (freq < 20 || freq > 20000) interp.warn(ctx.line, `tone() frequency ${freq} Hz is outside 20 to 20000 Hz`);
        const others = [...this.pins.entries()].find(([k, s]) => k !== p && s.tone !== null);
        if (others) {
          interp.warn(ctx.line, 'Only one tone can play at a time on the Photon 2', 'All PWM pins share one timer, so a new tone() stops the other one.');
          others[1].tone = null;
          others[1].toneUntilUs = null;
          this.updateDrive(others[0]);
        }
        const s = this.st(p);
        s.tone = freq;
        s.toneUntilUs = a[2] !== undefined ? this.timeUs + n(a[2], ctx.line, 'duration') * 1000 : null;
        this.logPin(p, `${pinName(p)} → tone ${freq} Hz`);
        this.updateDrive(p);
      }, 2, 3),
      noTone: f((a: Val[], ctx) => {
        const p = pinOf(a[0], ctx, 'noTone');
        const s = this.st(p);
        s.tone = null;
        s.toneUntilUs = null;
        this.updateDrive(p);
      }, 1, 1),
      pulseIn: f(function* (a: Val[], ctx: CallCtx) {
        const p = dev.pinOf(a[0], ctx.line, 'pulseIn');
        const us = dev.pulseSource ? dev.pulseSource(p, n(a[1], ctx.line, 'level')) : 0;
        yield { k: 'delay', us: Math.max(1, us) };
        return num(us, T.ulong);
      }, 2, 3),
      // C strings
      strlen: f((a: Val[]) => num(text(a[0]).length, T.uint), 1, 1),
      strcmp: f((a: Val[]) => {
        const x = text(a[0]);
        const y = text(a[1]);
        return num(x < y ? -1 : x > y ? 1 : 0);
      }, 2, 2),
      strcpy: f((a: any[], ctx) => {
        const dst = a[0] as LRef;
        writeChars(dst, text(a[1]), ctx.line);
        return VOID;
      }, 2, 2, [0]),
      strcat: f((a: any[], ctx) => {
        const dst = a[0] as LRef;
        writeChars(dst, readChars(dst) + text(a[1]), ctx.line);
        return VOID;
      }, 2, 2, [0]),
      snprintf: f((a: any[], ctx) => {
        const dst = a[0] as LRef;
        const size = n(a[1], ctx.line, 'size');
        const s = sprintf(text(a[2]), a.slice(3), ctx.line);
        writeChars(dst, s.slice(0, Math.max(0, size - 1)), ctx.line);
        return num(s.length);
      }, 3, undefined, [0]),
      sprintf: f((a: any[], ctx) => {
        const dst = a[0] as LRef;
        const s = sprintf(text(a[1]), a.slice(2), ctx.line);
        writeChars(dst, s, ctx.line);
        return num(s.length);
      }, 2, undefined, [0]),
      atoi: f((a: Val[]) => num(parseInt(text(a[0]), 10) || 0), 1, 1),
      atof: f((a: Val[]) => num(parseFloat(text(a[0])) || 0, T.double), 1, 1),
      isDigit: f((a: Val[]) => num(/[0-9]/.test(String.fromCharCode(Number(a[0].v))) ? 1 : 0, T.bool), 1, 1),
      isAlpha: f((a: Val[]) => num(/[A-Za-z]/.test(String.fromCharCode(Number(a[0].v))) ? 1 : 0, T.bool), 1, 1),
      bitRead: f((a: Val[], ctx) => num((n(a[0], ctx.line) >> n(a[1], ctx.line)) & 1), 2, 2),
      highByte: f((a: Val[], ctx) => num((n(a[0], ctx.line) >> 8) & 0xff, T.uint8), 1, 1),
      lowByte: f((a: Val[], ctx) => num(n(a[0], ctx.line) & 0xff, T.uint8), 1, 1),
    };

    const serialMethods: Record<string, BuiltinFn> = {
      begin: f(() => {
        this.serialBegun = true;
      }, 0, 2),
      end: f(() => {
        this.serialBegun = false;
      }, 0, 0),
      print: f((a: Val[], ctx) => {
        const s = a.length > 1 ? printFormat(a[0], n(a[1], ctx.line, 'format')) : printFormat(a[0]);
        this.write(s);
        return num(s.length, T.uint);
      }, 1, 2),
      println: f((a: Val[], ctx) => {
        const s = a.length === 0 ? '' : a.length > 1 ? printFormat(a[0], n(a[1], ctx.line, 'format')) : printFormat(a[0]);
        this.write(s + '\n');
        return num(s.length + 2, T.uint);
      }, 0, 2),
      write: f((a: Val[]) => {
        const v = a[0];
        const s = isText(v.t) ? textOf(v) : String.fromCharCode(Number(v.v) & 0xff);
        this.write(s);
        return num(s.length, T.uint);
      }, 1, 2),
      printf: f((a: Val[], ctx) => {
        const s = sprintf(text(a[0]), a.slice(1), ctx.line);
        this.write(s);
        return num(s.length, T.uint);
      }, 1),
      printlnf: f((a: Val[], ctx) => {
        const s = sprintf(text(a[0]), a.slice(1), ctx.line);
        this.write(s + '\n');
        return num(s.length + 2, T.uint);
      }, 1),
      available: f(() => num(0), 0, 0),
      read: f(() => num(-1), 0, 0),
      isConnected: f(() => num(1, T.bool), 0, 0),
      flush: f(() => VOID, 0, 0),
    };

    const logAt = (level: number, label: string) =>
      f((a: Val[], ctx) => {
        if (this.logLevel === null || level < this.logLevel) return;
        const msg = sprintf(text(a[0]), a.slice(1), ctx.line);
        this.write(`${String(this.ms).padStart(10, '0')} [app] ${label}: ${msg}`, 'log');
      }, 1);

    const particleMethods: Record<string, BuiltinFn> = {
      publish: f((a: Val[], ctx) => {
        const name = text(a[0]);
        let data = '';
        if (a[1] && isText(a[1].t)) data = textOf(a[1]);
        else if (a[1] && a[1].t.k !== 'int' && a[1].t.k !== 'enum') data = text(a[1]);
        else if (a[1] && a[1].t.k === 'int' && a.length >= 2 && !isFlag(a[1])) {
          throw new SimError("Particle.publish() data must be text", ctx.line, `Wrap the number in String(): Particle.publish("${name}", String(value));`);
        }
        return num(this.publish(name, data, ctx.line) ? 1 : 0, T.bool);
      }, 1, 4),
      variable: f((a: any[], ctx) => {
        const name = text(a[0]);
        const ref = a[1] as LRef;
        if (!ref || !('get' in ref)) throw new SimError('Particle.variable() needs a variable as the second argument', ctx.line);
        if (name.length > 64) interp.warn(ctx.line, 'variable names can be at most 64 characters');
        this.cloudVars.set(name, ref);
        this.version++;
        return num(1, T.bool);
      }, 2, 3, [1]),
      function: f((a: Val[], ctx) => {
        const name = text(a[0]);
        if (a[1]?.t.k !== 'func') throw new SimError('Particle.function() needs the name of a function, like Particle.function("led", ledToggle)', ctx.line);
        const fn = a[1].v as FuncDef;
        const p = fn.params[0];
        if (fn.params.length !== 1 || p.ty.base !== 'String' || fn.ret.base !== 'int') {
          throw new SimError(`${fn.name}() must look like: int ${fn.name}(String command)`, ctx.line, 'Cloud functions take one String and return an int.');
        }
        this.cloudFns.set(name, fn);
        this.version++;
        return num(1, T.bool);
      }, 2, 2),
      subscribe: f(() => num(1, T.bool), 2, 3),
      connected: f(() => num(this.connected ? 1 : 0, T.bool), 0, 0),
      connect: f(() => {
        this.connected = true;
      }, 0, 0),
      disconnect: f(() => {
        this.connected = false;
      }, 0, 0),
      process: f(() => VOID, 0, 0),
      syncTime: f(() => num(1, T.bool), 0, 0),
    };

    const startWall = Date.now();
    const nowSec = () => Math.floor((startWall + this.ms) / 1000);
    const dateOf = () => new Date(nowSec() * 1000);
    const timeMethods: Record<string, BuiltinFn> = {
      now: f(() => num(nowSec(), T.long), 0, 0),
      local: f(() => num(nowSec(), T.long), 0, 0),
      hour: f(() => num(dateOf().getHours()), 0, 1),
      hourFormat12: f(() => num(((dateOf().getHours() + 11) % 12) + 1), 0, 1),
      minute: f(() => num(dateOf().getMinutes()), 0, 1),
      second: f(() => num(dateOf().getSeconds()), 0, 1),
      day: f(() => num(dateOf().getDate()), 0, 1),
      weekday: f(() => num(dateOf().getDay() + 1), 0, 1),
      month: f(() => num(dateOf().getMonth() + 1), 0, 1),
      year: f(() => num(dateOf().getFullYear()), 0, 1),
      isValid: f(() => num(1, T.bool), 0, 0),
      zone: f(() => VOID, 1, 1),
      timeStr: f(() => ({ t: T.String, v: dateOf().toString().slice(0, 24) }), 0, 1),
    };

    const objects: Builtins['objects'] = {
      Serial: { cppName: 'USBSerial', methods: serialMethods },
      Serial1: { cppName: 'USARTSerial', methods: serialMethods },
      Particle: { cppName: 'CloudClass', methods: particleMethods },
      Time: { cppName: 'TimeClass', methods: timeMethods },
      Log: {
        cppName: 'spark::Logger',
        methods: { info: logAt(30, 'INFO'), warn: logAt(40, 'WARN'), error: logAt(50, 'ERROR'), trace: logAt(1, 'TRACE') },
      },
      WiFi: {
        cppName: 'WiFiClass',
        methods: {
          ready: f(() => num(1, T.bool), 0, 0),
          RSSI: f(() => num(-52), 0, 0),
          localIP: f(() => ({ t: T.String, v: '192.168.1.48' }), 0, 0),
          SSID: f(() => ({ t: T.cstr, v: 'USC Guest Wireless' }), 0, 0),
          macAddress: f(() => ({ t: T.String, v: 'a0:b7:65:3c:1f:22' }), 0, 1),
          on: f(() => VOID, 0, 0),
          off: f(() => VOID, 0, 0),
          connect: f(() => VOID, 0, 1),
          listening: f(() => num(0, T.bool), 0, 1),
        },
      },
      System: {
        cppName: 'SystemClass',
        methods: {
          freeMemory: f(() => num(3_070_000, T.uint32), 0, 0),
          reset: f(() => {
            this.resetRequested = true;
            this.interp.budget = 0;
          }, 0, 1),
          deviceID: f(() => ({ t: T.String, v: '0a10aced202194944a0f1234' }), 0, 0),
          version: f(() => ({ t: T.String, v: '6.4.1' }), 0, 0),
          uptime: f(() => num(Math.floor(this.ms / 1000), T.uint32), 0, 0),
          millis: f(() => num(this.ms, T.ullong), 0, 0),
        },
      },
    };

    const classes: Builtins['classes'] = {
      Servo: {
        cppName: 'Servo',
        construct: () => ({ pin: null as number | null, angle: 90 }),
        methods: {
          attach: f((a: Val[], ctx) => {
            const self = ctx.self;
            const p = pinOf(a[0], ctx, 'attach');
            const pd = PIN_BY_NUM.get(p)!;
            if (!pd.pwm) {
              interp.warn(ctx.line, `Servo.attach() needs a PWM pin; ${pinName(p)} isn't one`, `PWM pins: ${PWM_PINS_TEXT}.`);
              return num(0, T.bool);
            }
            self.pin = p;
            const s = this.st(p);
            s.servo = self.angle;
            s.mode = OUTPUT;
            this.logPin(p, `${pinName(p)} → servo ${self.angle}°`);
            this.updateDrive(p);
            return num(1, T.bool);
          }, 1, 3),
          write: f((a: Val[], ctx) => {
            const self = ctx.self;
            let angle = Math.round(n(a[0], ctx.line, 'angle'));
            if (angle > 180 && angle < 544) angle = 180;
            if (angle >= 544) angle = Math.round(((angle - 544) / (2400 - 544)) * 180);
            angle = Math.max(0, Math.min(180, angle));
            self.angle = angle;
            if (self.pin !== null) {
              const s = this.st(self.pin);
              if (s.servo !== angle) {
                s.servo = angle;
                this.logPin(self.pin, `${pinName(self.pin)} → servo ${angle}°`);
                this.version++;
                this.onPinWrite(self.pin);
              }
            }
          }, 1, 1),
          writeMicroseconds: f((a: Val[], ctx) => {
            const self = ctx.self;
            const us = n(a[0], ctx.line, 'microseconds');
            self.angle = Math.max(0, Math.min(180, Math.round(((us - 544) / (2400 - 544)) * 180)));
            if (self.pin !== null) {
              this.st(self.pin).servo = self.angle;
              this.version++;
            }
          }, 1, 1),
          read: f((_a: Val[], ctx) => num(ctx.self.angle), 0, 0),
          attached: f((_a: Val[], ctx) => num(ctx.self.pin !== null ? 1 : 0, T.bool), 0, 0),
          detach: f((_a: Val[], ctx) => {
            const self = ctx.self;
            if (self.pin !== null) {
              const s = this.st(self.pin);
              s.servo = null;
              this.updateDrive(self.pin);
              self.pin = null;
            }
          }, 0, 0),
        },
      },
      SerialLogHandler: {
        cppName: 'spark::SerialLogHandler',
        construct: (args: Val[]) => {
          const level = args.length ? Number(args.find((x) => isNum(x.t))?.v ?? 30) : 30;
          this.logLevel = level;
          this.serialBegun = true;
          return { level };
        },
        methods: {},
      },
    };

    const constants: Record<string, Val> = {
      HIGH: num(1), LOW: num(0), INPUT: num(INPUT), OUTPUT: num(OUTPUT), INPUT_PULLUP: num(INPUT_PULLUP), INPUT_PULLDOWN: num(INPUT_PULLDOWN),
      AUTOMATIC: num(0), SEMI_AUTOMATIC: num(1), MANUAL: num(2), ENABLED: num(1), DISABLED: num(0),
      PRIVATE: num(1), PUBLIC: num(0), NO_ACK: num(2), WITH_ACK: num(8),
      DEC: num(10), HEX: num(16), OCT: num(8), BIN: num(2),
      LOG_LEVEL_ALL: num(1), LOG_LEVEL_TRACE: num(1), LOG_LEVEL_INFO: num(30), LOG_LEVEL_WARN: num(40), LOG_LEVEL_ERROR: num(50), LOG_LEVEL_NONE: num(70),
      PI: num(Math.PI, T.double), HALF_PI: num(Math.PI / 2, T.double), TWO_PI: num(Math.PI * 2, T.double), DEG_TO_RAD: num(Math.PI / 180, T.double), RAD_TO_DEG: num(180 / Math.PI, T.double),
      CHANGE: num(2), FALLING: num(3), RISING: num(4),
    };
    for (const p of PINS) if (p.num !== null) for (const name of p.names) constants[name] = num(p.num);
    for (let i = 0; i <= 21; i++) constants[`D${i}`] = num(i);
    constants.A6 = num(27);
    constants.BTN = num(25);

    const macros: Builtins['macros'] = {
      SYSTEM_MODE: (a) => {
        this.systemMode = ['AUTOMATIC', 'SEMI_AUTOMATIC', 'MANUAL'][Number(a[0]?.v ?? 0)] ?? 'AUTOMATIC';
        this.connected = this.systemMode === 'AUTOMATIC';
      },
      SYSTEM_THREAD: () => {},
      STARTUP: () => {},
      PRODUCT_VERSION: () => {},
      PRODUCT_ID: () => {},
      SYSTEM_ENABLE: () => {},
      using: () => {},
    };

    return {
      functions,
      objects,
      constants,
      classes,
      macros,
      include: (name) => {
        const base = name.split('/').pop()!;
        if (['Particle.h', 'application.h', 'Arduino.h', 'math.h', 'stdio.h', 'stdlib.h', 'string.h', 'Servo.h'].includes(base)) {
          if (base === 'Arduino.h') return { LED_BUILTIN: num(7) };
          return {};
        }
        if (base === 'pitches.h') {
          const out: Record<string, Val> = {};
          for (const [k, v] of Object.entries(PITCHES)) out[k] = num(v);
          return out;
        }
        return null;
      },
      afterLoop: () => this.afterLoop(),
    };
  }

  /** Lessons with an ultrasonic sensor install a function that answers pulseIn(). */
  pulseSource: ((pin: number, level: number) => number) | null = null;
}

function isFlag(v: Val): boolean {
  return v.t.k === 'int' && [0, 1, 2, 8].includes(Number(v.v));
}

function readChars(ref: LRef): string {
  const raw = ref.get();
  return raw instanceof CharBuf ? raw.s : String(raw ?? '');
}

function writeChars(ref: LRef, s: string, line: number) {
  const raw = ref.get();
  if (raw instanceof CharBuf) {
    if (s.length >= raw.size) {
      throw new SimError(`buffer overflow: ${s.length + 1} characters don't fit in char[${raw.size}]`, line,
        'On a real Photon 2 this overwrites other memory. Make the array bigger or use snprintf with sizeof(buffer).');
    }
    raw.s = s;
    return;
  }
  if (ref.t.k === 'String') {
    ref.set(s);
    return;
  }
  throw new SimError('expected a char array to write into', line);
}

