import { describe, expect, it } from 'vitest';
import { Runner } from '../src/sim/runner';
import type { Part } from '../src/sim/circuit';

const HEADER = `#include "Particle.h"
SYSTEM_MODE(AUTOMATIC);
SYSTEM_THREAD(ENABLED);
SerialLogHandler logHandler(LOG_LEVEL_WARN);
`;

function run(code: string, ms: number, parts: Part[] = [], during?: (r: Runner, t: number) => void) {
  const r = new Runner(parts);
  r.cpuBudgetMs = Infinity;
  const ok = r.start(code, { bootAnimation: false });
  if (!ok) return { r, out: '', diags: r.diagnostics };
  for (let t = 0; t < ms; t += 10) {
    during?.(r, t);
    r.tick(10);
  }
  const out = r.device.serial.filter((l) => l.kind === 'out').map((l) => l.text).join('\n');
  return { r, out, diags: r.diagnostics };
}

function evalPrint(body: string) {
  const code = `${HEADER}
void setup() { Serial.begin(9600); ${body} }
void loop() { delay(1000); }`;
  return run(code, 50);
}

describe('C++ semantics', () => {
  it('truncates integer division like the professor\'s example', () => {
    const { out } = evalPrint(`int potVal = 3039; int bad = potVal / 4095 * 255; int good = float(potVal) / 4095 * 255; Serial.println(bad); Serial.println(good);`);
    expect(out).toBe('0\n189');
  });

  it('formats String(float) with 6 decimals and Serial.print(float) with 2', () => {
    const { out } = evalPrint(`float t = 72.5; Serial.println("tempF = " + String(t)); Serial.println(t); Serial.println(t, 1);`);
    expect(out).toBe('tempF = 72.500000\n72.50\n72.5');
  });

  it('joins text with String() and shows pointer math for "text" + number', () => {
    const { out, r } = evalPrint(`int v = 3; Serial.println("potVal = " + String(v) + ", ok"); Serial.println("Value: " + v);`);
    expect(out).toBe('potVal = 3, ok\nue: ');
    expect(r.runtimeWarnings.some((w) => w.message.includes('moves a pointer'))).toBe(true);
  });

  it('wraps 8-bit and 32-bit integers', () => {
    const { out } = evalPrint(`byte b = 250; b = b + 10; int big = 2147483647; big = big + 1; unsigned long u = 0; u = u - 1; Serial.println(b); Serial.println(big); Serial.println(u);`);
    expect(out).toBe('4\n-2147483648\n4294967295');
  });

  it('supports printf-style output, hex, and bools', () => {
    const { out } = evalPrint(`Serial.printlnf("x=%d y=%.1f s=%s", 42, 3.14159, "hi"); Serial.println(255, HEX); Serial.println(true);`);
    expect(out).toBe('x=42 y=3.1 s=hi\nFF\n1');
  });

  it('runs arrays, sizeof, for loops, switch and enums', () => {
    const { out } = evalPrint(`
      int notes[] = {262, 294, 330};
      int n = sizeof(notes) / sizeof(notes[0]);
      int sum = 0;
      for (int i = 0; i < n; i++) sum += notes[i];
      enum State { RED, GREEN, YELLOW };
      State s = GREEN;
      switch (s) { case RED: Serial.println("r"); break; case GREEN: Serial.println("g"); case YELLOW: Serial.println("y"); break; }
      Serial.println(n); Serial.println(sum);`);
    expect(out).toBe('g\ny\n3\n886');
  });

  it('supports structs, references, and String methods', () => {
    const code = `${HEADER}
struct Note { int pitch; int beats; };
void twice(int &x) { x = x * 2; }
void setup() {
  Serial.begin(9600);
  Note song[] = {{262, 4}, {294, 2}};
  int v = song[1].pitch;
  twice(v);
  String cmd = "  LED ON ";
  cmd.trim();
  cmd.toLowerCase();
  Serial.println(v);
  Serial.println(cmd);
  Serial.println(cmd.length());
  Serial.println(String("42").toInt() + 1);
}
void loop() {}`;
    const { out } = run(code, 30);
    expect(out).toBe('588\nled on\n6\n43');
  });
});

