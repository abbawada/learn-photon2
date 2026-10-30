// TAC 348 weeks 1-4 as interactive lessons. Pins and wiring follow the course's Fritzing diagrams
// (makingsmartdevices.com/reference) and the in-class exercises.
import type { Lesson } from './types';
import type { Part } from '../sim/circuit';
import { colX, holeV, TOP, BOARD, BOARD_TOP } from '../scene/layout';

// SYSTEM_THREAD(ENABLED) is left out: it is the default since Device OS 6.2, and the compiler
// warns that the line is no longer needed.
const HEADER = `#include "Particle.h"
SYSTEM_MODE(AUTOMATIC);
SerialLogHandler logHandler(LOG_LEVEL_WARN);
`;

const REF = 'https://makingsmartdevices.com/reference';

/** The 3V3 and GND jumpers to the bottom rails that every TAC 348 circuit starts with. */
const POWER: Part[] = [
  { id: 'w-3v3', type: 'wire', from: 'A2', to: 'B+2', color: 'red' },
  { id: 'w-gnd', type: 'wire', from: 'A4', to: 'B-4', color: 'black' },
];

/** Position on the Photon 2, in board-local coordinates. */
const onBoard = (x: number, dy: number, z: number): [number, number, number] => [BOARD.cx + x, BOARD_TOP + dy, BOARD.cz + z];
const above = (hole: string, dy: number, dz = 0): [number, number, number] => {
  const [x, , z] = holeV(hole);
  return [x, TOP + dy, z + dz];
};

const potParts: Part[] = [
  { id: 'pot', type: 'pot', pins: ['B22', 'B23', 'B24'] },
  { id: 'w-pot-3v3', type: 'wire', from: 'A22', to: 'B+18', color: 'red' },
  { id: 'w-pot-gnd', type: 'wire', from: 'A24', to: 'B-20', color: 'black' },
  { id: 'w-wiper', type: 'wire', from: 'A23', to: 'B5', color: 'blue' },
];

const ledOnCol27 = (sigFrom: string, sigColor: string, via?: [number, number][]): Part[] => [
  { id: 'w-sig', type: 'wire', from: sigFrom, to: 'C27', color: sigColor, via },
  { id: 'r1', type: 'resistor', ohms: 220, a: 'D27', b: 'F27', cycle: [220, 330, 1000, 10000] },
  { id: 'led1', type: 'led', color: 'red', anode: 'G27', cathode: 'G28', colors: ['red', 'yellow', 'green', 'blue', 'white'] },
  { id: 'w-led-gnd', type: 'wire', from: 'F28', to: 'B-23', color: 'black' },
];

const buttonParts: Part[] = [
  { id: 'w-up', type: 'wire', from: 'A19', to: 'B+16', color: 'red' },
  { id: 'r-up', type: 'resistor', ohms: 10000, a: 'B19', b: 'B24' },
  { id: 'btn', type: 'button', a: ['F24', 'E24'], b: ['F26', 'E26'], color: 'red' },
  { id: 'w-btn-gnd', type: 'wire', from: 'A26', to: 'B-22', color: 'black' },
  { id: 'w-btn', type: 'wire', from: 'J14', to: 'J24', color: 'blue' },
];

const meetHotspots = [
  { id: 'usb', label: 'USB port', at: onBoard(-9.6, 0.9, 0), card: [-30, -135] as [number, number], text: 'Micro-USB powers the board, flashes your code, and carries Serial messages to your computer.' },
  { id: 'd7', label: 'Blue LED on D7', at: onBoard(-9.0, 0.3, -2.2), text: 'A tiny LED wired to pin D7. The code on the right blinks it.' },
  { id: 'status', label: 'Status LED', at: onBoard(-2.64, 0.4, 0), card: [90, -175] as [number, number], text: 'Shows what the board is doing. Breathing cyan means it is online with the Particle Cloud.' },
  { id: 'mcu', label: 'Microcontroller', at: onBoard(2.7, 0.8, -1.2), card: [150, -95] as [number, number], text: 'Realtek RTL8721DM: a 200 MHz ARM Cortex-M33 with Wi-Fi and Bluetooth. It runs your code.' },
  { id: 'buttons', label: 'RESET and MODE', at: onBoard(-2.64, 0.7, 1.75), card: [-60, 120] as [number, number], text: 'RESET restarts your code. Holding MODE for 3 seconds puts the board in setup mode (blinking blue).' },
  { id: 'pins', label: 'Header pins', at: onBoard(4.5, 0.3, 4.0), card: [120, 95] as [number, number], text: 'Connect your circuits: D pins for digital, A pins for analog, 3V3 and GND for power. Signals are 3.3 V, not 5 V.' },
  { id: 'lipo', label: 'Battery connector', at: onBoard(-5.35, 1.8, -3.2), text: 'Plug in a 3.7 V LiPo battery here. USB charges it; the CHG LED is on while charging.' },
  { id: 'ant', label: 'Antenna', at: onBoard(7.6, 0.2, 1.3), text: 'The built-in chip antenna (and the J1 connector for an external one) carry Wi-Fi and Bluetooth.' },
  { id: 'breadboard', label: 'Breadboard', at: [2.5, TOP + 0.3, 7.0] as [number, number, number], text: 'Each short column of 5 holes is connected underneath. The long rails along the edges carry 3.3 V (+) and GND (−).' },
];

