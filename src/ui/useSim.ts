import { useEffect, useState, useSyncExternalStore } from 'react';
import { sim, useApp, currentLesson, lessonCode } from '../state/store';

/** Re-render at most every `ms` while the simulation changes. */
export function useSimVersion(ms = 100): number {
  const [v, setV] = useState(0);
  useEffect(() => {
    let last = -1;
    const t = setInterval(() => {
      const ver = sim.runner.version + sim.runner.device.version * 1000;
      if (ver !== last) {
        last = ver;
        setV((x) => x + 1);
      }
    }, ms);
    return () => clearInterval(t);
  }, [ms]);
  return v;
}

/** The current Runner; components re-render when a new lesson loads. */
export function useRunner() {
  useSyncExternalStore((f) => sim.subscribe(f), () => sim.lessonId);
  return sim.runner;
}

export function runCurrent(opts: { quick?: boolean } = {}) {
  const l = currentLesson();
  const st = useApp.getState();
  const ok = sim.runner.start(lessonCode(l), { quick: opts.quick, bootAnimation: st.boot });
  if (ok) st.markDone(l.id);
  else st.set('consoleTab', 'problems');
  sim.emit();
  return ok;
}

export function stopCurrent() {
  sim.runner.stop();
  sim.emit();
}
