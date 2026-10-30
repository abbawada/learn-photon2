import { create } from 'zustand';
import { Runner } from '../sim/runner';
import { LESSONS, lessonById } from '../lessons';
import type { Lesson } from '../lessons/types';

const KEY = 'learn-photon2:v1';

interface Saved {
  completed: Record<string, true>;
  code: Record<string, string>;
  lesson?: string;
  showPinChanges?: boolean;
  speed?: number;
  boot?: boolean;
}

function load(): Saved {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { completed: {}, code: {}, ...JSON.parse(raw) };
  } catch {
    /* private mode or blocked storage */
  }
  return { completed: {}, code: {} };
}

function save(s: Saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

export type InfoTab = 'overview' | 'wiring' | 'how' | 'specs';
export type ConsoleTab = 'serial' | 'cloud' | 'problems';
export type Overlay = null | 'lessons' | 'parts' | 'settings' | 'about';

export interface AppState {
  lessonId: string;
  completed: Record<string, true>;
  code: Record<string, string>;
  tab: InfoTab;
  consoleTab: ConsoleTab;
  showLabels: boolean;
  showFlow: boolean;
  showSchematic: boolean;
  sidebarOpen: boolean;
  overlay: Overlay;
  hotspot: string | null;
  editorExpanded: boolean;
  panelExpanded: boolean;
  speed: number;
  showPinChanges: boolean;
  boot: boolean;
  flashlight: boolean;
  roomLights: boolean;
  /** bumps when the camera should reset or focus */
  cameraCmd: { kind: 'reset' | 'rotate' | 'zoom' | 'focus'; value?: number; at?: [number, number, number]; n: number };
  setLesson(id: string): void;
  setCode(code: string): void;
  resetCode(): void;
  markDone(id: string): void;
  resetProgress(): void;
  set<K extends keyof AppState>(k: K, v: AppState[K]): void;
  camera(kind: AppState['cameraCmd']['kind'], value?: number, at?: [number, number, number]): void;
}

const saved = load();
const firstLesson = saved.lesson && lessonById(saved.lesson) ? saved.lesson : LESSONS[0].id;

function persist(s: AppState) {
  save({ completed: s.completed, code: s.code, lesson: s.lessonId, showPinChanges: s.showPinChanges, speed: s.speed, boot: s.boot });
}

const initialLesson = hashLesson() ?? firstLesson;

export const useApp = create<AppState>((set, get) => ({
  lessonId: initialLesson,
  completed: saved.completed,
  code: saved.code,
  tab: 'overview',
  consoleTab: lessonById(initialLesson)?.console ?? 'serial',
  showLabels: true,
  showFlow: true,
  showSchematic: false,
  sidebarOpen: false,
  overlay: null,
  hotspot: null,
  editorExpanded: false,
  panelExpanded: false,
  speed: saved.speed ?? 1,
  showPinChanges: saved.showPinChanges ?? true,
  boot: saved.boot ?? true,
  flashlight: false,
  roomLights: true,
  cameraCmd: { kind: 'reset', n: 0 },
  setLesson(id) {
    if (!lessonById(id)) return;
    sim.load(lessonById(id)!);
    set({ lessonId: id, hotspot: null, tab: 'overview', overlay: null, consoleTab: lessonById(id)!.console ?? 'serial', flashlight: false, roomLights: true });
    if (location.hash !== '#' + id) history.replaceState(null, '', '#' + id);
    persist(get());
  },
  setCode(code) {
    set({ code: { ...get().code, [get().lessonId]: code } });
    persist(get());
  },
  resetCode() {
    const c = { ...get().code };
    delete c[get().lessonId];
    set({ code: c });
    persist(get());
  },
  markDone(id) {
    if (get().completed[id]) return;
    set({ completed: { ...get().completed, [id]: true } });
    persist(get());
  },
  resetProgress() {
    set({ completed: {}, code: {} });
    persist(get());
  },
  set(k, v) {
    set({ [k]: v } as Partial<AppState>);
    if (k === 'speed' || k === 'showPinChanges' || k === 'boot') persist(get());
  },
  camera(kind, value, at) {
    set({ cameraCmd: { kind, value, at, n: get().cameraCmd.n + 1 } });
  },
}));

function hashLesson(): string | null {
  const h = location.hash.replace('#', '');
  return h && lessonById(h) ? h : null;
}

export function currentLesson(): Lesson {
  return lessonById(useApp.getState().lessonId)!;
}

export function lessonCode(l: Lesson): string {
  return useApp.getState().code[l.id] ?? l.code;
}

// ---- the running simulation lives outside React ----

class Sim {
  runner: Runner;
  lessonId = '';
  private listeners = new Set<() => void>();
  constructor() {
    this.runner = new Runner([]);
  }
  load(l: Lesson) {
    if (this.lessonId === l.id) return;
    this.runner.stop();
    // clone so clicks that change a resistor or LED don't edit the lesson itself
    this.runner = new Runner(structuredClone(l.parts));
    const inp = l.inputs ?? {};
    for (const [kind, vals] of Object.entries(inp)) {
      for (const [id, v] of Object.entries(vals as Record<string, unknown>)) {
        (this.runner.circuit.inputs as unknown as Record<string, Record<string, unknown>>)[kind][id] = v;
      }
    }
    this.runner.circuit.markDirty();
    this.lessonId = l.id;
    this.emit();
  }
  emit() {
    for (const f of this.listeners) f();
  }
  subscribe(f: () => void) {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }
}

export const sim = new Sim();
sim.load(lessonById(useApp.getState().lessonId)!);

window.addEventListener('hashchange', () => {
  const id = hashLesson();
  if (id && id !== useApp.getState().lessonId) useApp.getState().setLesson(id);
});
