// Renders one lesson's hero part on a transparent background. scripts/thumbs.mjs captures these
// as the lesson-card thumbnails, so the cards use the same models as the scene.
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useThree } from '@react-three/fiber';
import { Photon2 } from './Photon2';
import { PartView } from './parts/Components';
import { sim } from '../state/store';
import { lessonById } from '../lessons';
import { Runner } from '../sim/runner';
import type { PinDrive } from '../sim/circuit';
import { TOP } from './layout';

interface HeroDef {
  lesson: string;
  show: string[];
  board?: boolean;
  drives?: [number, PinDrive][];
  tweak?: (r: Runner) => void;
  extra?: 'cloud' | 'beam';
}

const HIGH: PinDrive = { mode: 'out', level: 1, pwm: null };
const pwm = (d: number): PinDrive => ({ mode: 'out', level: 0, pwm: d });

const HEROES: Record<string, HeroDef> = {
  board: { lesson: 'meet', show: [], board: true },
  led: { lesson: 'blink', show: ['led1'], drives: [[2, HIGH]] },
  pot: { lesson: 'knob', show: ['pot'], tweak: (r) => r.circuit.setInput('knob', 'pot', 0.7) },
  pwm: {
    lesson: 'pwm',
    show: ['led1'],
    drives: [[13, pwm(0.3)]],
    tweak: (r) => {
      const led = r.circuit.parts.find((p) => p.id === 'led1');
      if (led && led.type === 'led') led.color = 'yellow';
    },
  },
  button: { lesson: 'button', show: ['btn'] },
  rgb: { lesson: 'rgb', show: ['rgb'], drives: [[1, pwm(1)], [16, pwm(0.15)], [15, pwm(0.9)]] },
  millis: { lesson: 'millis', show: ['led1', 'led2'], drives: [[3, HIGH], [4, { mode: 'out', level: 0, pwm: null }]] },
  light: { lesson: 'light', show: ['photo'], extra: 'beam' },
  cloud: { lesson: 'cloud', show: [], extra: 'cloud' },
};

function Fit({ target }: { target: React.RefObject<THREE.Group | null> }) {
  const { camera, size } = useThree();
  useLayoutEffect(() => {
    const g = target.current;
    if (!g) return;
    const box = new THREE.Box3().setFromObject(g);
    const center = box.getCenter(new THREE.Vector3());
    const cam = camera as THREE.OrthographicCamera;
    const dir = new THREE.Vector3().setFromSphericalCoords(1, 0.92, 0.38);
    cam.position.copy(center).addScaledVector(dir, 80);
    cam.lookAt(center);
    cam.updateMatrixWorld();
    // project the box corners to find its screen extent
    const pts: THREE.Vector3[] = [];
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) pts.push(new THREE.Vector3(x, y, z));
    const inv = cam.matrixWorldInverse;
    let w = 0;
    let h = 0;
    for (const p of pts) {
      const v = p.clone().applyMatrix4(inv);
      const c = center.clone().applyMatrix4(inv);
      w = Math.max(w, Math.abs(v.x - c.x) * 2);
      h = Math.max(h, Math.abs(v.y - c.y) * 2);
    }
    cam.zoom = Math.min(size.width / w, size.height / h) * 0.86;
    cam.updateProjectionMatrix();
  }, [camera, size, target]);
  return null;
}

function Cloud() {
  return (
    <group position={[0, TOP + 3, 0]}>
      {[
        [0, 0, 0, 2.6],
        [-2.6, -0.6, 0.3, 1.9],
        [2.5, -0.5, 0.2, 2.0],
        [-1.2, 1.4, -0.2, 1.9],
        [1.3, 1.2, 0.1, 1.7],
      ].map(([x, y, z, r], i) => (
        <mesh key={i} position={[x, y, z]}>
          <sphereGeometry args={[r, 32, 20]} />
          <meshStandardMaterial color="#f7fbfd" roughness={0.7} />
        </mesh>
      ))}
      <mesh position={[0, -2.2, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[3.6, 40]} />
        <meshBasicMaterial color="#00c2f0" transparent opacity={0.35} />
      </mesh>
      <mesh position={[0, -1.4, 2.4]}>
        <sphereGeometry args={[0.5, 20, 12]} />
        <meshStandardMaterial color="#00c2f0" emissive="#00c2f0" emissiveIntensity={1.6} />
      </mesh>
    </group>
  );
}

export function ThumbStudio({ hero }: { hero: string }) {
  const def = HEROES[hero] ?? HEROES.board;
  const lesson = lessonById(def.lesson)!;
  const group = useRef<THREE.Group>(null);
  const [ready] = useState(() => {
    sim.load(lesson);
    for (const [pin, d] of def.drives ?? []) sim.runner.circuit.setDrive(pin, d);
    def.tweak?.(sim.runner);
    sim.runner.status = 'breathing-cyan';
    return true;
  });
  const parts = useMemo(() => sim.runner.circuit.parts.filter((p) => def.show.includes(p.id)), [def]);
  const photo = parts.find((p) => p.type === 'photoresistor');
  return (
    <div style={{ width: '100vw', height: '100vh', background: 'transparent' }} data-ready={ready}>
      <Canvas
        orthographic
        dpr={2}
        gl={{ antialias: true, alpha: true, toneMapping: THREE.NeutralToneMapping, preserveDrawingBuffer: true }}
        camera={{ position: [30, 40, 50], zoom: 20, near: -500, far: 500 }}
        onCreated={({ gl }) => gl.setClearColor(0x000000, 0)}
      >
        <hemisphereLight args={['#ffffff', '#c7d2dc', 1.2]} />
        <directionalLight position={[-18, 42, 26]} intensity={1.9} />
        <directionalLight position={[30, 20, -20]} intensity={0.5} />
        <group ref={group}>
          {def.board && <Photon2 />}
          {parts.map((p) => (
            <PartView key={p.id} part={p} />
          ))}
          {def.extra === 'cloud' && <Cloud />}
          {def.extra === 'beam' && photo && photo.type === 'photoresistor' && (
            <mesh position={[5, TOP + 4.2, 1.6]}>
              <coneGeometry args={[1.8, 5.2, 28, 1, true]} />
              <meshBasicMaterial color="#ffd85a" transparent opacity={0.28} depthWrite={false} side={THREE.DoubleSide} />
            </mesh>
          )}
        </group>
        <Fit target={group} />
      </Canvas>
    </div>
  );
}
