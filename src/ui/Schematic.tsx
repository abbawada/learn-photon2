// Live schematics: the same circuit as the 3D scene, drawn with standard symbols and pin values.
import type { ReactNode } from 'react';
import { useApp } from '../state/store';
import { lessonById } from '../lessons';
import { useRunner, useSimVersion } from './useSim';
import { PINS } from '../sim/board';
import { Icon } from './Icons';
import type { Runner } from '../sim/runner';

const INK = '#22303c';
const LIT: Record<string, string> = { red: '#ff3b2f', yellow: '#ffc928', green: '#33d158', blue: '#3a7bff', white: '#ffffff' };

function pinState(r: Runner, name: string): { text: string; level: 'hi' | 'lo' | 'pwm' | 'in' } {
  const pd = PINS.find((p) => p.names.includes(name) || p.label === name);
  if (!pd || pd.num === null) return { text: '', level: 'in' };
  const st = r.device.pins.get(pd.num)!;
  if (st.mode === 1 && st.pwm !== null) return { text: `PWM ${st.pwm}`, level: 'pwm' };
  if (st.mode === 1) return { text: st.out ? 'HIGH' : 'LOW', level: st.out ? 'hi' : 'lo' };
  const v = r.circuit.pinVolts(pd.num) ?? 0;
  if (r.circuit.result().floating.has(pd.num)) return { text: 'floating', level: 'in' };
  return { text: pd.adc ? `${v.toFixed(2)} V` : v >= 1.65 ? 'HIGH' : 'LOW', level: 'in' };
}

const Res = ({ x, y, label, vertical }: { x: number; y: number; label: string; vertical?: boolean }) => (
  <g transform={`translate(${x} ${y}) ${vertical ? 'rotate(90)' : ''}`}>
    <path d="M0 0h5l3-6 6 12 6-12 6 12 6-12 3 6h5" fill="none" stroke={INK} strokeWidth="1.6" strokeLinejoin="round" />
    <text x="20" y={vertical ? 16 : -10} textAnchor="middle" className="sch-label" transform={vertical ? 'rotate(-90 20 16) translate(18 -14)' : undefined}>
      {label}
    </text>
  </g>
);

const Led = ({ x, y, color, b }: { x: number; y: number; color: string; b: number }) => (
  <g transform={`translate(${x} ${y})`}>
    <path d="M0 0h8" stroke={INK} strokeWidth="1.6" />
    {b > 0.02 && <circle cx="16" cy="0" r="13" fill={LIT[color] ?? color} opacity={0.18 + 0.4 * b} />}
    <path d="M8 -7 L22 0 L8 7 Z" fill={b > 0.02 ? LIT[color] ?? color : '#fff'} stroke={INK} strokeWidth="1.6" strokeLinejoin="round" />
    <path d="M22 -7v14M22 0h8" stroke={INK} strokeWidth="1.6" />
    <path d="M14 -10l5 -6M18 -9l5 -6" stroke={INK} strokeWidth="1.2" />
    <path d="M19 -16l0.5 3.2 -3 -1.2z M23 -15l0.5 3.2 -3 -1.2z" fill={INK} />
  </g>
);

const Gnd = ({ x, y }: { x: number; y: number }) => (
  <g transform={`translate(${x} ${y})`} stroke={INK} strokeWidth="1.6">
    <path d="M0 0v8M-8 8h16M-5 12h10M-2 16h4" />
  </g>
);

const Vcc = ({ x, y, label = '3V3' }: { x: number; y: number; label?: string }) => (
  <g transform={`translate(${x} ${y})`}>
    <path d="M-8 0h16M0 0v8" stroke={INK} strokeWidth="1.6" />
    <text x="0" y="-5" textAnchor="middle" className="sch-label">{label}</text>
  </g>
);

const Btn = ({ x, y, pressed }: { x: number; y: number; pressed: boolean }) => (
  <g transform={`translate(${x} ${y})`} stroke={INK} strokeWidth="1.6" fill="none">
    <path d="M0 0h8M32 0h8" />
    <circle cx="9" cy="0" r="1.8" fill={INK} />
    <circle cx="31" cy="0" r="1.8" fill={INK} />
    <path d={pressed ? 'M8 -2h24' : 'M8 -8h24'} />
    <path d={pressed ? 'M20 -2v-8' : 'M20 -8v-6'} />
    <text x="20" y="16" textAnchor="middle" className="sch-label" stroke="none" fill={INK}>{pressed ? 'pressed' : 'button'}</text>
  </g>
);

