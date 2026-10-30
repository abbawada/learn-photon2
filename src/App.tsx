import { useEffect, useState } from 'react';
import { Stage, Insets } from './scene/Stage';
import { Header, Sidebar, ViewControls, Overlays } from './ui/Chrome';
import { InfoPanel } from './ui/InfoPanel';
import { CodePanel } from './ui/CodePanel';
import { LessonStrip } from './ui/LessonStrip';
import { SchematicPanel } from './ui/Schematic';
import { useApp } from './state/store';

type Mode = 'desktop' | 'compact';

function useMode(): Mode {
  const get = (): Mode => (window.innerWidth >= 1080 && window.innerHeight >= 600 ? 'desktop' : 'compact');
  const [mode, setMode] = useState<Mode>(get);
  useEffect(() => {
    const on = () => setMode(get());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return mode;
}

export default function App() {
  const mode = useMode();
  const panelExpanded = useApp((s) => s.panelExpanded);
  const editorExpanded = useApp((s) => s.editorExpanded);
  const insets: Insets =
    mode === 'desktop'
      ? { left: 76, right: panelExpanded || editorExpanded ? 620 : 452, top: 92, bottom: 172 }
      : { left: 0, right: 0, top: 0, bottom: 64 };
  return (
    <div className={`app ${mode}`}>
      <div className="paper" aria-hidden />
      <Sidebar />
      <Header />
      <main className="stage-layer" aria-label="3D breadboard">
        <Stage insets={insets} />
        <SchematicPanel />
        <ViewControls />
      </main>
      <div className={`right-col ${panelExpanded || editorExpanded ? 'wide' : ''}`}>
        <InfoPanel />
        <CodePanel />
      </div>
      <LessonStrip />
      <Overlays />
    </div>
  );
}
