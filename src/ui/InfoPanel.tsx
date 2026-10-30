import type { ReactNode } from 'react';
import { useApp, InfoTab } from '../state/store';
import { lessonById } from '../lessons';
import { Icon, TopicIcon } from './Icons';

const TABS: { id: InfoTab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'wiring', label: 'Wiring' },
  { id: 'how', label: 'How it works' },
  { id: 'specs', label: 'Specs' },
];

export function InfoPanel() {
  const lessonId = useApp((s) => s.lessonId);
  const tab = useApp((s) => s.tab);
  const set = useApp((s) => s.set);
  const expanded = useApp((s) => s.panelExpanded);
  const l = lessonById(lessonId)!;
  return (
    <section className={`card info-card ${expanded ? 'expanded' : ''}`} aria-label="Lesson">
      <div className="tabs" role="tablist" aria-label="Lesson sections">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={`tab ${tab === t.id ? 'on' : ''}`} onClick={() => set('tab', t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="info-body" role="tabpanel">
        <div className="info-title-row">
          <h2 className="info-title">{l.title}</h2>
          <span className="week-chip">Week {l.week}</span>
          <button className="icon-btn ghost" aria-label={expanded ? 'Shrink panel' : 'Expand panel'} title={expanded ? 'Shrink panel' : 'Expand panel'} onClick={() => set('panelExpanded', !expanded)}>
            {expanded ? <Icon.collapse size={16} /> : <Icon.expand size={16} />}
          </button>
        </div>
        {tab === 'overview' && (
          <>
            <p className="info-text">{l.summary}</p>
            <ul className="bullets">
              {l.bullets.map((b, i) => (
                <li key={i}>
                  <span className="bullet-icon">
                    <TopicIcon name={b.icon} />
                  </span>
                  <span>{b.text}</span>
                </li>
              ))}
            </ul>
            {l.tries.length > 0 && (
              <div className="tries">
                <div className="mini-head">Try this</div>
                <ol>
                  {l.tries.map((t, i) => (
                    <li key={i}>{t}</li>
                  ))}
                </ol>
              </div>
            )}
            <div className="refs">
              {l.refs.map((r) => (
                <a key={r.url} href={r.url} target="_blank" rel="noreferrer">
                  {r.label}
                  <Icon.external size={13} />
                </a>
              ))}
            </div>
          </>
        )}
        {tab === 'wiring' && (
          <>
            <p className="info-sub">How this circuit is wired.</p>
            <table className="pin-table">
              <thead>
                <tr>
                  <th>Pin</th>
                  <th>Connects to</th>
                  <th>What it does</th>
                </tr>
              </thead>
              <tbody>
                {l.wiring.map((w, i) => (
                  <tr key={i}>
                    <td className="mono pin">{w.pin}</td>
                    <td>{w.to}</td>
                    <td>{w.does}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="info-note">The board sits in rows C and I, the same way as the course’s Fritzing diagrams.</p>
          </>
        )}
        {tab === 'how' && (
          <ol className="how">
            {l.how.map((h, i) => (
              <li key={i}>
                <Code text={h} />
              </li>
            ))}
          </ol>
        )}
        {tab === 'specs' && (
          <dl className="specs">
            {l.specs.map((s) => (
              <div key={s.k} className="spec">
                <dt>{s.k}</dt>
                <dd>{s.v}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </section>
  );
}

/** Render code-looking fragments (identifiers with parentheses, numbers with operators) in mono. */
function Code({ text }: { text: string }) {
  const re = /([A-Za-z_][\w.]*\([^()]*(?:\([^()]*\)[^()]*)*\)|[A-Z][A-Z0-9_]{2,}|\b(?:HIGH|LOW|OUTPUT|INPUT|millis|setup|loop)\b|"[^"]*")/g;
  const parts: ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    parts.push(
      <code key={k++} className="inline-code">
        {m[0]}
      </code>,
    );
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}