export const LESSONS: Lesson[] = [
  // ------------------------------------------------------------------ week 1
  {
    id: 'meet',
    week: 1,
    title: 'Meet the Photon 2',
    card: 'Meet the Photon 2',
    hero: 'board',
    summary:
      'The Particle Photon 2 is the microcontroller you use all semester: a small Wi-Fi and Bluetooth computer that runs your C++ code and talks to the Particle Cloud. It plugs straight into the breadboard.',
    bullets: [
      { icon: 'chip', text: '200 MHz ARM Cortex-M33 with 3 MB of RAM' },
      { icon: 'wifi', text: 'Wi-Fi (2.4 and 5 GHz) and Bluetooth LE built in' },
      { icon: 'cursor', text: 'Click the labels on the board to see what each part does' },
    ],
    wiring: [
      { pin: 'D0–D10', to: 'Digital pins', does: 'Read buttons, drive LEDs. D1 also does PWM.' },
      { pin: 'A0, A1, A2, A5', to: 'Analog pins', does: 'Read 0–3.3 V as 0–4095. A2 and A5 also do PWM.' },
      { pin: 'MO, MI, SCK', to: 'SPI pins', does: 'Also normal pins; MO (MOSI) and MI (MISO) do PWM.' },
      { pin: 'SDA, SCL', to: 'I2C pins (D0, D1)', does: 'Talk to screens and sensors over two wires.' },
      { pin: '3V3', to: 'Power out', does: '3.3 V for sensors and LEDs, up to 500 mA.' },
      { pin: 'VUSB', to: 'Power out', does: '5 V from USB, for servos and 5 V parts.' },
      { pin: 'GND', to: 'Ground', does: 'Every circuit returns here.' },
    ],
    how: [
      'The first three lines start every project: include Particle.h, connect to the cloud automatically, and send log messages to the serial monitor. Older templates also say SYSTEM_THREAD(ENABLED); that is the default since Device OS 6.2, so the compiler now warns that it isn’t needed.',
      'setup() runs once when the board starts. pinMode(D7, OUTPUT) lets D7 drive the blue LED.',
      'loop() then repeats forever: HIGH turns the LED on, LOW turns it off, and delay(1000) waits one second in between.',
      'Press Run to flash the code. The status LED blinks magenta while new code arrives, then breathes cyan once the board is back online.',
    ],
    specs: [
      { k: 'Microcontroller', v: 'Realtek RTL8721DM, ARM Cortex-M33 at 200 MHz' },
      { k: 'Memory for your code', v: '3 MB RAM, 2 MB flash' },
      { k: 'Wireless', v: 'Wi-Fi 2.4 and 5 GHz, Bluetooth LE 5' },
      { k: 'Logic level', v: '3.3 V (pins are not 5 V tolerant)' },
      { k: 'Analog inputs', v: '6 pins, 12-bit (0–4095)' },
      { k: 'PWM pins', v: 'D1, A2, A5, MISO, MOSI' },
      { k: 'Pin current', v: '4 mA normal, 12 mA high drive' },
      { k: 'Size', v: '50.8 × 22.9 mm (Adafruit Feather layout)' },
    ],
    tries: [
      'Click a delay value in the code and pick 100: the LED blinks ten times faster.',
      'Click RESET on the board: your code starts again from setup().',
      'Delete pinMode(D7, OUTPUT); and run it: the serial monitor explains why the LED stays dark.',
    ],
    file: 'blink_d7.cpp',
    code: `${HEADER.replace('LOG_LEVEL_WARN', 'LOG_LEVEL_INFO')}
void setup() {
  // D7 is the small blue LED on the board
  pinMode(D7, OUTPUT);
}

void loop() {
  digitalWrite(D7, HIGH);   // LED on
  delay(1000);              // wait 1000 ms (1 second)
  digitalWrite(D7, LOW);    // LED off
  delay(1000);
}
`,
    parts: [],
    hotspots: meetHotspots,
    tunables: [{ match: 'delay(1000)', options: [100, 250, 500, 1000, 2000] }],
    camera: { target: [-8, 4.5, 0.5], zoom: 1.32, azimuth: 0.32, polar: 0.82 },
    refs: [
      { label: 'Photon 2 datasheet (Particle)', url: 'https://docs.particle.io/reference/datasheets/wi-fi/photon-2-datasheet/' },
      { label: 'TAC 348 week 1 schedule', url: 'https://makingsmartdevices.com/schedule.html#week_1' },
    ],
  },
  {
    id: 'blink',
    week: 1,
    title: 'Blink an LED',
    card: 'Blink an LED',
    hero: 'led',
    summary:
      'Your first circuit: an LED and a 220 Ω resistor on the breadboard, driven by pin D2. Switching the pin on and off with a pause in between makes it blink.',
    bullets: [
      { icon: 'bolt', text: 'Digital output with digitalWrite()' },
      { icon: 'resistor', text: 'Click the resistor to try other values' },
      { icon: 'led', text: 'Click the LED to change its color' },
    ],
    wiring: [
      { pin: 'D2', to: 'Wire → 220 Ω → LED long leg (+)', does: 'Your code switches it HIGH (3.3 V) and LOW (0 V).' },
      { pin: 'GND', to: 'Blue (−) rail → LED short leg (−)', does: 'Current returns to the board here.' },
      { pin: '3V3', to: 'Red (+) rail', does: 'Powers the rail for later circuits.' },
    ],
    how: [
      'const int PIN_LED = D2; gives the pin a readable name. TAC 348 code always starts with these pin labels.',
      'In setup(), pinMode(PIN_LED, OUTPUT) lets D2 drive current into the LED.',
      'loop() writes HIGH, waits, writes LOW, waits again. The two delays set the rhythm.',
      'A bigger resistor lets less current through: click the resistor, pick 10 kΩ, and watch the LED dim.',
    ],
    specs: [
      { k: 'LED', v: '5 mm red, about 1.8–2.0 V forward voltage' },
      { k: 'Resistor', v: '220 Ω (red-red-brown)' },
      { k: 'LED current', v: '(3.3 V − 2.0 V) ÷ 220 Ω ≈ 6 mA' },
      { k: 'HIGH / LOW', v: '3.3 V / 0 V' },
      { k: 'Pin limit', v: '4 mA normal drive, 12 mA high drive' },
    ],
    tries: [
      'Make it blink four times a second: each delay should be 125 ms.',
      'Click the LED to make it blue. Blue LEDs need about 3 V, so at 3.3 V they glow dimmer.',
      'Change PIN_LED to D3 and run it: the LED is still wired to D2, so it stays dark.',
    ],
    file: 'blink.cpp',
    code: `${HEADER}
// pin labels: give each pin a readable name
const int PIN_LED = D2;

void setup() {
  pinMode(PIN_LED, OUTPUT);     // D2 will drive the LED
}

void loop() {
  digitalWrite(PIN_LED, HIGH);  // 3.3 V: LED on
  delay(500);
  digitalWrite(PIN_LED, LOW);   // 0 V: LED off
  delay(500);
}
`,
    parts: [...POWER, ...ledOnCol27('J14', 'green', [[colX(14), -7.6], [14.7, -7.6], [14.7, 3.5]])],
    hotspots: [
      { id: 'led', label: 'LED', at: above('G27', 5.6, 0), part: 'led1', live: 'led:led1', text: 'Lights while D2 is HIGH. The long leg (+) goes to the resistor, the short leg (−) to GND.' },
      { id: 'res', label: '220 Ω resistor', at: above('E27', 1.9, 0), part: 'r1', text: 'Limits the current so the LED and the pin are safe. Click it to try other values.' },
      { id: 'd2', label: 'Pin D2', at: above('J14', 1.6), live: 'pin:D2', text: 'Your code switches this pin HIGH (3.3 V) and LOW (0 V).' },
      { id: 'gnd', label: 'GND rail', at: [12, TOP + 0.6, 8.55], text: 'The blue (−) rail is wired to GND (black wire on the left). The LED returns its current here.' },
    ],
    tunables: [{ match: 'delay(500)', options: [100, 125, 250, 500, 1000, 2000] }],
    camera: { target: [0, 3, 0], zoom: 1.12 },
    refs: [
      { label: 'TAC 348 reference: LEDs', url: `${REF}/leds/leds.html` },
      { label: 'Reading resistor color bands', url: `${REF}/general/reading_resistors_color_blind.html` },
    ],
  },
  // ------------------------------------------------------------------ week 2
  {
    id: 'knob',
    week: 2,
    title: 'Read a knob',
    card: 'Read a knob',
    hero: 'pot',
    summary:
      'A potentiometer is a resistor with a slider. Turning the knob moves the middle leg anywhere between 0 V and 3.3 V, and analog pin A0 turns that voltage into a number you can print.',
    bullets: [
      { icon: 'knob', text: 'Drag around the knob to turn it' },
      { icon: 'wave', text: 'analogRead() gives 0–4095 (12-bit)' },
      { icon: 'serial', text: 'Watch the numbers in the serial monitor' },
    ],
    wiring: [
      { pin: '3V3', to: 'Red (+) rail → knob left leg', does: 'Top of the voltage divider.' },
      { pin: 'A0', to: 'Knob middle leg (wiper)', does: 'Reads 0–3.3 V as 0–4095.' },
      { pin: 'GND', to: 'Blue (−) rail → knob right leg', does: 'Bottom of the divider.' },
    ],
    how: [
      "The knob's outer legs sit at 3.3 V and GND. The middle leg slides between them, so A0 sees anywhere from 0 V to 3.3 V.",
      'analogRead(PIN_POT) converts that voltage to a number: 0 V reads 0, 3.3 V reads 4095.',
      'potVal / 4095.0 has a decimal point, so C++ keeps the decimals. With plain 4095 it would do integer division and round down to 0.',
      'Serial.println() sends one line to the serial monitor over USB. String(voltage, 2) prints two decimals.',
    ],
    specs: [
      { k: 'Potentiometer', v: '10 kΩ trimpot with knob, about 270° of travel' },
      { k: 'ADC', v: '12-bit: 0–4095' },
      { k: 'Resolution', v: '3.3 V ÷ 4095 ≈ 0.8 mV per step' },
      { k: 'Analog pins', v: 'A0, A1, A2, A5, D0, D1' },
      { k: 'Serial', v: 'USB, Serial.begin(9600)' },
    ],
    tries: [
      'Turn the knob all the way each way: what are the smallest and largest readings?',
      'Change 4095.0 to 4095 and run it: the voltage reads 0.00 almost everywhere. That is integer division.',
      'Print a warning line when the reading goes above 3000.',
    ],
    file: 'read_knob.cpp',
    code: `${HEADER}
const int PIN_POT = A0;

void setup() {
  pinMode(PIN_POT, INPUT);
  Serial.begin(9600);
}

void loop() {
  // analogRead turns 0-3.3 V into a number from 0 to 4095 (12-bit ADC)
  int potVal = analogRead(PIN_POT);

  // turn the reading back into volts (4095.0 keeps the decimals)
  float voltage = potVal / 4095.0 * 3.3;

  Serial.println("potVal = " + String(potVal) + ", voltage = " + String(voltage, 2) + " V");
  delay(250);
}
`,
    parts: [...POWER, ...potParts],
    inputs: { knob: { pot: 0.62 } },
    hotspots: [
      { id: 'pot', label: 'Potentiometer', at: above('B25', 1.2, 0.2), part: 'pot', live: 'pin:A0', text: 'Drag around the knob to turn it. The middle leg slides between 0 V and 3.3 V.' },
      { id: 'a0', label: 'Pin A0', at: above('B5', 1.4), live: 'pin:A0', text: 'An analog input: it measures the voltage on the blue wire.' },
      { id: 'rails', label: '3.3 V and GND', at: [7.5, TOP + 1.8, 7.8], text: 'The knob’s outer legs go to the red (+) and blue (−) rails, so its ends sit at 3.3 V and 0 V.' },
    ],
    tunables: [{ match: 'delay(250)', options: [50, 100, 250, 500, 1000] }],
    refs: [
      { label: 'TAC 348 reference: Potentiometers', url: `${REF}/potentiometers/potentiometers.html` },
      { label: 'TAC 348 reference: Serial Monitor', url: `${REF}/serial_monitor/serial_monitor.html` },
    ],
  },
  {
    id: 'pwm',
    week: 2,
    title: 'Dim an LED with PWM',
    card: 'Dim an LED',
    hero: 'pwm',
    summary:
      'Pulse width modulation switches a pin on and off 500 times a second. Change how long it stays on in each cycle and the LED looks brighter or dimmer. Here the knob sets the brightness.',
    bullets: [
      { icon: 'wave', text: 'analogWrite() sets brightness, 0–255' },
      { icon: 'math', text: 'Scale 0–4095 down to 0–255' },
      { icon: 'warning', text: 'Watch out for integer division' },
    ],
    wiring: [
      { pin: 'A0', to: 'Knob middle leg', does: 'Reads the knob, 0–4095.' },
      { pin: 'A2', to: 'Yellow wire → 220 Ω → LED (+)', does: 'PWM output sets the brightness.' },
      { pin: '3V3 / GND', to: 'Rails → knob outer legs, LED (−)', does: 'Power for the knob, return path for the LED.' },
    ],
    how: [
      'analogWrite(PIN_LED, pwmVal) switches A2 on and off 500 times a second. pwmVal is how much of each cycle is on: 0 is always off, 255 always on.',
      'The knob reads 0–4095 but PWM takes 0–255, so the reading is scaled: potVal ÷ 4095 × 255.',
      'float(potVal) turns the whole number into a decimal first. Without it, potVal / 4095 is integer division and gives 0 for every reading below 4095.',
      'Only some Photon 2 pins can do PWM: D1, A2, A5, MISO, and MOSI.',
    ],
    specs: [
      { k: 'PWM resolution', v: '8-bit: 0–255' },
      { k: 'PWM frequency', v: '500 Hz (one cycle every 2 ms)' },
      { k: 'PWM pins', v: 'D1, A2, A5, MISO, MOSI' },
      { k: 'Example', v: '128 of 255 ≈ 50% on ≈ half brightness' },
      { k: 'Resistor', v: '220 Ω (red-red-brown)' },
    ],
    tries: [
      'Delete float( and its ) around potVal and run it: the LED stays off until the knob is all the way up.',
      'Change PIN_LED to D2: the warning shows that D2 cannot do PWM.',
      'Replace the math with map(potVal, 0, 4095, 0, 255).',
    ],
    file: 'dim_led.cpp',
    code: `${HEADER}
const int PIN_LED = A2;   // A2 can do PWM
const int PIN_POT = A0;

void setup() {
  pinMode(PIN_LED, OUTPUT);
  pinMode(PIN_POT, INPUT);
  Serial.begin(9600);
}

void loop() {
  int potVal = analogRead(PIN_POT);      // ADC: 0 - 4095

  // PWM only goes 0 - 255, so scale the reading down.
  // float() keeps the decimals: try removing it!
  int pwmVal = float(potVal) / 4095 * 255;

  analogWrite(PIN_LED, pwmVal);
  Serial.println("potVal = " + String(potVal) + ", pwmVal = " + String(pwmVal));
  delay(100);
}
`,
    parts: [...POWER, ...potParts, ...ledOnCol27('A7', 'yellow')],
    inputs: { knob: { pot: 0.5 } },
    hotspots: [
      { id: 'pot', label: 'Potentiometer', at: above('B25', 1.2, 0.2), part: 'pot', live: 'pin:A0', text: 'Drag around the knob to set the brightness.' },
      { id: 'led', label: 'LED', at: above('G27', 5.6), part: 'led1', live: 'led:led1', text: 'Brightness follows the PWM duty cycle on A2.' },
      { id: 'a2', label: 'Pin A2 (PWM)', at: above('A7', 1.4), live: 'pin:A2', text: 'analogWrite() pulses this pin. The number says how much of each 2 ms cycle it stays on.' },
    ],
    tunables: [{ match: 'delay(100)', options: [20, 50, 100, 250, 500] }],
    refs: [
      { label: 'TAC 348 reference: PWM', url: `${REF}/pwm/pwm.html` },
      { label: 'TAC 348 reference: Potentiometers', url: `${REF}/potentiometers/potentiometers.html` },
    ],
  },
  // ------------------------------------------------------------------ week 3
  {
    id: 'button',
    week: 3,
    title: 'Push a button',
    card: 'Push a button',
    hero: 'button',
    summary:
      'Inputs let the board sense the world. A 10 kΩ pull-up resistor holds D2 at 3.3 V; pressing the button connects D2 to GND. The code lights the blue D7 LED while you hold it and counts each press.',
    bullets: [
      { icon: 'button', text: 'Click and hold the red button' },
      { icon: 'bolt', text: 'digitalRead(): not pressed is HIGH, pressed is LOW' },
      { icon: 'loop', text: 'A latch counts each press once' },
    ],
    wiring: [
      { pin: '3V3', to: 'Red (+) rail → 10 kΩ → button', does: 'The pull-up holds D2 HIGH.' },
      { pin: 'D2', to: 'Blue wire → button', does: 'Reads HIGH when up, LOW when pressed.' },
      { pin: 'GND', to: 'Blue (−) rail → other side of the button', does: 'Pressing connects D2 to GND.' },
      { pin: 'D7', to: 'Blue LED on the board', does: 'Lights while the button is held.' },
    ],
    how: [
      'pinMode(PIN_BUTTON, INPUT) makes D2 listen instead of drive.',
      'The 10 kΩ pull-up holds D2 at 3.3 V (HIGH). Pressing the button connects D2 straight to GND, so it reads LOW.',
      'The if / else copies the button to the D7 LED: LOW (pressed) turns it on.',
      'The latch compares this reading with the last one. Only a change from HIGH to LOW counts, so holding the button down counts once.',
    ],
    specs: [
      { k: 'Button', v: '12 mm momentary push button' },
      { k: 'Pull-up resistor', v: '10 kΩ (brown-black-orange)' },
      { k: 'Not pressed', v: 'HIGH (3.3 V)' },
      { k: 'Pressed', v: 'LOW (0 V)' },
      { k: 'Bounce', v: 'Contacts chatter for about 5 ms' },
      { k: 'Built-in option', v: 'INPUT_PULLUP uses the Photon 2’s own resistor' },
    ],
    tries: [
      'Move prevButtonVal = currButtonVal; inside the if: why does the counter stop at 1?',
      'Make each press toggle the LED on and off (hint: keep a bool isLedOn).',
      'Print "long press" when the button is held for more than a second (hint: millis()).',
    ],
    file: 'button.cpp',
    code: `${HEADER}
const int PIN_BUTTON = D2;
const int PIN_LED = D7;       // the blue LED on the board

int counter = 0;              // presses so far
int prevButtonVal = HIGH;     // last reading (not pressed)

void setup() {
  pinMode(PIN_BUTTON, INPUT);
  pinMode(PIN_LED, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int currButtonVal = digitalRead(PIN_BUTTON);

  // the pull-up makes D2 HIGH; pressing connects it to GND (LOW)
  if (currButtonVal == LOW) {
    digitalWrite(PIN_LED, HIGH);
  } else {
    digitalWrite(PIN_LED, LOW);
  }

  // latch: count a press only when it changes from HIGH to LOW
  if (prevButtonVal == HIGH && currButtonVal == LOW) {
    counter = counter + 1;
    Serial.println("counter = " + String(counter));
  }
  prevButtonVal = currButtonVal;  // remember for next time
}
`,
    parts: [...POWER, ...buttonParts],
    hotspots: [
      { id: 'btn', label: 'Push button', at: above('E25', 4.6, -1.5), part: 'btn', text: 'Click and hold it. Pressing connects D2 to GND.' },
      { id: 'pullup', label: '10 kΩ pull-up', at: above('B21', 1.9), part: 'r-up', text: 'Connects D2 to 3.3 V through 10 kΩ, so D2 reads HIGH while nobody presses.' },
      { id: 'd2', label: 'Pin D2', at: above('J14', 1.6), live: 'pin:D2', text: 'An input: it reads HIGH (3.3 V) or LOW (0 V).' },
      { id: 'd7', label: 'D7 LED', at: onBoard(-9.0, 0.4, -2.2), text: 'The blue LED on the board, lit while you hold the button.' },
    ],
    refs: [
      { label: 'TAC 348 reference: Buttons', url: `${REF}/buttons/buttons.html` },
      { label: 'TAC 348 reference: Switches', url: `${REF}/switches/switches.html` },
    ],
  },
  {
    id: 'rgb',
    week: 3,
    title: 'Mix colors',
    card: 'Mix colors',
    hero: 'rgb',
    summary:
      'An RGB LED is a red, a green and a blue LED under one milky lens. Dim each with PWM and the light blends into almost any color. A function, setColor(), keeps the code short.',
    bullets: [
      { icon: 'palette', text: 'One PWM pin per color, 0–255 each' },
      { icon: 'sun', text: 'Light mixes: red + green looks yellow' },
      { icon: 'chip', text: 'Write your own function: setColor(r, g, b)' },
    ],
    wiring: [
      { pin: 'SCL (D1)', to: 'Magenta wire → 220 Ω → red leg', does: 'Brightness of red, 0–255.' },
      { pin: 'MI (MISO)', to: 'Green wire → 220 Ω → green leg', does: 'Brightness of green.' },
      { pin: 'MO (MOSI)', to: 'Blue wire → 220 Ω → blue leg', does: 'Brightness of blue.' },
      { pin: 'GND', to: 'Blue (−) rail → longest leg', does: 'The common cathode: all three colors return here.' },
    ],
    how: [
      'An RGB LED holds three LEDs that share one ground leg, the common cathode. It is the longest leg.',
      'setColor() is our own function: it takes three numbers and writes each one to a PWM pin. Defining it above setup() lets loop() use it.',
      'Light mixes: red + green looks yellow, red + blue looks magenta, and all three at 255 look white.',
      'Orange is red 255, green 165, blue 0. Sites like htmlcolorcodes.com show the numbers for other colors.',
    ],
    specs: [
      { k: 'LED', v: '5 mm diffused RGB, common cathode' },
      { k: 'Resistors', v: '3 × 220 Ω' },
      { k: 'Colors', v: '256 × 256 × 256 ≈ 16.7 million' },
      { k: 'Pins used', v: 'D1 (SCL), MISO, MOSI: all PWM' },
      { k: 'Note', v: 'Green and blue need about 3 V, so they look dimmer than red at 3.3 V' },
    ],
    tries: [
      'Add a purple step with setColor(128, 0, 255).',
      'Make a party light with random(0, 256) for each color.',
      'Change PIN_GREEN to D2 and run it: the warning lists the PWM pins.',
    ],
    file: 'rgb_led.cpp',
    code: `${HEADER}
const int PIN_RED = SCL;     // D1, labelled SCL on the board
const int PIN_GREEN = MISO;  // labelled MI
const int PIN_BLUE = MOSI;   // labelled MO

// our own function: sets all three colors at once
void setColor(int r, int g, int b) {
  analogWrite(PIN_RED, r);
  analogWrite(PIN_GREEN, g);
  analogWrite(PIN_BLUE, b);
}

void setup() {
  pinMode(PIN_RED, OUTPUT);
  pinMode(PIN_GREEN, OUTPUT);
  pinMode(PIN_BLUE, OUTPUT);
}

void loop() {
  setColor(255, 0, 0);       // red
  delay(800);
  setColor(255, 255, 0);     // red + green = yellow
  delay(800);
  setColor(0, 0, 255);       // blue
  delay(800);
  setColor(255, 0, 255);     // red + blue = magenta
  delay(800);
  setColor(255, 165, 0);     // orange
  delay(800);
  setColor(255, 255, 255);   // all three = white
  delay(800);
}
`,
    parts: [
      ...POWER,
      { id: 'rgb', type: 'rgbled', r: 'H27', common: 'H28', g: 'H29', b: 'H30' },
      { id: 'r-r', type: 'resistor', ohms: 220, a: 'D27', b: 'F27' },
      { id: 'r-g', type: 'resistor', ohms: 220, a: 'D29', b: 'F29' },
      { id: 'r-b', type: 'resistor', ohms: 220, a: 'D30', b: 'F30' },
      { id: 'w-cc', type: 'wire', from: 'F28', to: 'B-23', color: 'black' },
      { id: 'w-red', type: 'wire', from: 'J15', to: 'C27', color: 'magenta', via: [[colX(15), -7.6], [17.4, -7.6], [17.4, 3.5]] },
      { id: 'w-green', type: 'wire', from: 'B13', to: 'B29', color: 'green' },
      { id: 'w-blue', type: 'wire', from: 'B12', to: 'A30', color: 'blue', lift: 0.8 },
    ],
    hotspots: [
      { id: 'rgb', label: 'RGB LED', at: above('H28', 6.2, 0.2), text: 'Three LEDs in one: red, green, and blue. Their light blends.' },
      { id: 'cc', label: 'Common cathode', at: above('F28', 1.4, 0.4), text: 'The longest leg. All three colors share it and return to GND through the black wire.' },
      { id: 'res', label: '3 × 220 Ω', at: above('E29', 2.0), text: 'One resistor per color, so each LED gets its own safe current.' },
      { id: 'pins', label: 'SCL, MI, MO', at: above('B13', 1.6), text: 'Three PWM pins, one per color.' },
    ],
    tunables: [{ match: 'delay(800)', options: [100, 300, 800, 1500] }],
    refs: [
      { label: 'TAC 348 reference: RGB LEDs', url: `${REF}/rgb_leds/rgb_leds.html` },
      { label: 'TAC 348 reference: PWM', url: `${REF}/pwm/pwm.html` },
    ],
  },
  // ------------------------------------------------------------------ week 4
  {
    id: 'millis',
    week: 4,
    title: 'Multitask with millis()',
    card: 'Multitask with millis()',
    hero: 'millis',
    summary:
      'delay() freezes everything while it waits. Here two LEDs blink at different speeds and the button still answers instantly, because loop() checks the clock with millis() instead of waiting.',
    bullets: [
      { icon: 'clock', text: 'A timer per task: prevMillis + interval' },
      { icon: 'led', text: 'LED 1 every 300 ms, LED 2 every 146 ms' },
      { icon: 'button', text: 'The button never misses a press' },
    ],
    wiring: [
      { pin: 'D3', to: 'Wire → 220 Ω → red LED', does: 'LED 1.' },
      { pin: 'D4', to: 'Wire → 220 Ω → yellow LED', does: 'LED 2.' },
      { pin: 'D2', to: 'Blue wire → button, 10 kΩ pull-up', does: 'Counts presses.' },
      { pin: 'GND', to: 'Blue (−) rail', does: 'Return for both LEDs and the button.' },
    ],
    how: [
      'delay() is blocking: while it waits, the Photon 2 cannot read the button or change the other LED.',
      'millis() returns the milliseconds since the board started. Each pass through loop() checks the time instead of waiting.',
      'Each task has its own timer. When currMillis − prevMillis reaches the interval, the task acts and saves the new time in prevMillis.',
      'Because loop() never waits, it runs thousands of times a second, and the button responds instantly.',
    ],
    specs: [
      { k: 'millis()', v: 'Milliseconds since power-on, unsigned long' },
      { k: 'Rolls over', v: 'After about 49.7 days (2³² ms); the subtraction still works' },
      { k: 'LED 1', v: 'Changes every 300 ms' },
      { k: 'LED 2', v: 'Changes every 146 ms' },
      { k: 'Pattern', v: 'One prevMillis and one interval per task' },
    ],
    tries: [
      'Change INTERVAL_LED2 to 1000: only LED 2 slows down.',
      'Add delay(2000); at the end of loop(), then press the button a few times: presses go missing.',
      'Keep LED 1 on for 300 ms but off for 500 ms (hint: choose the interval from led1State).',
    ],
    file: 'multitasking.cpp',
    code: `${HEADER}
const int PIN_BUTTON = D2;
const int PIN_LED1 = D3;
const int PIN_LED2 = D4;

// LED 1 timer
unsigned long prevMillisLed1 = 0;          // last time LED 1 changed
const unsigned long INTERVAL_LED1 = 300;   // ms between changes
bool led1State = false;

// LED 2 timer
unsigned long prevMillisLed2 = 0;
const unsigned long INTERVAL_LED2 = 146;
bool led2State = false;

// button latch
int buttonPresses = 0;
int prevButtonVal = HIGH;

void setup() {
  pinMode(PIN_BUTTON, INPUT);
  pinMode(PIN_LED1, OUTPUT);
  pinMode(PIN_LED2, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  unsigned long currMillis = millis();   // ms since the board started

  // LED 1: has 300 ms passed since it last changed?
  if (currMillis - prevMillisLed1 >= INTERVAL_LED1) {
    prevMillisLed1 = currMillis;         // restart the timer
    led1State = !led1State;              // flip true <-> false
    digitalWrite(PIN_LED1, led1State);
  }

  // LED 2: same idea, different interval
  if (currMillis - prevMillisLed2 >= INTERVAL_LED2) {
    prevMillisLed2 = currMillis;
    led2State = !led2State;
    digitalWrite(PIN_LED2, led2State);
  }

  // nothing above waits, so the button answers instantly
  int currButtonVal = digitalRead(PIN_BUTTON);
  if (prevButtonVal == HIGH && currButtonVal == LOW) {
    buttonPresses = buttonPresses + 1;
    Serial.println("buttonPresses = " + String(buttonPresses));
  }
  prevButtonVal = currButtonVal;
}
`,
    parts: [
      ...POWER,
      { id: 'w-l1', type: 'wire', from: 'J13', to: 'C17', color: 'orange' },
      { id: 'r-l1', type: 'resistor', ohms: 220, a: 'D17', b: 'F17' },
      { id: 'led1', type: 'led', color: 'red', anode: 'G17', cathode: 'G18' },
      { id: 'w-l1g', type: 'wire', from: 'H18', to: 'B-15', color: 'black' },
      { id: 'w-l2', type: 'wire', from: 'J12', to: 'C20', color: 'yellow', lift: 0.7 },
      { id: 'r-l2', type: 'resistor', ohms: 220, a: 'D20', b: 'F20' },
      { id: 'led2', type: 'led', color: 'yellow', anode: 'G20', cathode: 'G21' },
      { id: 'w-l2g', type: 'wire', from: 'H21', to: 'B-17', color: 'black' },
      ...buttonParts,
    ],
    hotspots: [
      { id: 'led1', label: 'LED 1 · D3', at: above('G17', 6.9, -0.6), live: 'led:led1', text: 'Changes every 300 ms.' },
      { id: 'led2', label: 'LED 2 · D4', at: above('G20', 4.6, 0.3), live: 'led:led2', text: 'Changes every 146 ms, on its own timer.' },
      { id: 'btn', label: 'Push button · D2', at: above('E25', 4.6, -1.5), part: 'btn', text: 'Click it while the LEDs blink: every press is counted.' },
    ],
    tunables: [
      { match: 'INTERVAL_LED1 = 300', options: [100, 300, 500, 1000] },
      { match: 'INTERVAL_LED2 = 146', options: [50, 146, 500, 1000] },
    ],
    refs: [
      { label: 'TAC 348 reference: Multitasking with millis()', url: `${REF}/multi-tasking/multi_tasking.html` },
    ],
  },
  {
    id: 'light',
    week: 4,
    title: 'Sense light',
    card: 'Sense light',
    hero: 'light',
    summary:
      'A photoresistor conducts better the more light falls on it. With a 4.7 kΩ resistor it turns brightness into a voltage on A1. The code sorts the room into dark, ambient, or bright and shows it on an RGB LED.',
    bullets: [
      { icon: 'sun', text: 'Read brightness with analogRead()' },
      { icon: 'cursor', text: 'Drag the flashlight; switch the room lights' },
      { icon: 'math', text: 'Pick your own thresholds from the readings' },
    ],
    wiring: [
      { pin: '3V3', to: 'Red (+) rail → photoresistor', does: 'Top of the voltage divider.' },
      { pin: 'A1', to: 'Photoresistor + 4.7 kΩ (blue wire)', does: 'Higher reading = more light.' },
      { pin: 'GND', to: 'Blue (−) rail → 4.7 kΩ', does: 'Bottom of the divider.' },
      { pin: 'A2, A5, MO', to: '220 Ω → RGB LED legs', does: 'Shows dark (off), ambient (blue), bright (white).' },
    ],
    how: [
      'The photoresistor’s resistance drops as light rises. With the 4.7 kΩ resistor it forms a voltage divider, so more light means a higher voltage on A1.',
      'analogRead() gives 0–4095, but the number only means something in your room. Watch the serial monitor and choose thresholds that fit.',
      'if / else if / else picks exactly one of three states: dark, ambient, or bright.',
      'changeRgbLed() shows the state, and the millis() timer prints every 500 ms without slowing the loop.',
    ],
    specs: [
      { k: 'Photoresistor', v: 'Mini CdS photocell' },
      { k: 'In room light', v: 'About 10–20 kΩ' },
      { k: 'In the dark', v: 'About 200 kΩ to 1 MΩ' },
      { k: 'Divider resistor', v: '4.7 kΩ (yellow-violet-red)' },
      { k: 'Readings', v: 'Relative: they change with every room' },
    ],
    tries: [
      'Switch the room lights off: the RGB LED turns off. Then shine the flashlight on the sensor.',
      'Lower THRES_AMBIENT until the flashlight reading counts as bright.',
      'Show ambient as a random color with random(0, 256).',
    ],
    file: 'photoresistor.cpp',
    code: `${HEADER}
const int PIN_PHOTORESISTOR = A1;
const int PIN_RED = A2;
const int PIN_GREEN = A5;
const int PIN_BLUE = MOSI;

// thresholds: pick your own by watching the readings
const int THRES_DARK = 700;
const int THRES_AMBIENT = 2700;

unsigned long prevMillis = 0;
const unsigned long INTERVAL_PRINT = 500;

void changeRgbLed(int r, int g, int b) {
  analogWrite(PIN_RED, r);
  analogWrite(PIN_GREEN, g);
  analogWrite(PIN_BLUE, b);
}

void setup() {
  pinMode(PIN_RED, OUTPUT);
  pinMode(PIN_GREEN, OUTPUT);
  pinMode(PIN_BLUE, OUTPUT);
  pinMode(PIN_PHOTORESISTOR, INPUT);
  Serial.begin(9600);
}

void loop() {
  int lightLevel = analogRead(PIN_PHOTORESISTOR);   // 0 - 4095
  String roomLight = "";

  if (lightLevel < THRES_DARK) {
    roomLight = "dark";
    changeRgbLed(0, 0, 0);          // off
  } else if (lightLevel < THRES_AMBIENT) {
    roomLight = "ambient";
    changeRgbLed(0, 0, 255);        // blue
  } else {
    roomLight = "bright";
    changeRgbLed(255, 255, 255);    // white
  }

  unsigned long currMillis = millis();
  if (currMillis - prevMillis >= INTERVAL_PRINT) {
    prevMillis = currMillis;
    Serial.println("lightLevel = " + String(lightLevel) + " (" + roomLight + ")");
  }
}
`,
    parts: [
      ...POWER,
      { id: 'photo', type: 'photoresistor', a: 'D19', b: 'D22' },
      { id: 'w-pr-3v3', type: 'wire', from: 'A19', to: 'B+16', color: 'red' },
      { id: 'r-pd', type: 'resistor', ohms: 4700, a: 'C22', b: 'C26' },
      { id: 'w-pr-gnd', type: 'wire', from: 'A26', to: 'B-22', color: 'black' },
      { id: 'w-a1', type: 'wire', from: 'A6', to: 'B22', color: 'blue' },
      { id: 'rgb', type: 'rgbled', r: 'H27', common: 'H28', g: 'H29', b: 'H30' },
      { id: 'r-r', type: 'resistor', ohms: 220, a: 'D27', b: 'F27' },
      { id: 'r-g', type: 'resistor', ohms: 220, a: 'D29', b: 'F29' },
      { id: 'r-b', type: 'resistor', ohms: 220, a: 'D30', b: 'F30' },
      { id: 'w-cc', type: 'wire', from: 'F28', to: 'B-24', color: 'black' },
      { id: 'w-red', type: 'wire', from: 'A7', to: 'C27', color: 'magenta', lift: 0.9 },
      { id: 'w-green', type: 'wire', from: 'A8', to: 'B29', color: 'green', lift: 1.5 },
      { id: 'w-blue', type: 'wire', from: 'B12', to: 'A30', color: 'blue', lift: 2.1 },
    ],
    props: ['flashlight'],
    hotspots: [
      { id: 'photo', label: 'Photoresistor', at: above('E20', 2.6, -0.4), part: 'photo', live: 'pin:A1', text: 'Its resistance falls as more light hits it.' },
      { id: 'pd', label: '4.7 kΩ resistor', at: above('C24', 1.9), part: 'r-pd', text: 'Forms a voltage divider with the photoresistor, so light becomes a voltage on A1.' },
      { id: 'rgb', label: 'Status LED', at: above('H28', 6.2, 0.2), text: 'Off when dark, blue for ambient, white when bright.' },
    ],
    camera: { target: [1, 3, 0], zoom: 0.92 },
    refs: [
      { label: 'TAC 348 reference: Photoresistors', url: `${REF}/photoresistor/photoresistor.html` },
      { label: 'TAC 348 reference: RGB LEDs', url: `${REF}/rgb_leds/rgb_leds.html` },
    ],
  },
  {
    id: 'cloud',
    week: 4,
    title: 'Publish to the cloud',
    card: 'Publish to the cloud',
    hero: 'cloud',
    summary:
      'Particle.publish() sends an event over Wi-Fi to the Particle Cloud, where you can watch it in the Particle Console, chart it, or forward it to other services. Here the knob’s reading goes out every 2 seconds.',
    bullets: [
      { icon: 'cloud', text: 'Particle.publish(name, data) sends an event' },
      { icon: 'clock', text: 'A millis() timer keeps under the rate limit' },
      { icon: 'serial', text: 'Open the Particle Console tab to watch events' },
    ],
    wiring: [
      { pin: 'A0', to: 'Knob middle leg', does: 'The value we publish.' },
      { pin: '3V3 / GND', to: 'Rails → knob outer legs', does: 'Power for the knob.' },
      { pin: 'Antenna', to: 'Wi-Fi', does: 'Carries events to the Particle Cloud.' },
    ],
    how: [
      'Particle.publish("pot", String(potVal)) sends an event named pot. The data must be text, so String() converts the number.',
      'The millis() timer publishes every 2 seconds. Publishing faster than about once a second gets events dropped.',
      'Particle.variable("potVal", potVal) registers the variable once in setup(). The console can then read its current value at any time.',
      'The Particle Console tab works like console.particle.io: newest events on top, with the time they arrived.',
    ],
    specs: [
      { k: 'Rate limit', v: 'About 1 event per second (bursts of 4)' },
      { k: 'Event name', v: 'Up to 64 characters' },
      { k: 'Event data', v: 'Text, e.g. String(potVal)' },
      { k: 'Real console', v: 'console.particle.io → Events' },
      { k: 'Status LED', v: 'Breathing cyan = connected, so publish() can send' },
    ],
    tries: [
      'Set INTERVAL_PUBLISH to 200 and run: events beyond the limit show as dropped.',
      'Publish a second event called "volts" with the voltage.',
      'Publish only when the reading changes by more than 100.',
    ],
    file: 'publish.cpp',
    code: `${HEADER}
const int PIN_POT = A0;

unsigned long prevMillis = 0;
const unsigned long INTERVAL_PUBLISH = 2000;   // ms between events

int potVal = 0;

void setup() {
  pinMode(PIN_POT, INPUT);
  Serial.begin(9600);
  // lets the Particle Console read potVal at any time
  Particle.variable("potVal", potVal);
}

void loop() {
  potVal = analogRead(PIN_POT);

  unsigned long currMillis = millis();
  if (currMillis - prevMillis >= INTERVAL_PUBLISH) {
    prevMillis = currMillis;
    // event name, then the data as text
    Particle.publish("pot", String(potVal));
    Serial.println("published pot = " + String(potVal));
  }
}
`,
    parts: [...POWER, ...potParts],
    inputs: { knob: { pot: 0.4 } },
    console: 'cloud',
    hotspots: [
      { id: 'pot', label: 'Potentiometer', at: above('B25', 1.2, 0.2), part: 'pot', live: 'pin:A0', text: 'Turn it, then watch the next event carry the new value.' },
      { id: 'status', label: 'Status LED', at: onBoard(-2.64, 0.4, 0), text: 'Breathing cyan means the board is connected to the Particle Cloud.' },
      { id: 'ant', label: 'Wi-Fi antenna', at: onBoard(7.6, 0.2, 1.3), text: 'Events leave the board over Wi-Fi.' },
    ],
    tunables: [{ match: 'INTERVAL_PUBLISH = 2000', options: [200, 500, 1000, 2000, 5000] }],
    refs: [
      { label: 'TAC 348 reference: Particle Publish', url: `${REF}/particle_publish/particle_cloud_publish.html` },
      { label: 'Particle.publish() docs', url: 'https://docs.particle.io/reference/device-os/api/cloud-functions/particle-publish/' },
    ],
  },
];

export function lessonById(id: string): Lesson | undefined {
  return LESSONS.find((l) => l.id === id);
}

export const WEEK_TOPICS: Record<number, string> = {
  1: 'Photon 2, LEDs and digital output',
  2: 'Analog input, PWM, serial monitor',
  3: 'Buttons, switches, RGB LEDs, functions',
  4: 'Multitasking, photoresistors, the cloud',
};

