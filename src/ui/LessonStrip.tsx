import { useEffect, useRef, useState } from 'react';
import { useApp } from '../state/store';
import { LESSONS } from '../lessons';
import { Icon, TopicIcon } from './Icons';
import type { IconName } from '../lessons/types';

const HERO_ICON: Record<string, IconName> = {
  board: 'chip', led: 'led', pot: 'knob', pwm: 'wave', button: 'button', rgb: 'palette', millis: 'clock', light: 'sun', cloud: 'cloud',
};

export function Thumb({ hero }: { hero: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span className="thumb thumb-icon">
        <TopicIcon name={HERO_ICON[hero] ?? 'chip'} size={26} />
      </span>
    );
  }
  return <img className="thumb" src={`thumbs/${hero}.png`} alt="" onError={() => setFailed(true)} draggable={false} />;
}

export function LessonStrip() {
  const lessonId = useApp((s) => s.lessonId);
  const completed = useApp((s) => s.completed);
  const setLesson = useApp((s) => s.setLesson);
  const row = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: true });

  const update = () => {
    const el = row.current;
    if (!el) return;
    setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  };
  useEffect(() => {
    update();
    const el = row.current;
    if (!el) return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const el = row.current?.querySelector(`[data-lesson="${lessonId}"]`) as HTMLElement | null;
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }, [lessonId]);

  const scroll = (dir: number) => row.current?.scrollBy({ left: dir * row.current.clientWidth * 0.7, behavior: 'smooth' });

  return (
    <nav className="lessons" aria-label="Lessons">
      <div className="lessons-head">
        <span className="mini-head">Lessons</span>
        <span className="lessons-sub">TAC 348 weeks 1–4</span>
      </div>
      <div className="lessons-row-wrap">
        {edges.left && (
          <button className="strip-arrow left" aria-label="Earlier lessons" onClick={() => scroll(-1)}>
            <Icon.chevronLeft />
          </button>
        )}
        <div className="lessons-row" ref={row} onScroll={update}>
          {LESSONS.map((l, i) => (
            <button
              key={l.id}
              data-lesson={l.id}
              className={`lesson-card ${l.id === lessonId ? 'on' : ''}`}
              onClick={() => setLesson(l.id)}
              aria-current={l.id === lessonId ? 'page' : undefined}
              aria-label={`Lesson ${i + 1}: ${l.title}, week ${l.week}${completed[l.id] ? ', done' : ''}`}
            >
              <Thumb hero={l.hero} />
              <span className="lesson-card-text">
                <span className="lesson-week">Week {l.week}</span>
                <span className="lesson-name">
                  {i + 1}. {l.card}
                </span>
              </span>
              {completed[l.id] ? (
                <span className="done-badge" aria-hidden>
                  <Icon.check size={12} />
                </span>
              ) : null}
              <Icon.chevronRight size={16} className="lesson-chev" />
            </button>
          ))}
        </div>
        {edges.right && (
          <button className="strip-arrow right" aria-label="More lessons" onClick={() => scroll(1)}>
            <Icon.chevronRight />
          </button>
        )}
      </div>
    </nav>
  );
}
