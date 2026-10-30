// Header, sidebar, view controls and the small overlays around the 3D stage.
import { useEffect, useState, type ReactNode } from 'react';
import { sim, useApp } from '../state/store';
import { LESSONS, WEEK_TOPICS, lessonById } from '../lessons';
import { Icon } from './Icons';
import { Thumb } from './LessonStrip';
import { runCurrent, stopCurrent, useRunner, useSimVersion } from './useSim';
import { ohmsLabel } from '../scene/materials';

export function Logo() {
  return (
    <svg className="logo-mark" viewBox="0 0 48 48" aria-hidden>
      <rect x="5" y="11" width="38" height="26" rx="5" fill="#16202b" />
      <g fill="#d6ae4c">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <circle key={i} cx={11 + i * 5.2} cy="15.5" r="1.3" />
        ))}
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <circle key={'b' + i} cx={11 + i * 5.2} cy="32.5" r="1.3" />
        ))}
      </g>
      <circle cx="18" cy="24" r="4.2" fill="#00c2f0" className="logo-led" />
      <circle cx="18" cy="24" r="7.5" fill="#00c2f0" opacity=".18" className="logo-led-glow" />
      <rect x="27" y="20" width="10" height="8" rx="1.2" fill="#c9ced3" />
    </svg>
  );
}

export function Header() {
  const completed = useApp((s) => s.completed);
  const done = LESSONS.filter((l) => completed[l.id]).length;
  const r = useRunner();
  useSimVersion(250);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const ms = r.state === 'running' ? r.device.ms : null;
  return (
    <header className="topbar">
      <a className="brand" href="#meet" onClick={(e) => { e.preventDefault(); useApp.getState().setLesson('meet'); }} aria-label="Learn Photon 2, home">
        <Logo />
        <span className="brand-text">
          <span className="brand-name">Learn Photon 2</span>
          <span className="brand-tag">Wire it · Code it · Connect it</span>
        </span>
      </a>
      <div className="top-right">
        <div className="progress-card" title={`${done} of ${LESSONS.length} lessons run at least once`}>
          <Icon.book size={18} />
          <div className="progress-main">
            <div className="progress-label">
              <span>TAC 348 weeks 1–4</span>
              <span className="mono">
                {done}/{LESSONS.length}
              </span>
            </div>
            <div className="progress-bar">
              <div style={{ width: `${(done / LESSONS.length) * 100}%` }} />
            </div>
          </div>
        </div>
        <div className="clock">
          <span className="mono">{now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).toUpperCase()}</span>
          <span className="mono">{ms !== null ? `millis() ${ms.toLocaleString('en-US')}` : now.toLocaleTimeString('en-US', { hour12: false })}</span>
        </div>
      </div>
    </header>
  );
}

export function Sidebar() {
  const open = useApp((s) => s.sidebarOpen);
  const overlay = useApp((s) => s.overlay);
  const set = useApp((s) => s.set);
  const r = useRunner();
  useSimVersion(250);
  const running = r.state === 'running' || r.state === 'flashing';
  const item = (id: string, label: string, icon: ReactNode, onClick: () => void, active = false) => (
    <button key={id} className={`side-item ${active ? 'on' : ''}`} onClick={onClick} aria-label={label} title={open ? undefined : label}>
      {icon}
      <span className="side-label">{label}</span>
    </button>
  );
  const toggle = (o: NonNullable<typeof overlay>) => set('overlay', overlay === o ? null : o);
  return (
    <aside className={`sidebar ${open ? 'open' : ''}`} aria-label="Main menu">
      <button className="side-toggle" onClick={() => set('sidebarOpen', !open)} aria-label={open ? 'Collapse menu' : 'Expand menu'}>
        {open ? <Icon.chevronLeft /> : <Icon.chevronRight />}
      </button>
      <div className="side-items">
        {item('home', 'Home', <Icon.home />, () => useApp.getState().setLesson('meet'))}
        {item('lessons', 'All lessons', <Icon.book />, () => toggle('lessons'), overlay === 'lessons')}
        {item('parts', 'Parts in view', <Icon.chip />, () => toggle('parts'), overlay === 'parts')}
        {item('run', running ? 'Stop the code' : 'Run the code', running ? <Icon.stop /> : <Icon.play />, () => (running ? stopCurrent() : runCurrent()), running)}
        {item('settings', 'Settings', <Icon.gear />, () => toggle('settings'), overlay === 'settings')}
        {item('about', 'About', <Icon.info />, () => toggle('about'), overlay === 'about')}
      </div>
      <div className="side-foot">
        <span className="side-foot-text">TAC 348 · USC</span>
      </div>
    </aside>
  );
}

