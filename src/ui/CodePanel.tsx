import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CodeEditor, EditorHandle, setExec, setProblems } from './CodeEditor';
import { Console, RunState, useProblems } from './Console';
import { Icon } from './Icons';
import { sim, useApp } from '../state/store';
import { lessonById } from '../lessons';
import { runCurrent, stopCurrent, useRunner, useSimVersion } from './useSim';

interface TuneState {
  from: number;
  to: number;
  options: number[];
  rect: DOMRect;
  current: string;
}

export function CodePanel() {
  const lessonId = useApp((s) => s.lessonId);
  const lesson = lessonById(lessonId)!;
  const code = useApp((s) => s.code[lessonId] ?? lesson.code);
  const expanded = useApp((s) => s.editorExpanded);
  const set = useApp((s) => s.set);
  const r = useRunner();
  useSimVersion(120);
  const handle = useRef<EditorHandle>({ view: null });
  const [tune, setTune] = useState<TuneState | null>(null);
  const [copied, setCopied] = useState(false);
  const [ranCode, setRanCode] = useState<string | null>(null);
  const problems = useProblems();

  const running = r.state === 'running' || r.state === 'flashing';
  const changed = running && ranCode !== null && ranCode !== code;

  // highlight the line that is executing
  useEffect(() => {
    let raf = 0;
    let last = -2;
    const tick = () => {
      const v = handle.current.view;
      const rr = sim.runner;
      const line = rr.state === 'running' ? rr.line : rr.state === 'crashed' || rr.state === 'error' ? -1 : -1;
      if (v && line !== last) {
        last = line;
        v.dispatch({ effects: setExec.of(line > 0 ? line : null) });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [lessonId]);

  // mark problem lines
  useEffect(() => {
    const v = handle.current.view;
    if (v) v.dispatch({ effects: setProblems.of(problems.map((p) => ({ line: p.line, severity: p.severity }))) });
  }, [problems.length, problems.map((p) => p.line).join(',')]);

  const run = (quick = false) => {
    setRanCode(code);
    runCurrent({ quick });
  };

  const jump = (line: number) => {
    const v = handle.current.view;
    if (!v || line < 1 || line > v.state.doc.lines) return;
    const l = v.state.doc.line(line);
    v.dispatch({ selection: { anchor: l.from }, scrollIntoView: true });
    v.focus();
  };

  const choose = (n: number) => {
    const v = handle.current.view;
    if (!v || !tune) return;
    v.dispatch({ changes: { from: tune.from, to: tune.to, insert: String(n) } });
    setTune(null);
    // flash the change straight away, like changing a value on the bench
    setTimeout(() => run(running), 0);
  };

  useEffect(() => {
    if (!tune) return;
    const close = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      // the mousedown that opened the popover may still be bubbling when this listener is added
      if (t.closest('.tune-pop') || t.closest('.cm-tunable')) return;
      setTune(null);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setTune(null);
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [tune]);

  const panel = (
    <section className={`card code-card ${expanded ? 'expanded' : ''}`} aria-label="Code">
      <header className="card-head">
        <div className="card-title">
          <span>Try it yourself</span>
          <span className="file mono">src/{lesson.file}</span>
        </div>
        <div className="head-actions">
          <RunState />
          <button className="icon-btn" title="Reset to the lesson's code" aria-label="Reset code" onClick={() => useApp.getState().resetCode()} disabled={code === lesson.code}>
            <Icon.undo />
          </button>
          <button
            className="icon-btn"
            title="Copy code"
            aria-label="Copy code"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(code);
                setCopied(true);
                setTimeout(() => setCopied(false), 1200);
              } catch {
                /* clipboard blocked */
              }
            }}
          >
            {copied ? <Icon.check /> : <Icon.copy />}
          </button>
          <button className="icon-btn" title={expanded ? 'Shrink editor' : 'Expand editor'} aria-label={expanded ? 'Shrink editor' : 'Expand editor'} onClick={() => set('editorExpanded', !expanded)}>
            {expanded ? <Icon.collapse /> : <Icon.expand />}
          </button>
          {running ? (
            <button className="run-btn stop" onClick={stopCurrent} aria-label="Stop" title="Stop">
              <Icon.stop size={16} />
            </button>
          ) : (
            <button className="run-btn" onClick={() => run()} aria-label="Run: flash the code to the Photon 2" title="Run (Ctrl/⌘ + Enter)">
              <Icon.play size={16} />
            </button>
          )}
        </div>
      </header>
      {r.state === 'flashing' && (
        <div className="flash-bar" aria-hidden>
          <div style={{ width: `${Math.round(r.bootFraction * 100)}%` }} />
        </div>
      )}
      <div className="editor-wrap">
        <CodeEditor
          key={lessonId}
          doc={code}
          tunables={lesson.tunables}
          handle={handle}
          onChange={(c) => useApp.getState().setCode(c)}
          onTune={(info) => setTune(info)}
          onRun={() => run()}
        />
        {changed && (
          <button className="changed-hint" onClick={() => run(true)}>
            Code changed · Run to flash it
          </button>
        )}
      </div>
      <Console onJump={jump} />
      {tune &&
        createPortal(
          <div className="tune-pop" style={{ left: tune.rect.left + tune.rect.width / 2, top: tune.rect.bottom + 6 }} role="listbox" aria-label="Pick a value">
            {tune.options.map((o) => (
              <button key={o} role="option" aria-selected={String(o) === tune.current} className={String(o) === tune.current ? 'on' : ''} onClick={() => choose(o)}>
                {o}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </section>
  );
  return panel;
}
