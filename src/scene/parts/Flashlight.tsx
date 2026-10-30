import { useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { ThreeEvent, useFrame } from '@react-three/fiber';
import { useCursor } from '@react-three/drei';
import { setLabelPos } from '../labels';
import { holeXZ, TOP } from '../layout';
import { M } from '../materials';
import { sim, useApp } from '../../state/store';
import { pauseControls } from '../controls';
import type { Part } from '../../sim/circuit';

const HEAD_Y = TOP + 8.5;

/** A flashlight hovering over the board. Drag it around; click to switch it on or off. */
export function Flashlight({ parts }: { parts: Part[] }) {
  const group = useRef<THREE.Group>(null);
  const cone = useRef<THREE.Mesh>(null);
  const spot = useRef<THREE.Mesh>(null);
  const [hover, setHover] = useState(false);
  const drag = useRef<{ moved: number; offset: THREE.Vector3 } | null>(null);
  const on = useApp((s) => s.flashlight);
  const room = useApp((s) => s.roomLights);
  useCursor(hover, 'grab');
  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), -HEAD_Y), []);
  const sensors = useMemo(
    () =>
      parts
        .filter((p): p is Extract<Part, { type: 'photoresistor' }> => p.type === 'photoresistor')
        .map((p) => {
          const [ax, az] = holeXZ(p.a);
          const [bx, bz] = holeXZ(p.b);
          return { id: p.id, x: (ax + bx) / 2, z: (az + bz) / 2 - 0.9 };
        }),
    [parts],
  );
  const pos = useRef(new THREE.Vector3(9, HEAD_Y, -13));

  useFrame(() => {
    const g = group.current;
    if (!g) return;
    g.position.copy(pos.current);
    setLabelPos('flashlight', pos.current.x, pos.current.y + 5.4, pos.current.z);
    if (cone.current) cone.current.visible = on;
    if (spot.current) spot.current.visible = on;
    const ambient = room ? 0.46 : 0.07;
    for (const s of sensors) {
      const d2 = (pos.current.x - s.x) ** 2 + (pos.current.z - s.z) ** 2;
      const beam = on ? 0.95 * Math.exp(-d2 / (2 * 3.2 * 3.2)) : 0;
      const light = Math.min(1, ambient + beam);
      const cur = sim.runner.circuit.inputs.light[s.id];
      if (cur === undefined || Math.abs(cur - light) > 0.002) sim.runner.circuit.setInput('light', s.id, light);
    }
  });

  const down = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    (e.target as Element)?.setPointerCapture?.(e.pointerId);
    // keep the point you grabbed under the cursor instead of snapping the base to it
    const hit = new THREE.Vector3();
    const offset = e.ray.intersectPlane(plane, hit) ? hit.sub(pos.current) : new THREE.Vector3();
    drag.current = { moved: 0, offset };
    pauseControls(true);
  };
  const move = (e: ThreeEvent<PointerEvent>) => {
    if (!drag.current) return;
    const hit = new THREE.Vector3();
    if (e.ray.intersectPlane(plane, hit)) {
      hit.sub(drag.current.offset);
      hit.x = Math.max(-22, Math.min(24, hit.x));
      hit.z = Math.max(-16, Math.min(14, hit.z));
      drag.current.moved += hit.distanceTo(pos.current);
      pos.current.set(hit.x, HEAD_Y, hit.z);
    }
  };
  const up = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (drag.current && drag.current.moved < 0.3) useApp.getState().set('flashlight', !useApp.getState().flashlight);
    drag.current = null;
    pauseControls(false);
  };

  return (
    <group ref={group}>
      <group onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerOver={(e) => { e.stopPropagation(); setHover(true); }} onPointerOut={() => setHover(false)}>
        <mesh position={[0, 2.4, 0]} castShadow>
          <cylinderGeometry args={[0.85, 0.85, 4.2, 24]} />
          <meshStandardMaterial color="#2c3e50" roughness={0.45} metalness={0.3} />
        </mesh>
        <mesh position={[0, 0.0, 0]} castShadow>
          <cylinderGeometry args={[1.35, 0.95, 1.2, 24]} />
          <meshStandardMaterial color="#34495e" roughness={0.4} metalness={0.4} />
        </mesh>
        <mesh position={[0, -0.62, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <circleGeometry args={[1.2, 24]} />
          <meshStandardMaterial color={on ? '#fff6cf' : '#c9cdd1'} emissive={on ? '#ffe9a0' : '#000'} emissiveIntensity={on ? 1.5 : 0} />
        </mesh>
        <mesh position={[0, 3.2, 0.86]} material={on ? M.gold : M.darkMetal}>
          <boxGeometry args={[0.5, 0.8, 0.2]} />
        </mesh>
      </group>
      <mesh ref={cone} position={[0, -(HEAD_Y - TOP) / 2 - 0.6, 0]} visible={on}>
        <coneGeometry args={[3.8, HEAD_Y - TOP - 1.2, 32, 1, true]} />
        <meshBasicMaterial color="#ffe9a0" transparent opacity={0.13} depthWrite={false} side={THREE.DoubleSide} blending={THREE.AdditiveBlending} />
      </mesh>
      <mesh ref={spot} position={[0, -(HEAD_Y - TOP) + 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]} visible={on}>
        <circleGeometry args={[3.8, 40]} />
        <meshBasicMaterial color="#fff2b8" transparent opacity={0.22} depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
    </group>
  );
}
