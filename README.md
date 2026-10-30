# Learn Photon 2

Interactive 3D lessons for **TAC 348: Making Smart Devices** (USC). Each lesson wires a real TAC 348
circuit on a 3D breadboard, laid out like the course's Fritzing diagrams, and runs Photon 2 code in the
browser: students edit the C++, press Run, and watch the LEDs, serial monitor and Particle Console respond.

## Lessons (TAC 348 weeks 1–4)

| # | Week | Lesson | Pins and parts |
|---|------|--------|----------------|
| 1 | 1 | Meet the Photon 2 | Board tour; blink the D7 LED |
| 2 | 1 | Blink an LED | D2 → 220 Ω → LED |
| 3 | 2 | Read a knob | 10 kΩ pot on A0, serial monitor |
| 4 | 2 | Dim an LED with PWM | Pot on A0 sets PWM on A2 (int vs float division) |
| 5 | 3 | Push a button | D2 with 10 kΩ pull-up, latch counter, D7 LED |
| 6 | 3 | Mix colors | Common-cathode RGB LED on SCL, MISO, MOSI; `setColor()` |
| 7 | 4 | Multitask with millis() | LEDs on D3 and D4 at 300 ms / 146 ms, button on D2 |
| 8 | 4 | Sense light | Photoresistor + 4.7 kΩ on A1, RGB status on A2, A5, MOSI; flashlight and room lights |
| 9 | 4 | Publish to the cloud | `Particle.publish()` every 2 s, `Particle.variable()`, rate limit |

Every lesson's code compiles for a real Photon 2 with Device OS 6.4.1 and no warnings
(`scripts/compile-lessons.sh`).

## How the simulation works

- **C++ interpreter** (`src/sim/`): lexer, parser and a generator-based interpreter for the C++ that
  Photon 2 sketches use: globals, functions, references, arrays, structs, enums, `switch`, `String`,
  `printf`-style formatting. Semantics follow Device OS 6.4.1 as checked against its source: 32-bit `int`,
  integer division truncates, `String(float)` prints 6 decimals and `Serial.print(float)` prints 2,
  real pin numbers, PWM pins (D1, A2, A5, MISO, MOSI) and analog pins (A0, A1, A2, A5, D0, D1).
  Compile errors use GCC's wording with a plain-English hint (declare-before-use, typos with
  "Did you mean…", missing semicolons with the right line).
- **Board** (`src/sim/device.ts`): pins, USB serial, `SerialLogHandler`, `Particle.publish/variable/function`
  with the 1-per-second rate limit, `millis()`, `tone()`, `Servo`, `Time`, `WiFi`, `System`.
  Mistakes behave as on hardware, with a warning: `digitalWrite` without `pinMode`, PWM on a non-PWM
  pin, floating inputs that read noise, runaway recursion that crashes with the red SOS blink.
- **Circuit** (`src/sim/circuit.ts`): nodal analysis of the breadboard. Holes, strips, rails, wires and
  parts become a conductance matrix; LEDs are piecewise-linear diodes; PWM brightness follows the duty
  cycle. That is why a 10 kΩ resistor really dims the LED and a blue LED is dimmer at 3.3 V.
- **Scene** (`src/scene/`): React Three Fiber. The Photon 2 sits in rows C and I of a half-size
  breadboard with RST in column 1, exactly as in the course diagrams; `layout.ts` maps holes to 3D.

## Run it

```bash
npm install
npm run dev          # http://localhost:5173
npm test             # 22 interpreter, board and circuit tests
npm run build        # static site in dist/
```

Browser checks (need `npm run dev -- --port 5188` running and `npx playwright install chromium`):

```bash
node scripts/e2e.mjs test-results      # 14 interaction checks: 3D button, knob, flashlight, cloud, errors
node scripts/thumbs.mjs                # re-render lesson-card thumbnails into public/thumbs
node scripts/shot.mjs out.png --hash blink --run --wait 2500   # screenshot + console report
```

Real-toolchain compile of every lesson (needs the Particle toolchain in `~/.particle/toolchains`):

```bash
scripts/compile-lessons.sh
```

## Add a lesson

1. Add an entry to `LESSONS` in `src/lessons/index.ts`: title, week, text for the four tabs, the code,
   and `parts` placed by breadboard hole (`'G27'`, rails like `'B-23'`). Hotspot labels take a 3D point;
   `above(hole, height)` and `onBoard(x, height, z)` help.
2. New component types need a circuit model in `src/sim/circuit.ts`, a 3D view in
   `src/scene/parts/Components.tsx`, and a schematic in `src/ui/Schematic.tsx`.
3. Run `npm test`, `scripts/compile-lessons.sh` and `node scripts/e2e.mjs`.

## Credits and license

Lesson content adapts TAC 348 course materials by Rob Parke
([makingsmartdevices.com](https://makingsmartdevices.com), CC BY-NC-SA 4.0) and is shared under the same
license. The interaction design is inspired by Learn Arduino by Dilum Sanjaya; all code, models and
artwork here are original. Not affiliated with Particle Industries; Photon 2 is their product name.
