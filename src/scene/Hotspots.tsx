import { useEffect, useState } from 'react';
import { Anchor } from './labels';
import { sim, useApp } from '../state/store';
import type { Hotspot } from '../lessons/types';
import { PINS } from '../sim/board';

function liveText(id: string): string | null {
  const r = sim.runner;
  const [kind, key] = id.split(':');
  if (kind === 'pin') {
    const pd = PINS.find((p) => p.names.includes(key) || p.label === key);
    if (!pd || pd.num === null) return null;
    const v = r.circuit.pinVolts(pd.num) ?? 0;
    const st = r.device.pins.get(pd.num)!;
    if (st.pwm !== null && st.mode === 1) return `PWM ${st.pwm} of 255 · ${Math.round((st.pwm / 255) * 100)}% on`;
    if (st.mode === 1) return st.out ? 'HIGH · 3.3 V' : 'LOW · 0 V';
    const res = r.circuit.result();
    if (res.floating.has(pd.num)) return 'floating (nothing connected)';
    if (pd.adc && (key.startsWith('A') || id.endsWith('adc'))) {
      return `${v.toFixed(2)} V → analogRead ≈ ${Math.round((Math.max(0, Math.min(3.3, v)) / 3.3) * 4095)}`;
    }
    return `${v >= 1.65 ? 'HIGH' : 'LOW'} · ${v.toFixed(2)} V`;
  }
  if (kind === 'led') {
    const i = r.circuit.result().current.get(key) ?? 0;
    return i > 2e-5 ? `${(i * 1000).toFixed(1)} mA flowing` : 'off';
  }
  if (kind === 'light') {
    const l = r.circuit.inputs.light[key] ?? 0.5;
    return `light level ${Math.round(l * 100)}%`;
  }
  return null;
}

function Live({ id }: { id: string }) {
  const [text, setText] = useState(() => liveText(id));
  useEffect(() => {
    const t = setInterval(() => setText(liveText(id)), 150);
    return () => clearInterval(t);
  }, [id]);
  if (!text) return null;
  return <span className="hs-live">{text}</span>;
}

function Spot({ h }: { h: Hotspot }) {
  const selected = useApp((s) => s.hotspot === h.id);
  const setHs = (id: string | null) => useApp.getState().set('hotspot', id);
  if (h.card) {
    const [dx, dy] = h.card;
    const left = dx < 0;
    return (
      <Anchor id={h.id} at={h.at}>
        <div className="hs">
          <svg className="hs-line" width="1" height="1" style={{ overflow: 'visible' }}>
            <line x1="0" y1="0" x2={dx} y2={dy} />
          </svg>
          <span className="hs-dot" />
          <div className={`hs-card ${left ? 'left' : 'right'}`} style={{ transform: `translate(${dx}px, ${dy}px) translate(${left ? '-100%' : '0'}, -50%)` }}>
            <div className="hs-card-title">{h.label}</div>
            <div className="hs-card-text">{h.text}</div>
            {h.live && <Live id={h.live} />}
          </div>
        </div>
      </Anchor>
    );
  }
  return (
    <Anchor id={h.id} at={h.at} z={selected ? 3 : 2}>
      <div className="hs">
        <span className="hs-dot" />
        <button
          className={`hs-pill ${selected ? 'open' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            setHs(selected ? null : h.id);
          }}
          aria-expanded={selected}
        >
          <span className="hs-pill-label">{h.label}</span>
          {selected && (
            <span className="hs-pill-body">
              <span className="hs-pill-text">{h.text}</span>
              {h.live && <Live id={h.live} />}
            </span>
          )}
        </button>
      </div>
    </Anchor>
  );
}

export function Hotspots({ spots }: { spots: Hotspot[] }) {
  const show = useApp((s) => s.showLabels);
  if (!show) return null;
  return (
    <>
      {spots.map((h) => (
        <Spot key={h.id} h={h} />
      ))}
    </>
  );
}
