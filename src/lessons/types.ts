import type { Inputs, Part } from '../sim/circuit';

export type IconName =
  | 'chip' | 'bolt' | 'wave' | 'clock' | 'cursor' | 'knob' | 'palette' | 'sun' | 'cloud' | 'serial'
  | 'resistor' | 'led' | 'button' | 'loop' | 'warning' | 'math' | 'wifi' | 'usb' | 'battery';

export interface Hotspot {
  id: string;
  label: string;
  text: string;
  /** world position of the thing being labelled */
  at: [number, number, number];
  /** screen offset of the label from the dot, in px (for the big Meet-the-board cards) */
  card?: [number, number];
  /** part id to tie live readouts or focus to */
  part?: string;
  /** live readout id: 'pin:A0' shows the analog reading, 'pin:D2' the level */
  live?: string;
}

export interface Tunable {
  /** text to find in the code, e.g. "delay(500)" — the number inside becomes clickable */
  match: string;
  options: number[];
}

export interface Lesson {
  id: string;
  week: number;
  title: string;
  /** short title for the lesson card */
  card: string;
  hero: string;
  summary: string;
  bullets: { icon: IconName; text: string }[];
  wiring: { pin: string; to: string; does: string }[];
  how: string[];
  specs: { k: string; v: string }[];
  tries: string[];
  file: string;
  code: string;
  parts: Part[];
  hotspots: Hotspot[];
  inputs?: Partial<{ [K in keyof Inputs]: Inputs[K] }>;
  tunables?: Tunable[];
  camera?: { target: [number, number, number]; zoom: number; azimuth?: number; polar?: number };
  refs: { label: string; url: string }[];
  console?: 'serial' | 'cloud';
  /** extra interactive props rendered in the scene */
  props?: ('flashlight')[];
}