describe('compile errors students hit', () => {
  it('requires functions to be defined before they are called', () => {
    const code = `${HEADER}
void setup() { changeColor(1); }
void loop() {}
void changeColor(int c) {}`;
    const { diags } = run(code, 10);
    const e = diags.find((d) => d.severity === 'error')!;
    expect(e.message).toBe("'changeColor' was not declared in this scope");
    expect(e.hint).toMatch(/defined further down/);
    expect(e.line).toBe(6);
  });

  it('suggests close names and explains LED_BUILTIN', () => {
    const code = `${HEADER}
const int PIN_LED = D2;
void setup() { pinMode(PIN_LEDD, OUTPUT); pinMode(LED_BUILTIN, OUTPUT); }
void loop() {}`;
    const { diags } = run(code, 10);
    const msgs = diags.map((d) => d.message + ' ' + (d.hint ?? ''));
    expect(msgs.some((m) => m.includes("'PIN_LEDD' was not declared") && m.includes("Did you mean 'PIN_LED'"))).toBe(true);
    expect(msgs.some((m) => m.includes("'LED_BUILTIN' was not declared"))).toBe(true);
  });

  it('reports a missing semicolon on the right line', () => {
    const code = `${HEADER}
void setup() {
  pinMode(D7, OUTPUT)
}
void loop() {}`;
    const { diags } = run(code, 10);
    expect(diags[0].message).toBe("expected ';' after ')'");
    expect(diags[0].line).toBe(7);
  });

  it('flags typos in Serial methods and = inside if', () => {
    const code = `${HEADER}
int x = 0;
void setup() { Serial.printn("hi"); }
void loop() { if (x = 5) { x = 0; } }`;
    const { diags } = run(code, 10);
    expect(diags.some((d) => d.message.includes("no member named 'printn'") && d.hint?.includes('println'))).toBe(true);
    expect(diags.some((d) => d.severity === 'warning' && d.hint?.includes('=='))).toBe(true);
  });

  it('needs setup and loop', () => {
    const { diags } = run(`void setup() {}`, 10);
    expect(diags.some((d) => d.message.includes("undefined reference to 'loop()'"))).toBe(true);
  });
});

const ledParts = (ohms = 220): Part[] => [
  { id: 'w-sig', type: 'wire', from: 'J14', to: 'C27', color: 'green' },
  { id: 'r1', type: 'resistor', ohms, a: 'D27', b: 'F27' },
  { id: 'led1', type: 'led', color: 'red', anode: 'G27', cathode: 'G28' },
  { id: 'w-gnd', type: 'wire', from: 'F28', to: 'B-23', color: 'black' },
  { id: 'w-3v3', type: 'wire', from: 'A2', to: 'B+1', color: 'red' },
  { id: 'w-g', type: 'wire', from: 'A4', to: 'B-3', color: 'black' },
];

