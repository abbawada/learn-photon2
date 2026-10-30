import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { CameraControls, Environment, Grid, Lightformer } from '@react-three/drei';
import { Breadboard } from './Breadboard';
import { Photon2 } from './Photon2';
import { Wire } from './parts/Wire';
import { PartView } from './parts/Components';
import { Flashlight } from './parts/Flashlight';
import { Hotspots } from './Hotspots';
import { Anchor, LabelTracker } from './labels';
import { setControls } from './controls';
import { sim, useApp } from '../state/store';
import { lessonById } from '../lessons';
import type { Lesson } from '../lessons/types';

export interface Insets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const DEFAULT_AZ = 0.38;
const DEFAULT_POLAR = 0.92;

function Ticker() {
  useFrame((_, dt) => {
    sim.runner.speed = useApp.getState().speed;
    sim.runner.tick(dt * 1000);
  });
  return null;
}

function CameraRig({ lesson, insets }: { lesson: Lesson; insets: Insets }) {
  const ref = useRef<CameraControls>(null);
  const { camera, size } = useThree();
  const cmd = useApp((s) => s.cameraCmd);

  const fitZoom = () => {
    const w = Math.max(200, size.width - insets.left - insets.right);
    const h = Math.max(200, size.height - insets.top - insets.bottom);
    return Math.min(w / 42, h / 31) * (lesson.camera?.zoom ?? 1);
  };

  const home = (smooth: boolean) => {
    const c = ref.current;
    if (!c) return;
    const t = lesson.camera?.target ?? [0, 3, 0];
    const az = lesson.camera?.azimuth ?? DEFAULT_AZ;
    const polar = lesson.camera?.polar ?? DEFAULT_POLAR;
    const r = 80;
    const pos = new THREE.Vector3().setFromSphericalCoords(r, polar, az).add(new THREE.Vector3(...t));
    c.setLookAt(pos.x, pos.y, pos.z, t[0], t[1], t[2], smooth);
    c.zoomTo(fitZoom(), smooth);
  };

  // keep the scene centred in the space the panels leave free
  useLayoutEffect(() => {
    const cam = camera as THREE.OrthographicCamera;
    const dx = (insets.right - insets.left) / 2;
    const dy = (insets.bottom - insets.top) / 2;
    cam.setViewOffset(size.width, size.height, dx, dy, size.width, size.height);
    cam.updateProjectionMatrix();
  }, [camera, size.width, size.height, insets.left, insets.right, insets.top, insets.bottom]);

  useEffect(() => {
    setControls(ref.current);
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__lp = { sim, controls: ref.current, camera };
    return () => setControls(null);
  }, []);

  useEffect(() => {
    home(false);
  }, [lesson.id, size.width, size.height]);

  useEffect(() => {
    const c = ref.current;
    if (!c || cmd.n === 0) return;
    if (cmd.kind === 'reset') home(true);
    else if (cmd.kind === 'rotate') c.rotate(cmd.value ?? 0, 0, true);
    else if (cmd.kind === 'zoom') c.zoomTo(c.camera.zoom * (cmd.value ?? 1), true);
    else if (cmd.kind === 'focus' && cmd.at) {
      c.moveTo(cmd.at[0], cmd.at[1], cmd.at[2], true);
      c.zoomTo(fitZoom() * 1.8, true);
    }
  }, [cmd.n]);

  useEffect(() => {
    const keys = new Set<string>();
    const typing = () => {
      const a = document.activeElement as HTMLElement | null;
      return !!a && (a.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName));
    };
    const down = (e: KeyboardEvent) => {
      if (typing() || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'q', 'e'].includes(k)) keys.add(k);
      if (k === '=' || k === '+') ref.current?.zoomTo(ref.current.camera.zoom * 1.2, true);
      if (k === '-' || k === '_') ref.current?.zoomTo(ref.current.camera.zoom / 1.2, true);
    };
    const up = (e: KeyboardEvent) => keys.delete(e.key.toLowerCase());
    const blur = () => keys.clear();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    let raf = 0;
    const loop = () => {
      const c = ref.current;
      if (c && keys.size) {
        const s = 0.5;
        if (keys.has('w')) c.forward(s, false);
        if (keys.has('s')) c.forward(-s, false);
        if (keys.has('a')) c.truck(-s, 0, false);
        if (keys.has('d')) c.truck(s, 0, false);
        if (keys.has('q')) c.rotate(0.025, 0, false);
        if (keys.has('e')) c.rotate(-0.025, 0, false);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, []);

  return (
    <CameraControls
      ref={ref}
      makeDefault
      minPolarAngle={0.08}
      maxPolarAngle={1.32}
      minZoom={4}
      maxZoom={160}
      dollyToCursor
      smoothTime={0.28}
      draggingSmoothTime={0.08}
    />
  );
}

function useSimParts() {
  // re-render when the simulation reloads (new lesson)
  useSyncExternalStore((f) => sim.subscribe(f), () => sim.lessonId);
  return sim.runner.circuit.parts;
}

function Scene({ lesson, insets }: { lesson: Lesson; insets: Insets }) {
  const parts = useSimParts();
  const wires = parts.filter((p) => p.type === 'wire');
  const others = parts.filter((p) => p.type !== 'wire');
  return (
    <>
      {/* soft studio reflections so metal parts read as metal (no network HDR needed) */}
      <Environment resolution={128} frames={1} environmentIntensity={0.55}>
        <Lightformer form="rect" intensity={2.2} position={[0, 30, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[60, 60, 1]} />
        <Lightformer form="rect" intensity={1.2} position={[-40, 10, 20]} rotation={[0, Math.PI / 3, 0]} scale={[40, 20, 1]} />
        <Lightformer form="rect" intensity={0.8} position={[40, 10, -20]} rotation={[0, -Math.PI / 2.5, 0]} scale={[40, 20, 1]} />
        <Lightformer form="ring" color="#bfe9ff" intensity={0.6} position={[0, 15, 40]} scale={12} />
      </Environment>
      <hemisphereLight args={['#ffffff', '#c7d2dc', 0.85]} />
      <directionalLight
        position={[-18, 42, 26]}
        intensity={1.9}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-34}
        shadow-camera-right={34}
        shadow-camera-top={30}
        shadow-camera-bottom={-30}
        shadow-camera-near={1}
        shadow-camera-far={120}
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
      />
      <directionalLight position={[30, 20, -20]} intensity={0.45} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
        <planeGeometry args={[400, 400]} />
        <shadowMaterial opacity={0.13} />
      </mesh>
      <Grid
        position={[0, -0.02, 0]}
        infiniteGrid
        cellSize={2.5}
        sectionSize={12.5}
        cellThickness={0.6}
        sectionThickness={1}
        cellColor="#c9d4de"
        sectionColor="#adbccb"
        fadeDistance={400}
        fadeStrength={1}
        followCamera={false}
      />
      <Breadboard />
      <Photon2 onReset={() => sim.runner.reset()} onMode={() => useApp.getState().set('hotspot', 'mode')} />
      {others.map((p) => (
        <PartView key={p.id} part={p} />
      ))}
      {wires.map((p) => p.type === 'wire' && <Wire key={p.id} part={p} />)}
      {lesson.props?.includes('flashlight') && <Flashlight parts={parts} />}
      <LabelTracker />
      <CameraRig lesson={lesson} insets={insets} />
      <Ticker />
    </>
  );
}

function FlashlightLabel() {
  const on = useApp((s) => s.flashlight);
  return (
    <Anchor id="flashlight" at={[4, 17.3, -13]}>
      <div className="hs-float">Flashlight · drag it, click to switch {on ? 'off' : 'on'}</div>
    </Anchor>
  );
}

export function Stage({ insets }: { insets: Insets }) {
  const lessonId = useApp((s) => s.lessonId);
  const lesson = useMemo(() => lessonById(lessonId)!, [lessonId]);
  const showLabels = useApp((s) => s.showLabels);
  return (
    <div className="stage-wrap">
      <Canvas
        className="stage-canvas"
        orthographic
        shadows="percentage"
        dpr={[1, 2]}
        gl={{ antialias: true, toneMapping: THREE.NeutralToneMapping }}
        camera={{ position: [30, 40, 50], zoom: 18, near: -500, far: 500 }}
        onPointerMissed={() => useApp.getState().set('hotspot', null)}
      >
        <Suspense fallback={null}>
          <Scene lesson={lesson} insets={insets} />
        </Suspense>
      </Canvas>
      <div className="label-layer" key={lesson.id}>
        <Hotspots spots={lesson.hotspots} />
        {showLabels && lesson.props?.includes('flashlight') && <FlashlightLabel />}
      </div>
    </div>
  );
}