const Pin = ({ x, y, name, r }: { x: number; y: number; name: string; r: Runner }) => {
  const st = pinState(r, name);
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x="-46" y="-9" width="46" height="18" rx="3" fill="#16202b" />
      <text x="-23" y="4" textAnchor="middle" className="sch-pin">{name}</text>
      <text x="4" y="-12" className={`sch-state ${st.level}`}>{st.text}</text>
    </g>
  );
};

const W = ({ d }: { d: string }) => <path d={d} fill="none" stroke={INK} strokeWidth="1.6" />;

function ledB(r: Runner, id: string) {
  return r.circuit.result().led.get(id) ?? 0;
}

function LedChain({ r, y, pin, led, color, ohms, b }: { r: Runner; y: number; pin: string; led: string; color: string; ohms: string; b?: number }) {
  return (
    <g>
      <Pin x={70} y={y} name={pin} r={r} />
      <W d={`M70 ${y}h30`} />
      <Res x={100} y={y} label={ohms} />
      <W d={`M140 ${y}h20`} />
      <Led x={160} y={y} color={color} b={b ?? ledB(r, led)} />
      <W d={`M190 ${y}h40v6`} />
      <Gnd x={230} y={y + 6} />
    </g>
  );
}

function Divider({ r, pin, top, bottom, x = 200 }: { r: Runner; pin: string; top: ReactNode; bottom: ReactNode; x?: number }) {
  return (
    <g>
      <Vcc x={x} y={14} />
      <W d={`M${x} 22v6`} />
      {top}
      <W d={`M${x} 68v10`} />
      <circle cx={x} cy={78} r="2.6" fill={INK} />
      <W d={`M${x} 78H70`} />
      <Pin x={70} y={78} name={pin} r={r} />
      <W d={`M${x} 78v10`} />
      {bottom}
      <W d={`M${x} 128v4`} />
      <Gnd x={x} y={132} />
    </g>
  );
}

function PotSym({ x, y, pos }: { x: number; y: number; pos: number }) {
  return (
    <g>
      <g transform={`translate(${x} ${y}) rotate(90)`}>
        <path d="M0 0h5l3-6 6 12 6-12 6 12 6-12 3 6h5" fill="none" stroke={INK} strokeWidth="1.6" />
      </g>
      <path d={`M${x + 22} ${y + 40 - pos * 40}h-12`} stroke={INK} strokeWidth="1.6" />
      <path d={`M${x + 10} ${y + 40 - pos * 40}l6 -3.5v7z`} fill={INK} />
      <text x={x + 26} y={y + 24} className="sch-label">10 kΩ knob</text>
    </g>
  );
}