describe('board and circuit', () => {
  it('blinks D2 with the right timing and lights the LED through 220 Ω', () => {
    const code = `${HEADER}
const int PIN_LED = D2;
void setup() { pinMode(PIN_LED, OUTPUT); }
void loop() { digitalWrite(PIN_LED, HIGH); delay(500); digitalWrite(PIN_LED, LOW); delay(500); }`;
    let onSamples = 0;
    let maxI = 0;
    const { r } = run(code, 2000, ledParts(), (rr) => {
      const res = rr.circuit.result();
      const i = res.current.get('led1') ?? 0;
      maxI = Math.max(maxI, i);
      if ((res.led.get('led1') ?? 0) > 0.3) onSamples++;
    });
    expect(r.state).toBe('running');
    const toggles = r.device.pinChanges.filter((c) => c.pin === 2).length;
    expect(toggles).toBeGreaterThanOrEqual(3);
    expect(toggles).toBeLessThanOrEqual(5);
    expect(onSamples).toBeGreaterThan(80);
    expect(onSamples).toBeLessThan(120);
    // (3.3 - 1.75) / (220 + 12 + 40) ≈ 5.7 mA
    expect(maxI).toBeGreaterThan(0.0050);
    expect(maxI).toBeLessThan(0.0062);
  });

  it('dims the LED with a 10 kΩ resistor', () => {
    const code = `${HEADER}
void setup() { pinMode(D2, OUTPUT); digitalWrite(D2, HIGH); }
void loop() {}`;
    const { r } = run(code, 50, ledParts(10000));
    const i = r.circuit.result().current.get('led1')!;
    expect(i).toBeGreaterThan(0.00012);
    expect(i).toBeLessThan(0.00017);
  });

  it('warns when digitalWrite runs without pinMode and when PWM is on the wrong pin', () => {
    const code = `${HEADER}
void setup() { digitalWrite(D2, HIGH); analogWrite(D3, 128); }
void loop() {}`;
    const { r } = run(code, 30, ledParts());
    expect(r.runtimeWarnings.some((w) => w.hint?.includes('pinMode(D2, OUTPUT)'))).toBe(true);
    expect(r.runtimeWarnings.some((w) => w.message.includes("D3 can't do PWM"))).toBe(true);
  });

  it('reads a potentiometer as 0 to 4095', () => {
    const parts: Part[] = [
      { id: 'w-3v3', type: 'wire', from: 'A2', to: 'B+1', color: 'red' },
      { id: 'w-g', type: 'wire', from: 'A4', to: 'B-3', color: 'black' },
      { id: 'pot', type: 'pot', pins: ['B22', 'B23', 'B24'] },
      { id: 'w1', type: 'wire', from: 'A22', to: 'B+18', color: 'red' },
      { id: 'w2', type: 'wire', from: 'A24', to: 'B-20', color: 'black' },
      { id: 'w3', type: 'wire', from: 'A23', to: 'B5', color: 'blue' },
    ];
    const code = `${HEADER}
void setup() { Serial.begin(9600); pinMode(A0, INPUT); }
void loop() { Serial.println(analogRead(A0)); delay(100); }`;
    const { r } = run(code, 250, parts, (rr, t) => {
      rr.circuit.setInput('knob', 'pot', t < 120 ? 0.5 : 1);
    });
    const vals = r.device.serial.filter((l) => l.kind === 'out').map((l) => Number(l.text));
    expect(Math.abs(vals[0] - 2048)).toBeLessThan(8);
    expect(vals[vals.length - 1]).toBeGreaterThan(4085);
  });

  it('counts button presses with a pull-up latch', () => {
    const parts: Part[] = [
      { id: 'w-3v3', type: 'wire', from: 'A2', to: 'B+1', color: 'red' },
      { id: 'w-g', type: 'wire', from: 'A4', to: 'B-3', color: 'black' },
      { id: 'w-up', type: 'wire', from: 'A19', to: 'B+16', color: 'red' },
      { id: 'r-up', type: 'resistor', ohms: 10000, a: 'B19', b: 'B24' },
      { id: 'btn', type: 'button', a: ['F24', 'E24'], b: ['F26', 'E26'] },
      { id: 'w-bg', type: 'wire', from: 'A26', to: 'B-22', color: 'black' },
      { id: 'w-sig', type: 'wire', from: 'J14', to: 'J24', color: 'blue' },
    ];
    const code = `${HEADER}
const int PIN_BUTTON = D2;
int prevButtonVal = HIGH;
int counter = 0;
void setup() { pinMode(PIN_BUTTON, INPUT); Serial.begin(9600); }
void loop() {
  int currButtonVal = digitalRead(PIN_BUTTON);
  if (prevButtonVal == HIGH && currButtonVal == LOW) {
    counter = counter + 1;
    Serial.println("counter = " + String(counter));
  }
  prevButtonVal = currButtonVal;
}`;
    const { out } = run(code, 1000, parts, (rr, t) => {
      const pressed = (t >= 100 && t < 200) || (t >= 400 && t < 450) || (t >= 700 && t < 900);
      rr.circuit.setInput('pressed', 'btn', pressed);
    });
    expect(out).toBe('counter = 1\ncounter = 2\ncounter = 3');
  });

  it('reads a floating input as noise', () => {
    const code = `${HEADER}
void setup() { pinMode(D5, INPUT); Serial.begin(9600); }
void loop() { Serial.print(digitalRead(D5)); delay(50); }`;
    const { r } = run(code, 3000, []);
    const s = r.device.pendingText + r.device.serial.map((l) => l.text).join('');
    expect(s).toMatch(/0/);
    expect(s).toMatch(/1/);
  });
});

