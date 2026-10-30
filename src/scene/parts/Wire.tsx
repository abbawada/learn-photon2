import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { holeXZ, TOP, WIRE_COLORS } from '../layout';
import { M } from '../materials';
import { sim, useApp } from '../../state/store';
import type { Part } from '../../sim/circuit';

type WirePart = Extract<Part, { type: 'wire' }>;

export function wireCurve(w: WirePart): THREE.CatmullRomCurve3 {
  const [ax, az] = holeXZ(w.from);
  const [bx, bz] = holeXZ(w.to);
  const dist = Math.hypot(bx - ax, bz - az);
  const H = TOP + Math.min(4.2, Math.max(1.3, 0.7 + dist * 0.16)) + (w.lift ?? 0);
  const pts: THREE.Vector3[] = [new THREE.Vector3(ax, TOP + 0.35, az), new THREE.Vector3(ax, TOP + 0.9, az)];
  if (w.via && w.via.length) {
    for (const [x, z] of w.via) pts.push(new THREE.Vector3(x, H, z));
  } else if (dist > 2.5) {
    pts.push(new THREE.Vector3(ax + (bx - ax) * 0.3, H, az + (bz - az) * 0.3));
    pts.push(new THREE.Vector3(ax + (bx - ax) * 0.7, H, az + (bz - az) * 0.7));
  } else {
    pts.push(new THREE.Vector3((ax + bx) / 2, TOP + 1.4 + (w.lift ?? 0), (az + bz) / 2));
  }
  pts.push(new THREE.Vector3(bx, TOP + 0.9, bz), new THREE.Vector3(bx, TOP + 0.35, bz));
  return new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
}

const dotGeo = new THREE.SphereGeometry(0.3, 12, 10);
const dotMat = new THREE.MeshBasicMaterial({ color: '#ffc83d', toneMapped: false });
const tipGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.5, 10);

export function Wire({ part }: { part: WirePart }) {
  const curve = useMemo(() => wireCurve(part), [part]);
  const geo = useMemo(() => new THREE.TubeGeometry(curve, Math.max(24, Math.round(curve.getLength() * 3)), 0.21, 10, false), [curve]);
  const length = useMemo(() => curve.getLength(), [curve]);
  // dots every 1.6 units at full current; sparser when only a trickle flows (e.g. through the knob)
  const maxDots = Math.max(3, Math.round(length / 1.6));
  const dots = useRef<THREE.InstancedMesh>(null);
  const phase = useRef(Math.random());
  const tmp = useMemo(() => new THREE.Object3D(), []);
  const showFlow = useApp((s) => s.showFlow);
  const color = WIRE_COLORS[part.color] ?? part.color;
  const [ax, az] = holeXZ(part.from);
  const [bx, bz] = holeXZ(part.to);

  useFrame((_, dt) => {
    const inst = dots.current;
    if (!inst) return;
    const r = sim.runner;
    const running = r.state === 'running';
    const amps = running ? r.circuit.result().current.get(part.id) ?? 0 : 0;
    const visible = showFlow && Math.abs(amps) > 4e-5;
    inst.visible = visible;
    if (!visible) return;
    const strength = Math.min(1, Math.abs(amps) / 0.002);
    const n = Math.max(2, Math.round(maxDots * (0.35 + 0.65 * strength)));
    inst.count = n;
    const speed = Math.min(14, Math.max(1.6, (Math.abs(amps) / 0.001) * 2.2));
    phase.current = (phase.current + (Math.sign(amps) * speed * dt) / length + 1) % 1;
    const scale = 0.6 + 0.4 * strength;
    for (let i = 0; i < n; i++) {
      const t = (i / n + phase.current) % 1;
      curve.getPointAt(t, tmp.position);
      tmp.scale.setScalar(scale);
      tmp.updateMatrix();
      inst.setMatrixAt(i, tmp.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
  });

  return (
    <group>
      <mesh geometry={geo} castShadow>
        <meshStandardMaterial color={color} roughness={0.45} />
      </mesh>
      <mesh geometry={tipGeo} position={[ax, TOP + 0.12, az]} material={M.leg} />
      <mesh geometry={tipGeo} position={[bx, TOP + 0.12, bz]} material={M.leg} />
      <instancedMesh ref={dots} args={[dotGeo, dotMat, maxDots]} visible={false} />
    </group>
  );
}
