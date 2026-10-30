// Photon 2 pin map (Device OS platform "tron"/P2). Header order follows the board: the 16-pin header
// starts at RST next to the USB connector; the 12-pin header starts at LI+.

export interface PinDef {
  /** silkscreen label */
  label: string;
  /** Device OS pin number; null for power and control pins */
  num: number | null;
  names: string[];
  header: 'long' | 'short';
  index: number;
  adc: boolean;
  pwm: boolean;
  /** internal pull-up/pull-down resistance in ohms (datasheet values) */
  pull: number;
  kind: 'gpio' | '3v3' | 'gnd' | 'vusb' | 'li' | 'en' | 'rst' | 'mode' | 'nc';
  role: string;
}

const g = (label: string, num: number, names: string[], header: 'long' | 'short', index: number, opts: Partial<PinDef> & { role: string }): PinDef => ({
  label, num, names, header, index, adc: false, pwm: false, pull: 22000, kind: 'gpio', ...opts,
});
const p = (label: string, kind: PinDef['kind'], header: 'long' | 'short', index: number, role: string): PinDef => ({
  label, num: null, names: [label], header, index, adc: false, pwm: false, pull: 0, kind, role,
});

export const PINS: PinDef[] = [
  // 16-pin header (row C on the breadboard), from the USB end
  p('RST', 'rst', 'long', 0, 'Reset: pull LOW to restart your code'),
  p('3V3', '3v3', 'long', 1, '3.3 V out for sensors and LEDs (500 mA max)'),
  p('MD', 'mode', 'long', 2, 'MODE button input'),
  p('GND', 'gnd', 'long', 3, 'Ground: every circuit returns here'),
  g('A0', 11, ['A0', 'D11'], 'long', 4, { adc: true, pull: 2100, role: 'Analog in (12-bit), GPIO' }),
  g('A1', 12, ['A1', 'D12'], 'long', 5, { adc: true, pull: 2100, role: 'Analog in (12-bit), GPIO' }),
  g('A2', 13, ['A2', 'D13'], 'long', 6, { adc: true, pwm: true, pull: 42000, role: 'Analog in, PWM, GPIO' }),
  g('A5', 14, ['A5', 'D14'], 'long', 7, { adc: true, pwm: true, pull: 42000, role: 'Analog in, PWM, GPIO' }),
  g('S4', 19, ['S4', 'D19'], 'long', 8, { pull: 22000, role: 'GPIO' }),
  g('S3', 18, ['S3', 'D18', 'SS'], 'long', 9, { pull: 2100, role: 'GPIO, SPI SS' }),
  g('SCK', 17, ['SCK', 'S2', 'D17'], 'long', 10, { pull: 2100, role: 'GPIO, SPI clock' }),
  g('MO', 15, ['MOSI', 'S0', 'D15'], 'long', 11, { pwm: true, pull: 2100, role: 'PWM, GPIO, SPI MOSI' }),
  g('MI', 16, ['MISO', 'S1', 'D16'], 'long', 12, { pwm: true, pull: 2100, role: 'PWM, GPIO, SPI MISO' }),
  g('RX', 9, ['RX', 'D9'], 'long', 13, { pull: 42000, role: 'Serial1 RX, GPIO' }),
  g('TX', 8, ['TX', 'D8'], 'long', 14, { pull: 42000, role: 'Serial1 TX, GPIO' }),
  p('NC', 'nc', 'long', 15, 'Not connected'),
  // 12-pin header (row I), from the USB end
  p('LI+', 'li', 'short', 0, 'LiPo battery + (3.6 to 4.2 V)'),
  p('EN', 'en', 'short', 1, 'Enable: pull LOW to power the board off'),
  p('VUSB', 'vusb', 'short', 2, '5 V from USB, for servos and 5 V parts'),
  g('D10', 10, ['D10', 'WKP'], 'short', 3, { pull: 2100, role: 'GPIO, wake from sleep' }),
  g('D7', 7, ['D7'], 'short', 4, { pull: 2100, role: 'GPIO, also drives the blue LED' }),
  g('D6', 6, ['D6'], 'short', 5, { pull: 42000, role: 'GPIO' }),
  g('D5', 5, ['D5'], 'short', 6, { pull: 2100, role: 'GPIO' }),
  g('D4', 4, ['D4'], 'short', 7, { pull: 2100, role: 'GPIO' }),
  g('D3', 3, ['D3'], 'short', 8, { pull: 2100, role: 'GPIO' }),
  g('D2', 2, ['D2'], 'short', 9, { pull: 2100, role: 'GPIO' }),
  g('SCL', 1, ['D1', 'SCL', 'A4'], 'short', 10, { adc: true, pwm: true, pull: 22000, role: 'I2C clock, PWM, analog in, GPIO' }),
  g('SDA', 0, ['D0', 'SDA', 'A3'], 'short', 11, { adc: true, pull: 22000, role: 'I2C data, analog in, GPIO' }),
];

export const PIN_BY_NUM = new Map<number, PinDef>();
for (const pin of PINS) if (pin.num !== null) PIN_BY_NUM.set(pin.num, pin);

export const PWM_PINS_TEXT = 'D1 (SCL), A2, A5, MISO (MI), MOSI (MO)';
export const ADC_PINS_TEXT = 'A0, A1, A2, A5, D0 (SDA), D1 (SCL)';

/** Device OS constant name for a pin number, e.g. 13 → "A2". */
export function pinName(num: number): string {
  const pd = PIN_BY_NUM.get(num);
  if (!pd) return `pin ${num}`;
  return pd.names[0];
}

/** Breadboard hole for a header pin when the board sits in rows C and I with RST in column 1. */
export function pinHole(pin: PinDef): string {
  return pin.header === 'long' ? `C${1 + pin.index}` : `I${5 + pin.index}`;
}
