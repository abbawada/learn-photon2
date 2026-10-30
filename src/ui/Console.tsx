import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useApp, ConsoleTab } from '../state/store';
import { useRunner, useSimVersion } from './useSim';
import type { Diagnostic } from '../sim/interpreter';

function fmtTime(ms: number) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
}

function SerialView() {
  const r = useRunner();
  useSimVersion(90);
  const showPins = useApp((s) => s.showPinChanges);
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const dev = r.device;
  type Row = { key: string; text: string; kind: string; ms: number };
  const lines: Row[] = dev.serial.map((l, i) => ({ key: 's' + i, text: l.text, kind: l.kind, ms: l.ms }));
  if (dev.pendingText) lines.push({ key: 'pending', text: dev.pendingText, kind: 'out', ms: dev.ms });
  let rows: Row[] = lines;
  if (showPins) {
    // both lists are already in time order: merge them, serial lines first on a tie
    const pins = dev.pinChanges.slice(-120).map((c, i) => ({ key: 'p' + i, text: c.text, kind: 'pin', ms: c.ms }));
    rows = [];
    let i = 0;
    let j = 0;
    while (i < lines.length || j < pins.length) {
      if (j >= pins.length || (i < lines.length && lines[i].ms <= pins[j].ms)) rows.push(lines[i++]);
      else rows.push(pins[j++]);
    }
  }
  rows = rows.slice(-300);
  useLayoutEffect(() => {
    const el = box.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  });
  return (
    <div
      className="console-body mono"
      ref={box}
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
      }}
      role="log"
      aria-live="polite"
    >
      {rows.length === 0 && <div className="console-empty">Press Run to flash the code. Serial.println() output appears here.</div>}
      {rows.map((row) => (
        <div key={row.key} className={`line ${row.kind}`}>
          {row.kind === 'pin' ? <span className="pin-mark">pin</span> : null}
          {row.text || ' '}
        </div>
      ))}
    </div>
  );
}

function CloudView() {
  const r = useRunner();
  useSimVersion(150);
  const dev = r.device;
  const [args, setArgs] = useState<Record<string, string>>({});
  const [results, setResults] = useState<Record<string, string>>({});
  const events = [...dev.events].reverse().slice(0, 60);
  const vars = [...dev.cloudVars.entries()];
  const fns = [...dev.cloudFns.keys()];
  return (
    <div className="console-body cloud">
      <div className="cloud-head">
        <span className={`cloud-dot ${r.state === 'running' && dev.connected ? 'on' : ''}`} />
        <span>tac348_photon2</span>
        <span className="muted">{r.state === 'running' ? (dev.connected ? 'online' : 'offline (cloud off)') : 'not running'}</span>
      </div>
      {(vars.length > 0 || fns.length > 0) && (
        <div className="cloud-section">
          {vars.map(([name, ref]) => {
            let val = '';
            try {
              const raw = ref.get();
              val = ref.t.k === 'String' || ref.t.k === 'cstr' ? String(raw) : ref.t.k === 'float' ? Number(raw).toFixed(2) : String(raw);
            } catch {
              val = '?';
            }
            return (
              <div className="cloud-var" key={name}>
                <span className="tag">variable</span>
                <span className="mono">{name}</span>
                <span className="mono val">{val}</span>
              </div>
            );
          })}
          {fns.map((name) => (
            <form
              className="cloud-var"
              key={name}
              onSubmit={async (e) => {
                e.preventDefault();
                setResults((x) => ({ ...x, [name]: '…' }));
                const v = await dev.callFunction(name, args[name] ?? '');
                setResults((x) => ({ ...x, [name]: String(v) }));
              }}
            >
              <span className="tag fn">function</span>
              <span className="mono">{name}</span>
              <input
                className="mono"
                value={args[name] ?? ''}
                placeholder="argument"
                aria-label={`Argument for ${name}`}
                onChange={(e) => setArgs((x) => ({ ...x, [name]: e.target.value }))}
              />
              <button className="btn-small" type="submit" disabled={r.state !== 'running'}>Call</button>
              {results[name] !== undefined && <span className="mono val">→ {results[name]}</span>}
            </form>
          ))}
        </div>
      )}
      {events.length === 0 ? (
        <div className="console-empty">Events from Particle.publish() appear here, newest first.</div>
      ) : (
        <table className="events">
          <thead>
            <tr>
              <th>Event</th>
              <th>Data</th>
              <th>Board time</th>
            </tr>
          </thead>
          <tbody>
            {events.map((e) => (
              <tr key={e.id} className={e.sent ? '' : 'dropped'}>
                <td className="mono">{e.name}</td>
                <td className="mono">{e.data || <span className="muted">(no data)</span>}</td>
                <td className="mono">
                  {fmtTime(e.ms)}
                  {!e.sent && <span className="drop-tag">dropped: rate limit</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function useProblems(): Diagnostic[] {
  const r = useRunner();
  useSimVersion(150);
  const list = [...r.diagnostics];
  if (r.crash) list.push(r.crash);
  for (const w of r.runtimeWarnings) if (!list.some((d) => d.line === w.line && d.message === w.message)) list.push(w);
  return list;
}

function ProblemsView({ onJump }: { onJump(line: number): void }) {
  const problems = useProblems();
  if (!problems.length) return <div className="console-body"><div className="console-empty">No problems. Errors and warnings from your code show up here.</div></div>;
  return (
    <div className="console-body problems">
      {problems.map((p, i) => (
        <button key={i} className={`problem ${p.severity}`} onClick={() => onJump(p.line)}>
          <span className="problem-where mono">line {p.line}</span>
          <span className="problem-msg">
            <span className="mono">{p.message}</span>
            {p.hint && <span className="problem-hint">{p.hint}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}

export function RunState() {
  const r = useRunner();
  useSimVersion(200);
  const status =
    r.state === 'running' ? 'running' : r.state === 'flashing' ? 'flashing' : r.state === 'crashed' ? 'crashed' : r.state === 'error' ? 'error' : 'stopped';
  return (
    <span className={`run-state ${status}`} aria-live="polite">
      <span className="dot" />
      {status}
    </span>
  );
}

export function Console({ onJump }: { onJump(line: number): void }) {
  const tab = useApp((s) => s.consoleTab);
  const set = useApp((s) => s.set);
  const r = useRunner();
  useSimVersion(200);
  const problems = useProblems();
  const errors = problems.filter((p) => p.severity === 'error').length;
  const tabs: { id: ConsoleTab; label: string; badge?: number }[] = [
    { id: 'serial', label: 'Serial monitor' },
    { id: 'cloud', label: 'Particle Console', badge: r.device.events.length || undefined },
    { id: 'problems', label: 'Problems', badge: problems.length || undefined },
  ];
  useEffect(() => {
    if (errors > 0) set('consoleTab', 'problems');
  }, [errors, set]);
  return (
    <div className="console">
      <div className="console-tabs" role="tablist" aria-label="Output">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={`ctab ${tab === t.id ? 'on' : ''}`} onClick={() => set('consoleTab', t.id)}>
            {t.label}
            {t.badge !== undefined && <span className={`badge ${t.id === 'problems' && errors ? 'err' : ''}`}>{t.badge}</span>}
          </button>
        ))}
      </div>
      {tab === 'serial' && <SerialView />}
      {tab === 'cloud' && <CloudView />}
      {tab === 'problems' && <ProblemsView onJump={onJump} />}
    </div>
  );
}

