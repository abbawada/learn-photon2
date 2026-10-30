import { useEffect, useRef } from 'react';
import { EditorState, RangeSetBuilder, StateEffect, StateField } from '@codemirror/state';
import { Decoration, DecorationSet, EditorView, keymap, lineNumbers, highlightActiveLine, ViewPlugin, ViewUpdate, drawSelection } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { cpp } from '@codemirror/lang-cpp';
import { bracketMatching, HighlightStyle, indentOnInput, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import type { Tunable } from '../lessons/types';

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.modifier, t.operatorKeyword], color: '#7a3e9d' },
  { tag: [t.typeName, t.standard(t.typeName)], color: '#0f6f8f' },
  { tag: [t.definition(t.variableName), t.function(t.variableName)], color: '#1f4fa3' },
  { tag: [t.number, t.bool, t.atom], color: '#b5521b' },
  { tag: [t.string, t.character], color: '#2b7a3c' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: '#7b8794', fontStyle: 'italic' },
  { tag: [t.processingInstruction, t.meta], color: '#8a6d1f' },
  { tag: [t.macroName], color: '#8a6d1f' },
  { tag: [t.operator, t.punctuation], color: '#4b5866' },
]);

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '12.5px', backgroundColor: 'transparent' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.6', overflow: 'auto' },
  '.cm-content': { padding: '6px 0', caretColor: '#0b8fc7' },
  '.cm-gutters': { backgroundColor: 'transparent', border: 'none', color: '#a2adb8' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 10px 0 8px', minWidth: '28px' },
  '.cm-activeLine': { backgroundColor: 'rgba(11,143,199,0.05)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: '#4b5866' },
  '&.cm-focused': { outline: 'none' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': { backgroundColor: 'rgba(11,143,199,0.18) !important' },
  '.cm-exec': { backgroundColor: 'rgba(245,165,36,0.18)', boxShadow: 'inset 3px 0 0 #f5a524' },
  '.cm-error-line': { backgroundColor: 'rgba(200,55,45,0.10)', boxShadow: 'inset 3px 0 0 #c8372d' },
  '.cm-warn-line': { backgroundColor: 'rgba(214,150,20,0.09)', boxShadow: 'inset 3px 0 0 #d69614' },
  '.cm-tunable': {
    borderBottom: '1.5px dashed #0b8fc7',
    cursor: 'pointer',
    borderRadius: '2px',
    backgroundColor: 'rgba(11,143,199,0.08)',
  },
  '.cm-tunable:hover': { backgroundColor: 'rgba(11,143,199,0.2)' },
});

// ---- execution line ----
export const setExec = StateEffect.define<number | null>();
const execField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(setExec)) {
        if (e.value === null || e.value < 1 || e.value > tr.state.doc.lines) deco = Decoration.none;
        else {
          const line = tr.state.doc.line(e.value);
          deco = Decoration.set([Decoration.line({ class: 'cm-exec' }).range(line.from)]);
        }
      }
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

// ---- problem lines ----
export const setProblems = StateEffect.define<{ line: number; severity: 'error' | 'warning' }[]>();
const problemField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(setProblems)) {
        const b = new RangeSetBuilder<Decoration>();
        const seen = new Set<number>();
        const sorted = [...e.value].sort((a, c) => a.line - c.line);
        for (const p of sorted) {
          if (p.line < 1 || p.line > tr.state.doc.lines || seen.has(p.line)) continue;
          seen.add(p.line);
          b.add(tr.state.doc.line(p.line).from, tr.state.doc.line(p.line).from, Decoration.line({ class: p.severity === 'error' ? 'cm-error-line' : 'cm-warn-line' }));
        }
        deco = b.finish();
      }
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

// ---- clickable numbers ----
function tunablePlugin(tunables: Tunable[]) {
  const build = (view: EditorView) => {
    const b = new RangeSetBuilder<Decoration>();
    const text = view.state.doc.toString();
    const marks: { from: number; to: number; i: number }[] = [];
    tunables.forEach((tn, i) => {
      const numMatch = /-?\d+(\.\d+)?/.exec(tn.match);
      if (!numMatch) return;
      const prefix = tn.match.slice(0, numMatch.index).replace(/\s+/g, '\\s*').replace(/[()[\]]/g, (c) => '\\' + c);
      const suffix = tn.match.slice(numMatch.index + numMatch[0].length).replace(/\s+/g, '\\s*').replace(/[()[\]]/g, (c) => '\\' + c);
      const re = new RegExp(`(${prefix})(-?\\d+(?:\\.\\d+)?)(${suffix})`, 'g');
      let m: RegExpExecArray | null;
      while ((m = re.exec(text))) {
        const from = m.index + m[1].length;
        marks.push({ from, to: from + m[2].length, i });
      }
    });
    marks.sort((a, c) => a.from - c.from);
    for (const mk of marks) b.add(mk.from, mk.to, Decoration.mark({ class: 'cm-tunable', attributes: { 'data-tunable': String(mk.i), title: 'Click to try other values' } }));
    return b.finish();
  };
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = build(view);
      }
      update(u: ViewUpdate) {
        if (u.docChanged) this.decorations = build(u.view);
      }
    },
    { decorations: (v) => v.decorations },
  );
}

export interface EditorHandle {
  view: EditorView | null;
}

interface Props {
  doc: string;
  tunables?: Tunable[];
  onChange(doc: string): void;
  onTune?(info: { from: number; to: number; options: number[]; rect: DOMRect; current: string }): void;
  handle?: React.MutableRefObject<EditorHandle>;
  onRun?(): void;
}

export function CodeEditor({ doc, tunables = [], onChange, onTune, handle, onRun }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const cbs = useRef({ onChange, onTune, onRun });
  cbs.current = { onChange, onTune, onRun };

  useEffect(() => {
    if (!host.current) return;
    const v = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc,
        extensions: [
          lineNumbers(),
          highlightActiveLine(),
          drawSelection(),
          history(),
          indentOnInput(),
          bracketMatching(),
          cpp(),
          syntaxHighlighting(highlight),
          keymap.of([
            { key: 'Mod-Enter', run: () => { cbs.current.onRun?.(); return true; } },
            ...defaultKeymap,
            ...historyKeymap,
            indentWithTab,
          ]),
          theme,
          execField,
          problemField,
          tunablePlugin(tunables),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) cbs.current.onChange(u.state.doc.toString());
          }),
          EditorView.domEventHandlers({
            mousedown(ev, vw) {
              const el = (ev.target as HTMLElement).closest('[data-tunable]') as HTMLElement | null;
              if (!el || !cbs.current.onTune) return false;
              const i = Number(el.dataset.tunable);
              const pos = vw.posAtDOM(el);
              const text = el.textContent ?? '';
              cbs.current.onTune({ from: pos, to: pos + text.length, options: tunables[i].options, rect: el.getBoundingClientRect(), current: text });
              ev.preventDefault();
              return true;
            },
          }),
          EditorView.contentAttributes.of({ 'aria-label': 'Code editor' }),
        ],
      }),
    });
    view.current = v;
    if (handle) handle.current.view = v;
    return () => {
      v.destroy();
      view.current = null;
      if (handle) handle.current.view = null;
    };
    // the editor is recreated per lesson via the key prop
  }, []);

  // replace the document when it changes from outside (reset code)
  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== doc) {
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: doc } });
    }
  }, [doc]);

  return <div className="editor-host" ref={host} />;
}