describe('timing and cloud', () => {
  it('multitasks two LEDs with millis()', () => {
    const code = `${HEADER}
const int PIN_LED1 = D3;
const int PIN_LED2 = D4;
unsigned long prevMillisLed1 = 0;
const unsigned long INTERVAL_LED1 = 300;
bool led1State = false;
unsigned long prevMillisLed2 = 0;
const unsigned long INTERVAL_LED2 = 146;
bool led2State = false;
void setup() { pinMode(PIN_LED1, OUTPUT); pinMode(PIN_LED2, OUTPUT); }
void loop() {
  unsigned long currMillis = millis();
  if (currMillis - prevMillisLed1 >= INTERVAL_LED1) {
    prevMillisLed1 = currMillis;
    led1State = !led1State;
    digitalWrite(PIN_LED1, led1State);
  }
  if (currMillis - prevMillisLed2 >= INTERVAL_LED2) {
    prevMillisLed2 = currMillis;
    led2State = !led2State;
    digitalWrite(PIN_LED2, led2State);
  }
}`;
    const { r } = run(code, 3000);
    const c3 = r.device.pinChanges.filter((c) => c.pin === 3).length;
    const c4 = r.device.pinChanges.filter((c) => c.pin === 4).length;
    expect(c3).toBeGreaterThanOrEqual(9);
    expect(c3).toBeLessThanOrEqual(10);
    expect(c4).toBeGreaterThanOrEqual(19);
    expect(c4).toBeLessThanOrEqual(21);
  });

  it('rate-limits Particle.publish to about one per second after a burst of four', () => {
    const code = `${HEADER}
int n = 0;
void setup() {}
void loop() { Particle.publish("count", String(n++)); delay(200); }`;
    const { r } = run(code, 5000);
    const sent = r.device.events.filter((e) => e.sent).length;
    const dropped = r.device.events.filter((e) => !e.sent).length;
    expect(sent).toBeGreaterThanOrEqual(8);
    expect(sent).toBeLessThanOrEqual(10);
    expect(dropped).toBeGreaterThan(10);
    expect(r.runtimeWarnings.some((w) => w.message.includes('1 event per second'))).toBe(true);
  });

  it('calls a cloud function from the console', async () => {
    const code = `${HEADER}
int ledToggle(String command) {
  if (command == "on") { digitalWrite(D7, HIGH); return 1; }
  digitalWrite(D7, LOW);
  return 0;
}
void setup() { pinMode(D7, OUTPUT); Particle.function("led", ledToggle); }
void loop() { delay(10); }`;
    const r = new Runner([]);
    r.cpuBudgetMs = Infinity;
    r.start(code, { bootAnimation: false });
    r.tick(20);
    const p = r.device.callFunction('led', 'on');
    r.tick(30);
    expect(await p).toBe(1);
    expect(r.device.pins.get(7)!.out).toBe(1);
  });

  it('crashes with SOS on runaway recursion', () => {
    const code = `${HEADER}
int down(int x) { return down(x + 1); }
void setup() { down(0); }
void loop() {}`;
    const { r } = run(code, 50);
    expect(r.state).toBe('crashed');
    expect(r.status).toBe('sos-red');
  });
});
