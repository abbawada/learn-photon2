// Runs a sketch against the simulated board in step with real time, including the Photon 2's
// flash-and-connect status LED sequence.
import { Circuit, Part } from './circuit';
import { Device } from './device';
import { Diagnostic, Interpreter, Yield } from './interpreter';
import { SimError } from './types';

export type StatusLed =
  | 'off'
  | 'breathing-cyan' // connected to the Particle Cloud
  | 'blink-magenta' // receiving new firmware
  | 'blink-green' // connecting to Wi-Fi
  | 'fast-cyan' // connecting to the cloud
  | 'breathing-white' // running, cloud off (SEMI_AUTOMATIC / MANUAL)
  | 'sos-red'; // crashed

export type RunState = 'idle' | 'flashing' | 'running' | 'crashed' | 'error';

export interface RunnerOptions {
  quick?: boolean;
  bootAnimation?: boolean;
}

const STMT_US = 1; // virtual cost of one statement
const SLICE = 400; // statements between clock updates

export class Runner {
  circuit: Circuit;
  device!: Device;
  interp!: Interpreter;
  state: RunState = 'idle';
  status: StatusLed = 'breathing-cyan';
  diagnostics: Diagnostic[] = [];
  runtimeWarnings: Diagnostic[] = [];
  crash: Diagnostic | null = null;
  speed = 1;
  /** wall-clock ms the interpreter may use per frame before the clock skips ahead */
  cpuBudgetMs = 7;
  /** ms since the current run started (real time, scaled) */
  private gen: Generator<Yield, void, void> | null = null;
  private targetUs = 0;
  private waitUntilUs: number | null = null;
  private bootLeftMs = 0;
  private bootTotalMs = 0;
  private code = '';
  version = 0;
  /** line currently executing (for the editor highlight) */
  line = 0;
  onSystem: (text: string) => void = () => {};

  constructor(parts: Part[]) {
    this.circuit = new Circuit(parts);
    this.fresh();
  }

  private fresh() {
    this.interp = new Interpreter(null as never);
    this.device = new Device(this.circuit, this.interp);
    this.interp.builtins = this.device.builtins();
    this.interp.onWarn = (d) => {
      if (this.runtimeWarnings.length < 30) this.runtimeWarnings.push(d);
      this.device.write(`⚠ line ${d.line}: ${d.message}`, 'warn');
      this.version++;
    };
    for (const pin of this.circuit.drives.keys()) this.circuit.drives.delete(pin);
    this.circuit.markDirty();
  }

  /** Compile only (no run). */
  check(code: string): Diagnostic[] {
    const ip = new Interpreter(null as never);
    const dev = new Device(new Circuit([]), ip);
    ip.builtins = dev.builtins();
    return ip.compile(code);
  }

  start(code: string, opts: RunnerOptions = {}): boolean {
    this.stop();
    this.code = code;
    this.fresh();
    this.runtimeWarnings = [];
    this.crash = null;
    this.diagnostics = this.interp.compile(code);
    this.version++;
    if (this.interp.hasErrors) {
      this.state = 'error';
      this.status = 'breathing-cyan';
      return false;
    }
    const boot = opts.bootAnimation === false ? 0 : opts.quick ? 450 : 1500;
    this.bootLeftMs = boot;
    this.bootTotalMs = boot;
    this.state = 'flashing';
    this.status = boot ? 'blink-magenta' : 'breathing-cyan';
    this.device.write(opts.quick ? 'Flashing your change…' : 'Compiling for Photon 2 (Device OS 6.4.1)…', 'sys');
    if (!boot) this.begin();
    return true;
  }

  private begin() {
    this.state = 'running';
    this.status = this.device.systemMode === 'AUTOMATIC' ? 'breathing-cyan' : 'breathing-white';
    this.device.write('Flashed. Your code is running.', 'sys');
    this.gen = this.interp.main();
    this.targetUs = 0;
    this.device.timeUs = 0;
    this.waitUntilUs = null;
    this.version++;
  }