function schematicFor(id: string, r: Runner): ReactNode {
  const pressed = !!r.circuit.inputs.pressed.btn;
  switch (id) {
    case 'meet':
      return (
        <g>
          <LedChain r={r} y={70} pin="D7" led="" color="blue" ohms="on board" b={d7Level(r)} />
          <text x="160" y="118" textAnchor="middle" className="sch-note">The blue LED and its resistor are built into the board.</text>
        </g>
      );
    case 'blink':
      return <LedChain r={r} y={70} pin="D2" led="led1" color={ledColor(r, 'led1')} ohms={ohmsOf(r, 'r1')} />;
    case 'knob':
    case 'cloud':
      return (
        <Divider
          r={r}
          pin="A0"
          top={<PotSym x={200} y={28} pos={r.circuit.inputs.knob.pot ?? 0.5} />}
          bottom={<W d="M200 88v40" />}
        />
      );
    case 'pwm':
      return (
        <g>
          <Pin x={70} y={34} name="A0" r={r} />
          <W d="M70 34h40" />
          <text x="118" y="38" className="sch-label">← knob wiper (0–3.3 V)</text>
          <LedChain r={r} y={96} pin="A2" led="led1" color={ledColor(r, 'led1')} ohms={ohmsOf(r, 'r1')} />
        </g>
      );
    case 'button':
      return (
        <g>
          <Vcc x={180} y={14} />
          <W d="M180 22v4" />
          <Res x={180} y={26} label="" vertical />
          <text x="192" y="50" className="sch-label">10 kΩ pull-up</text>
          <W d="M180 66v12" />
          <circle cx="180" cy="78" r="2.6" fill={INK} />
          <W d="M180 78H70" />
          <Pin x={70} y={78} name="D2" r={r} />
          <W d="M180 78v8" />
          <g transform="translate(180 86) rotate(90)">
            <Btn x={0} y={0} pressed={pressed} />
          </g>
          <W d="M180 126v4" />
          <Gnd x={180} y={130} />
        </g>
      );
    case 'rgb':
      return (
        <g>
          {(['SCL', 'MISO', 'MOSI'] as const).map((p, i) => {
            const y = 26 + i * 40;
            const c = ['red', 'green', 'blue'][i];
            return (
              <g key={p}>
                <Pin x={70} y={y} name={p} r={r} />
                <W d={`M70 ${y}h30`} />
                <Res x={100} y={y} label="220 Ω" />
                <W d={`M140 ${y}h20`} />
                <Led x={160} y={y} color={c} b={r.circuit.result().led.get(`rgb:${c[0]}`) ?? 0} />
                <W d={`M190 ${y}h40`} />
              </g>
            );
          })}
          <W d="M230 26v84" />
          <Gnd x={230} y={110} />
          <text x="238" y="70" className="sch-label">common</text>
        </g>
      );
    case 'millis':
      return (
        <g>
          <LedChain r={r} y={30} pin="D3" led="led1" color="red" ohms="220 Ω" />
          <LedChain r={r} y={78} pin="D4" led="led2" color="yellow" ohms="220 Ω" />
          <Pin x={70} y={124} name="D2" r={r} />
          <W d="M70 124h20" />
          <text x="96" y="128" className="sch-label">button with 10 kΩ pull-up {pressed ? '(pressed)' : ''}</text>
        </g>
      );
    case 'light': {
      const rr = r.circuit.result().led;
      const b = Math.max(rr.get('rgb:r') ?? 0, rr.get('rgb:g') ?? 0, rr.get('rgb:b') ?? 0);
      return (
        <g>
          <Divider
            r={r}
            pin="A1"
            x={170}
            top={
              <g>
                <g transform="translate(170 28) rotate(90)">
                  <path d="M0 0h5l3-6 6 12 6-12 6 12 6-12 3 6h5" fill="none" stroke={INK} strokeWidth="1.6" />
                </g>
                <circle cx="170" cy="48" r="14" fill="none" stroke={INK} strokeWidth="1.2" />
                <path d="M148 30l9 8M144 38l9 8" stroke={INK} strokeWidth="1.2" />
                <text x="190" y="44" className="sch-label">photoresistor</text>
              </g>
            }
            bottom={
              <g>
                <g transform="translate(170 88) rotate(90)">
                  <path d="M0 0h5l3-6 6 12 6-12 6 12 6-12 3 6h5" fill="none" stroke={INK} strokeWidth="1.6" />
                </g>
                <text x="184" y="112" className="sch-label">4.7 kΩ</text>
              </g>
            }
          />
          <text x="250" y="30" className="sch-label">RGB LED</text>
          <circle cx="270" cy="54" r="12" fill={b > 0.02 ? '#cfe3ff' : '#fff'} stroke={INK} strokeWidth="1.4" />
          <text x="250" y="86" className="sch-note">A2 · A5 · MO</text>
        </g>
      );
    }
    default:
      return null;
  }
}

function ledColor(r: Runner, id: string): string {
  const p = r.circuit.parts.find((x) => x.id === id);
  return p && p.type === 'led' ? p.color : 'red';
}

function d7Level(r: Runner): number {
  const p = r.device.pins.get(7);
  if (!p || p.mode !== 1) return 0;
  return p.pwm !== null ? p.pwm / 255 : p.out;
}

function ohmsOf(r: Runner, id: string): string {
  const p = r.circuit.parts.find((x) => x.id === id);
  if (!p || p.type !== 'resistor') return '';
  return p.ohms >= 1000 ? `${p.ohms / 1000} kΩ` : `${p.ohms} Ω`;
}

export function SchematicPanel() {
  const show = useApp((s) => s.showSchematic);
  const lessonId = useApp((s) => s.lessonId);
  const r = useRunner();
  useSimVersion(100);
  if (!show) return null;
  const l = lessonById(lessonId)!;
  return (
    <section className="card schematic-card" aria-label="Schematic">
      <header className="card-head small">
        <div className="card-title">
          <span>Schematic</span>
          <span className="file">{l.title}</span>
        </div>
        <button className="icon-btn ghost" aria-label="Close schematic" onClick={() => useApp.getState().set('showSchematic', false)}>
          <Icon.close size={15} />
        </button>
      </header>
      <svg viewBox="0 0 320 150" className="schematic-svg" role="img" aria-label={`Schematic for ${l.title}`}>
        {schematicFor(l.id, r)}
      </svg>
    </section>
  );
}