export function ViewControls() {
  const set = useApp((s) => s.set);
  const cam = useApp((s) => s.camera);
  const labels = useApp((s) => s.showLabels);
  const flow = useApp((s) => s.showFlow);
  const schematic = useApp((s) => s.showSchematic);
  const lessonId = useApp((s) => s.lessonId);
  const lesson = lessonById(lessonId)!;
  const room = useApp((s) => s.roomLights);
  const flash = useApp((s) => s.flashlight);
  return (
    <div className="view-controls-wrap">
      <div className="view-hint">Drag to rotate · Right-drag or WASD to pan · Q / E to turn · Scroll to zoom</div>
      <div className="view-controls" role="toolbar" aria-label="View">
        <button className="vc" onClick={() => cam('rotate', 0.4)} aria-label="Turn left" title="Turn left"><Icon.rotateLeft /></button>
        <button className="vc" onClick={() => cam('rotate', -0.4)} aria-label="Turn right" title="Turn right"><Icon.rotateRight /></button>
        <span className="vc-sep" />
        <button className="vc" onClick={() => cam('zoom', 1 / 1.25)} aria-label="Zoom out" title="Zoom out"><Icon.minus /></button>
        <button className="vc" onClick={() => cam('zoom', 1.25)} aria-label="Zoom in" title="Zoom in"><Icon.plus /></button>
        <button className="vc" onClick={() => cam('reset')} aria-label="Reset view" title="Reset view"><Icon.target /></button>
        <span className="vc-sep" />
        <button className={`vc ${labels ? 'on' : ''}`} onClick={() => set('showLabels', !labels)} aria-pressed={labels} aria-label="Show labels" title="Labels"><Icon.tag /></button>
        <button className={`vc ${flow ? 'on' : ''}`} onClick={() => set('showFlow', !flow)} aria-pressed={flow} aria-label="Show current flow" title="Current flow"><Icon.flow /></button>
        <button className={`vc ${schematic ? 'on' : ''}`} onClick={() => set('showSchematic', !schematic)} aria-pressed={schematic} aria-label="Show schematic" title="Schematic"><Icon.schematic /></button>
        {lesson.props?.includes('flashlight') && (
          <>
            <span className="vc-sep" />
            <button className={`vc wide ${room ? 'on' : ''}`} onClick={() => set('roomLights', !room)} aria-pressed={room}>
              <Icon.bulb /> Room lights {room ? 'on' : 'off'}
            </button>
            <button className={`vc wide ${flash ? 'on' : ''}`} onClick={() => set('flashlight', !flash)} aria-pressed={flash}>
              <Icon.flashlight /> Flashlight {flash ? 'on' : 'off'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function partName(p: ReturnType<typeof sim.runner.circuit.parts.slice>[number]): { name: string; desc: string } | null {
  switch (p.type) {
    case 'led': return { name: `${p.color[0].toUpperCase()}${p.color.slice(1)} LED`, desc: 'Light-emitting diode: lights when current flows from the long leg to the short leg.' };
    case 'resistor': return { name: `${ohmsLabel(p.ohms)} resistor`, desc: 'Limits current, or sets a voltage together with another part.' };
    case 'button': return { name: 'Push button', desc: 'Connects its two sides while held down.' };
    case 'pot': return { name: '10 kΩ potentiometer', desc: 'A knob that slides its middle leg between the voltages on its outer legs.' };
    case 'rgbled': return { name: 'RGB LED', desc: 'Red, green and blue LEDs sharing one ground leg (common cathode).' };
    case 'photoresistor': return { name: 'Photoresistor', desc: 'Its resistance falls as light rises.' };
    case 'wire': return null;
    default: return null;
  }
}

function PartsPopover() {
  const r = useRunner();
  const parts = r.circuit.parts;
  const wires = parts.filter((p) => p.type === 'wire').length;
  const rows = [
    { name: 'Photon 2', desc: 'The Wi-Fi microcontroller running your code.' },
    { name: 'Half-size breadboard', desc: 'Columns of 5 holes connect underneath; the rails carry 3.3 V and GND.' },
    ...parts.map(partName).filter((x): x is { name: string; desc: string } => !!x),
    ...(wires ? [{ name: `${wires} jumper wires`, desc: 'Connect rows on the breadboard to the Photon 2’s pins and the rails.' }] : []),
  ];
  return (
    <div className="popover parts-pop" role="dialog" aria-label="Parts in view">
      <div className="pop-head">
        <span className="mini-head">Parts in view</span>
        <span className="muted">{rows.length}</span>
      </div>
      <ul>
        {rows.map((row, i) => (
          <li key={i}>
            <span className="part-dot" />
            <span>
              <span className="part-name">{row.name}</span>
              <span className="part-desc">{row.desc}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SettingsPopover() {
  const speed = useApp((s) => s.speed);
  const pins = useApp((s) => s.showPinChanges);
  const boot = useApp((s) => s.boot);
  const set = useApp((s) => s.set);
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="popover settings-pop" role="dialog" aria-label="Settings">
      <div className="pop-head">
        <span className="mini-head">Settings</span>
      </div>
      <label className="setting">
        <span>Simulation speed</span>
        <select value={speed} onChange={(e) => set('speed', Number(e.target.value))}>
          <option value={0.25}>¼× (slow motion)</option>
          <option value={0.5}>½×</option>
          <option value={1}>1× (real time)</option>
          <option value={2}>2×</option>
        </select>
      </label>
      <label className="setting check">
        <input type="checkbox" checked={pins} onChange={(e) => set('showPinChanges', e.target.checked)} />
        <span>Show pin changes in the serial monitor</span>
      </label>
      <label className="setting check">
        <input type="checkbox" checked={boot} onChange={(e) => set('boot', e.target.checked)} />
        <span>Show the flashing and connecting sequence on Run</span>
      </label>
      <div className="setting">
        {confirm ? (
          <span className="confirm">
            Clear progress and your code edits?
            <button className="btn-small danger" onClick={() => { useApp.getState().resetProgress(); setConfirm(false); }}>Clear</button>
            <button className="btn-small" onClick={() => setConfirm(false)}>Keep</button>
          </span>
        ) : (
          <button className="btn-small" onClick={() => setConfirm(true)}>Reset progress</button>
        )}
      </div>
    </div>
  );
}

function LessonsOverlay() {
  const completed = useApp((s) => s.completed);
  const lessonId = useApp((s) => s.lessonId);
  const weeks = [...new Set(LESSONS.map((l) => l.week))];
  return (
    <div className="overlay-panel" role="dialog" aria-label="All lessons">
      <div className="pop-head">
        <span className="mini-head">All lessons</span>
        <button className="icon-btn ghost" aria-label="Close" onClick={() => useApp.getState().set('overlay', null)}><Icon.close size={16} /></button>
      </div>
      <p className="overlay-intro">Lessons follow the TAC 348 schedule. Each one runs real Photon 2 code on a 3D breadboard wired like the course diagrams.</p>
      {weeks.map((w) => (
        <div key={w} className="week-group">
          <div className="week-head">
            <span className="week-chip">Week {w}</span>
            <span className="week-topic">{WEEK_TOPICS[w]}</span>
          </div>
          <div className="week-lessons">
            {LESSONS.filter((l) => l.week === w).map((l) => (
              <button key={l.id} className={`week-lesson ${l.id === lessonId ? 'on' : ''}`} onClick={() => useApp.getState().setLesson(l.id)}>
                <Thumb hero={l.hero} />
                <span>
                  <span className="lesson-name">{l.title}</span>
                  <span className="part-desc">{l.bullets[0].text}</span>
                </span>
                {completed[l.id] && <span className="done-badge static"><Icon.check size={12} /></span>}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function AboutOverlay() {
  return (
    <div className="overlay-panel about" role="dialog" aria-label="About">
      <div className="pop-head">
        <span className="mini-head">About Learn Photon 2</span>
        <button className="icon-btn ghost" aria-label="Close" onClick={() => useApp.getState().set('overlay', null)}><Icon.close size={16} /></button>
      </div>
      <p>
        Interactive 3D lessons for <a href="https://makingsmartdevices.com/" target="_blank" rel="noreferrer">TAC 348: Making Smart Devices</a> at USC. Each lesson wires a real
        TAC 348 circuit on a breadboard and runs your Photon 2 code in the browser: a C++ interpreter, the Device OS functions the course uses, and a circuit solver that
        works out the voltages and currents.
      </p>
      <p>
        What the simulator does not do: compile with the real toolchain, talk to real hardware, or model every Device OS feature. Use Particle Workbench and your Photon 2
        for assignments.
      </p>
      <p className="muted small">
        Lesson content adapts TAC 348 course materials by Rob Parke (CC BY-NC-SA 4.0) and is shared under the same license. Inspired by Learn Arduino by Dilum Sanjaya. Not
        affiliated with Particle Industries; Photon 2 is their product name.
      </p>
    </div>
  );
}

export function Overlays() {
  const overlay = useApp((s) => s.overlay);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && useApp.getState().set('overlay', null);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);
  if (!overlay) return null;
  return (
    <>
      <div className="overlay-scrim" onClick={() => useApp.getState().set('overlay', null)} />
      {overlay === 'parts' && <PartsPopover />}
      {overlay === 'settings' && <SettingsPopover />}
      {overlay === 'lessons' && <LessonsOverlay />}
      {overlay === 'about' && <AboutOverlay />}
    </>
  );
}