  stop() {
    this.gen = null;
    if (this.state === 'running' || this.state === 'flashing') {
      this.device?.write('Stopped.', 'sys');
    }
    this.state = 'idle';
    this.status = 'breathing-cyan';
    // release every pin, like a board running empty firmware
    if (this.device) {
      for (const [n, s] of this.device.pins) {
        s.mode = null;
        s.out = 0;
        s.pwm = null;
        s.tone = null;
        s.servo = null;
        this.circuit.setDrive(n, { mode: 'in', level: 0, pwm: null });
      }
    }
    this.circuit.markDirty();
    this.version++;
  }

  reset() {
    if (!this.code) return;
    this.start(this.code, { quick: true });
  }

  /** Advance by dtMs of real time. */
  tick(dtMs: number) {
    dtMs = Math.min(dtMs, 100);
    if (this.state === 'flashing') {
      const before = this.bootLeftMs;
      this.bootLeftMs -= dtMs;
      const elapsed = this.bootTotalMs - this.bootLeftMs;
      const frac = elapsed / this.bootTotalMs;
      if (frac < 0.45) this.status = 'blink-magenta';
      else if (frac < 0.75) {
        if (before > this.bootTotalMs * 0.55) this.device.write(this.bootTotalMs > 1000 ? 'Flashing over USB… done. Restarting.' : 'Restarting.', 'sys');
        this.status = 'blink-green';
      } else this.status = 'fast-cyan';
      if (this.bootLeftMs <= 0) this.begin();
      this.version++;
      return;
    }
    if (this.state !== 'running' || !this.gen) return;
    this.targetUs += dtMs * 1000 * this.speed;
    const dev = this.device;
    const ip = this.interp;
    const t0 = performance.now();
    try {
      for (;;) {
        if (this.waitUntilUs !== null) {
          if (this.waitUntilUs > this.targetUs) {
            dev.timeUs = Math.max(dev.timeUs, this.targetUs);
            break;
          }
          dev.timeUs = this.waitUntilUs;
          this.waitUntilUs = null;
          dev.tick();
        }
        if (dev.timeUs >= this.targetUs) break;
        ip.steps = 0;
        ip.budget = SLICE;
        const r = this.gen.next();
        this.line = ip.line;
        if (dev.resetRequested) {
          dev.resetRequested = false;
          this.device.write('System.reset() called: restarting.', 'sys');
          this.start(this.code, { quick: true });
          return;
        }
        if (r.done) {
          this.state = 'idle';
          break;
        }
        const y = r.value;
        if (y.k === 'delay') {
          dev.timeUs += ip.steps * STMT_US;
          this.waitUntilUs = dev.timeUs + y.us;
          continue;
        }
        // budget used up
        dev.timeUs += SLICE * STMT_US;
        dev.tick();
        if (performance.now() - t0 > this.cpuBudgetMs) {
          // the program is busy-looping; let the clock catch up with real time
          dev.timeUs = Math.max(dev.timeUs, this.targetUs);
          break;
        }
      }
    } catch (e) {
      this.handleCrash(e);
    }
    this.version++;
  }

  private handleCrash(e: unknown) {
    this.gen = null;
    const err = e instanceof SimError ? e : new SimError(String((e as Error)?.message ?? e), this.interp.line);
    const isOverflow = /stack overflow|buffer overflow/.test(err.message);
    this.crash = { line: err.line || this.interp.line, col: 1, message: err.message, hint: err.hint, severity: 'error' };
    if (isOverflow) {
      this.state = 'crashed';
      this.status = 'sos-red';
      this.device.write(`Crash on line ${this.crash.line}: ${err.message}. The status LED blinks red (SOS) and the board restarts.`, 'warn');
    } else {
      this.state = 'error';
      this.status = 'breathing-cyan';
      this.device.write(`Error on line ${this.crash.line}: ${err.message}`, 'warn');
    }
    this.version++;
  }

  get bootFraction(): number {
    if (this.state !== 'flashing' || !this.bootTotalMs) return 1;
    return 1 - this.bootLeftMs / this.bootTotalMs;
  }
}
