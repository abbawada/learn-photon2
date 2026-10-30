import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { Edges, useCursor } from '@react-three/drei';
import { holeXZ, TOP } from '../layout';
import { M, EDGE, LED_BODY, LED_HEX, resistorBands } from '../materials';
import { glowTexture, photocellTexture } from '../textures';
import { sim } from '../../state/store';
import { pauseControls } from '../controls';
import type { LedColor, Part } from '../../sim/circuit';

type P<T extends Part['type']> = Extract<Part, { type: T }>;

const legGeo = new THREE.CylinderGeometry(0.07, 0.07, 1, 8);

/** A straight metal leg between two points. */
function Leg({ from, to, r = 0.07 }: { from: [number, number, number]; to: [number, number, number]; r?: number }) {
  const { pos, quat, len } = useMemo(() => {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const dir = b.clone().sub(a);
    const len = dir.length();
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    return { pos: mid, quat, len };
  }, [from, to]);
  return <mesh geometry={legGeo} position={pos} quaternion={quat} scale={[r / 0.07, len, r / 0.07]} material={M.leg} />;
}

function useGlow() {
  return useMemo(() => glowTexture(), []);
}

function bumpVersion() {
  sim.runner.circuit.markDirty();
  sim.emit();
}

// ---------------- LED ----------------

const LED_ORDER: LedColor[] = ['red', 'yellow', 'green', 'blue', 'white'];

export function Led({ part }: { part: P<'led'> }) {
  const [ax, az] = holeXZ(part.anode);
  const [cx, cz] = holeXZ(part.cathode);
  const x = (ax + cx) / 2;
  const z = (az + cz) / 2;
  const y0 = TOP + 1.7;
  const [color, setColor] = useState<LedColor>(part.color);
  const [hover, setHover] = useState(false);
  useCursor(hover && !!part.colors);
  const glow = useRef<THREE.Sprite>(null);
  const glowTex = useGlow();
  const lit = useMemo(() => new THREE.Color(LED_HEX[color]), [color]);
  const lens = useMemo(
    () => new THREE.MeshStandardMaterial({ color: LED_BODY[color], roughness: 0.22, transparent: true, opacity: 0.94, emissive: LED_HEX[color], emissiveIntensity: 0 }),
    [color],
  );
  const offColor = useMemo(() => new THREE.Color(LED_BODY[color]), [color]);
  const onColor = useMemo(() => new THREE.Color(LED_HEX[color]), [color]);
  const flange = useMemo(() => new THREE.MeshStandardMaterial({ color: LED_BODY[color], roughness: 0.35, transparent: true, opacity: 0.92 }), [color]);
  useEffect(() => () => { lens.dispose(); flange.dispose(); }, [lens, flange]);

  useFrame(() => {
    const b = sim.runner.circuit.result().led.get(part.id) ?? 0;
    // a lit lens takes on the light's own color; emissive alone washes red out to pink
    lens.color.copy(offColor).lerp(onColor, Math.min(1, b * 1.4));
    lens.emissive.copy(lit);
    lens.emissiveIntensity = b * 0.9;
    if (glow.current) {
      const m = glow.current.material as THREE.SpriteMaterial;
      m.opacity = Math.min(0.95, b * 1.1);
      const s = 4 + b * 7;
      glow.current.scale.set(s, s, 1);
      glow.current.visible = b > 0.01;
    }
  });

  const click = (e: ThreeEvent<MouseEvent>) => {
    if (!part.colors) return;
    e.stopPropagation();
    const list = part.colors.length ? part.colors : LED_ORDER;
    const next = list[(list.indexOf(color) + 1) % list.length];
    part.color = next;
    setColor(next);
    bumpVersion();
  };

  return (
    <group>
      <Leg from={[ax, TOP, az]} to={[ax, y0, az]} />
      <Leg from={[cx, TOP, cz]} to={[cx, y0, cz]} />
      <group position={[x, y0, z]} onClick={click} onPointerOver={(e) => { e.stopPropagation(); setHover(true); }} onPointerOut={() => setHover(false)}>
        <mesh position={[0, 0.15, 0]} material={flange} castShadow>
          <cylinderGeometry args={[1.12, 1.12, 0.3, 28]} />
        </mesh>
        <mesh position={[0, 1.15, 0]} material={lens} castShadow>
          <cylinderGeometry args={[0.98, 0.98, 1.7, 28]} />
        </mesh>
        <mesh position={[0, 2.0, 0]} material={lens} castShadow>
          <sphereGeometry args={[0.98, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2]} />
        </mesh>
        <sprite ref={glow} position={[0, 1.6, 0]} visible={false}>
          <spriteMaterial map={glowTex} color={LED_HEX[color]} transparent depthWrite={false} blending={THREE.AdditiveBlending} opacity={0} />
        </sprite>
      </group>
    </group>
  );
}

// ---------------- Resistor ----------------

function resistorProfile(): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  const L = 1.25;
  const N = 24;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const y = -L + 2 * L * t;
    const end = Math.max(0, 1 - Math.min(Math.abs(y + 0.88), Math.abs(y - 0.88)) / 0.4);
    let r = 0.36 + 0.08 * end;
    if (Math.abs(y) > L - 0.12) r *= Math.sqrt(Math.max(0, 1 - ((Math.abs(y) - (L - 0.12)) / 0.12) ** 2)) * 0.6 + 0.4;
    pts.push(new THREE.Vector2(r, y));
  }
  return pts;
}
const resistorGeo = new THREE.LatheGeometry(resistorProfile(), 24);

export function Resistor({ part }: { part: P<'resistor'> }) {
  const [ax, az] = holeXZ(part.a);
  const [bx, bz] = holeXZ(part.b);
  const [ohms, setOhms] = useState(part.ohms);
  const [hover, setHover] = useState(false);
  useCursor(hover && !!part.cycle);
  const y = TOP + 0.95;
  const mx = (ax + bx) / 2;
  const mz = (az + bz) / 2;
  const angle = Math.atan2(bz - az, bx - ax);
  const dist = Math.hypot(bx - ax, bz - az);
  const half = Math.min(1.25, dist / 2 - 0.25);
  const bands = resistorBands(ohms);
  const ux = Math.cos(angle);
  const uz = Math.sin(angle);
  const endA: [number, number, number] = [mx - ux * half, y, mz - uz * half];
  const endB: [number, number, number] = [mx + ux * half, y, mz + uz * half];
  const click = (e: ThreeEvent<MouseEvent>) => {
    if (!part.cycle) return;
    e.stopPropagation();
    const next = part.cycle[(part.cycle.indexOf(ohms) + 1) % part.cycle.length];
    part.ohms = next;
    setOhms(next);
    bumpVersion();
  };
  const scale = half / 1.25;
  return (
    <group>
      <Leg from={[ax, TOP, az]} to={[ax, y, az]} />
      <Leg from={[bx, TOP, bz]} to={[bx, y, bz]} />
      <Leg from={[ax, y, az]} to={endA} />
      <Leg from={[bx, y, bz]} to={endB} />
      <group position={[mx, y, mz]} rotation={[0, -angle, Math.PI / 2]} onClick={click} onPointerOver={(e) => { e.stopPropagation(); setHover(true); }} onPointerOut={() => setHover(false)}>
        <mesh geometry={resistorGeo} material={M.resistorBody} scale={[1, scale, 1]} castShadow />
        {[-0.62, -0.32, -0.02, 0.72].map((by, i) => (
          <mesh key={i} position={[0, by * scale, 0]}>
            <cylinderGeometry args={[i === 0 || i === 3 ? 0.44 : 0.4, i === 0 || i === 3 ? 0.44 : 0.4, 0.15 * scale, 20]} />
            <meshStandardMaterial color={bands[i]} roughness={i === 3 ? 0.35 : 0.6} metalness={i === 3 ? 0.6 : 0} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

// ---------------- Push button ----------------

const CAP_COLORS: Record<string, string> = { red: '#d8352c', blue: '#2f6fd6', green: '#2ea256', yellow: '#efc22f', black: '#2a2d31' };

export function PushButton({ part }: { part: P<'button'> }) {
  const holes = [...part.a, ...part.b].map(holeXZ);
  const x = holes.reduce((s, h) => s + h[0], 0) / 4;
  const z = holes.reduce((s, h) => s + h[1], 0) / 4;
  const cap = useRef<THREE.Mesh>(null);
  const [hover, setHover] = useState(false);
  const pressed = useRef(false);
  useCursor(hover);
  const set = (v: boolean) => {
    if (pressed.current === v) return;
    pressed.current = v;
    sim.runner.circuit.setInput('pressed', part.id, v);
    sim.emit();
  };
  useEffect(() => {
    const up = () => set(false);
    window.addEventListener('pointerup', up);
    window.addEventListener('blur', up);
    return () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('blur', up);
    };
  });
  useFrame(() => {
    const p = !!sim.runner.circuit.inputs.pressed[part.id];
    if (cap.current) cap.current.position.y = THREE.MathUtils.lerp(cap.current.position.y, p ? 1.55 : 1.95, 0.5);
  });
  const by = TOP + 0.35;
  return (
    <group>
      {holes.map(([hx, hz], i) => (
        <Leg key={i} from={[hx, TOP, hz]} to={[hx + (x - hx) * 0.35, by, hz + (z - hz) * 0.35]} r={0.09} />
      ))}
      <group
        position={[x, by, z]}
        onPointerDown={(e) => { e.stopPropagation(); (e.target as Element)?.setPointerCapture?.(e.pointerId); set(true); }}
        onPointerUp={(e) => { e.stopPropagation(); set(false); }}
        onPointerOver={(e) => { e.stopPropagation(); setHover(true); }}
        onPointerOut={() => setHover(false)}
      >
        <mesh position={[0, 0.55, 0]} material={M.black} castShadow>
          <boxGeometry args={[3.9, 1.1, 3.9]} />
          <Edges threshold={20} color="#000" transparent opacity={0.5} />
        </mesh>
        <mesh position={[0, 1.13, 0]} material={M.metal}>
          <boxGeometry args={[3.7, 0.08, 3.7]} />
        </mesh>
        {[[-1.45, -1.45], [1.45, -1.45], [-1.45, 1.45], [1.45, 1.45]].map(([dx, dz], i) => (
          <mesh key={i} position={[dx, 1.2, dz]} material={M.black}>
            <cylinderGeometry args={[0.28, 0.28, 0.12, 12]} />
          </mesh>
        ))}
        <mesh ref={cap} position={[0, 1.95, 0]} castShadow>
          <cylinderGeometry args={[1.28, 1.36, 1.3, 32]} />
          <meshStandardMaterial color={CAP_COLORS[part.color ?? 'red'] ?? part.color} roughness={0.45} />
        </mesh>
      </group>
    </group>
  );
}

// ---------------- Potentiometer ----------------

export function Potentiometer({ part }: { part: P<'pot'> }) {
  const holes = part.pins.map(holeXZ);
  const x = holes[1][0];
  const z = holes[1][1] - 1.7;
  const knob = useRef<THREE.Group>(null);
  const [hover, setHover] = useState(false);
  const [drag, setDrag] = useState(false);
  useCursor(hover || drag, drag ? 'grabbing' : 'grab');
  const { camera, gl } = useThree();
  const dragState = useRef<{ last: number } | null>(null);
  const y = TOP + 0.9;

  const screenCenter = () => {
    const v = new THREE.Vector3(x, y + 1.6, z).project(camera);
    const rect = gl.domElement.getBoundingClientRect();
    return { cx: rect.left + ((v.x + 1) / 2) * rect.width, cy: rect.top + ((1 - v.y) / 2) * rect.height };
  };

  useEffect(() => {
    if (!drag) return;
    const move = (ev: PointerEvent) => {
      const { cx, cy } = screenCenter();
      const a = Math.atan2(ev.clientY - cy, ev.clientX - cx);
      const st = dragState.current!;
      let d = a - st.last;
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      st.last = a;
      const cur = sim.runner.circuit.inputs.knob[part.id] ?? 0.5;
      const next = Math.max(0, Math.min(1, cur + d / (Math.PI * 1.5)));
      sim.runner.circuit.setInput('knob', part.id, next);
    };
    const up = () => {
      setDrag(false);
      pauseControls(false);
      sim.emit();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [drag]);

  useFrame(() => {
    const v = sim.runner.circuit.inputs.knob[part.id] ?? 0.5;
    // 270° of travel; clockwise (seen from above) turns it up
    if (knob.current) knob.current.rotation.y = THREE.MathUtils.degToRad(135 - 270 * v);
  });

  const down = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const { cx, cy } = screenCenter();
    dragState.current = { last: Math.atan2(e.nativeEvent.clientY - cy, e.nativeEvent.clientX - cx) };
    pauseControls(true);
    setDrag(true);
  };

  return (
    <group>
      {holes.map(([hx, hz], i) => (
        <Leg key={i} from={[hx, TOP, hz]} to={[hx, y - 0.1, hz - 0.4]} r={0.09} />
      ))}
      <mesh position={[x, y - 0.1, z + 0.2]} material={M.potBlue} castShadow>
        <boxGeometry args={[3.8, 1.3, 3.8]} />
        <Edges threshold={20} color="#1b3360" transparent opacity={0.6} />
      </mesh>
      <group ref={knob} position={[x, y + 0.55, z + 0.2]} onPointerDown={down} onPointerOver={(e) => { e.stopPropagation(); setHover(true); }} onPointerOut={() => setHover(false)}>
        <mesh position={[0, 0.5, 0]} material={M.black} castShadow>
          <cylinderGeometry args={[1.55, 1.65, 1.0, 24]} />
        </mesh>
        {Array.from({ length: 18 }, (_, i) => (
          <mesh key={i} position={[Math.cos((i / 18) * Math.PI * 2) * 1.62, 0.5, Math.sin((i / 18) * Math.PI * 2) * 1.62]} rotation={[0, -(i / 18) * Math.PI * 2, 0]} material={M.black}>
            <boxGeometry args={[0.14, 0.95, 0.22]} />
          </mesh>
        ))}
        <mesh position={[0, 1.02, -0.85]}>
          <boxGeometry args={[0.22, 0.05, 1.3]} />
          <meshStandardMaterial color="#f5f5f2" />
        </mesh>
      </group>
    </group>
  );
}

// ---------------- RGB LED ----------------

const WHITE_LENS = new THREE.Color('#f4f5f6');

export function RgbLed({ part }: { part: P<'rgbled'> }) {
  const holes = [part.r, part.common, part.g, part.b].map(holeXZ);
  const x = holes.reduce((s, h) => s + h[0], 0) / 4;
  const z = holes.reduce((s, h) => s + h[1], 0) / 4;
  const y0 = TOP + 2.0;
  const mat = useRef<THREE.MeshStandardMaterial>(null);
  const dome = useRef<THREE.MeshStandardMaterial>(null);
  const glow = useRef<THREE.Sprite>(null);
  const glowTex = useGlow();
  const col = useMemo(() => new THREE.Color(), []);
  useFrame(() => {
    const led = sim.runner.circuit.result().led;
    const r = led.get(`${part.id}:r`) ?? 0;
    const g = led.get(`${part.id}:g`) ?? 0;
    const b = led.get(`${part.id}:b`) ?? 0;
    const m = Math.max(r, g, b);
    col.setRGB(r, g * 0.9, b);
    const pure = m > 0 ? col.clone().multiplyScalar(1 / m) : col;
    for (const mm of [mat.current, dome.current]) {
      if (!mm) continue;
      // tint the milky lens toward the mixed color so blue reads blue, not lavender
      mm.color.copy(WHITE_LENS).lerp(pure, Math.min(0.85, m * 1.2));
      mm.emissive.copy(col);
      mm.emissiveIntensity = m > 0 ? 0.9 : 0;
    }
    if (glow.current) {
      const sm = glow.current.material as THREE.SpriteMaterial;
      sm.color.copy(col.clone().multiplyScalar(1 / Math.max(m, 0.001)));
      sm.opacity = Math.min(1, m * 1.1);
      const s = 3.2 + m * 5;
      glow.current.scale.set(s, s, 1);
      glow.current.visible = m > 0.01;
    }
  });
  return (
    <group>
      {holes.map(([hx, hz], i) => (
        <Leg key={i} from={[hx, TOP, hz]} to={[x + (hx - x) * 0.35, y0, z]} />
      ))}
      <group position={[x, y0, z]}>
        <mesh position={[0, 0.15, 0]} castShadow>
          <cylinderGeometry args={[1.12, 1.12, 0.3, 28]} />
          <meshStandardMaterial color="#eef0f2" roughness={0.5} transparent opacity={0.95} />
        </mesh>
        <mesh position={[0, 1.15, 0]} castShadow>
          <cylinderGeometry args={[0.98, 0.98, 1.7, 28]} />
          <meshStandardMaterial ref={mat} color="#f4f5f6" roughness={0.6} emissive="#000" />
        </mesh>
        <mesh position={[0, 2.0, 0]} castShadow>
          <sphereGeometry args={[0.98, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2]} />
          <meshStandardMaterial ref={dome} color="#f4f5f6" roughness={0.6} emissive="#000" />
        </mesh>
        <sprite ref={glow} position={[0, 1.6, 0]} visible={false}>
          <spriteMaterial map={glowTex} transparent depthWrite={false} blending={THREE.AdditiveBlending} opacity={0} />
        </sprite>
      </group>
    </group>
  );
}

// ---------------- Photoresistor ----------------

export function Photoresistor({ part }: { part: P<'photoresistor'> }) {
  const [ax, az] = holeXZ(part.a);
  const [bx, bz] = holeXZ(part.b);
  const x = (ax + bx) / 2;
  const z = (az + bz) / 2 - 0.9;
  const y = TOP + 1.3;
  const tex = useMemo(() => photocellTexture(), []);
  return (
    <group>
      <Leg from={[ax, TOP, az]} to={[x - 0.45, y - 0.2, z]} />
      <Leg from={[bx, TOP, bz]} to={[x + 0.45, y - 0.2, z]} />
      <mesh position={[x, y, z]} castShadow>
        <cylinderGeometry args={[0.98, 0.98, 0.45, 28]} />
        <meshStandardMaterial color="#e9dcc2" roughness={0.4} />
      </mesh>
      <mesh position={[x, y + 0.235, z]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.92, 28]} />
        <meshStandardMaterial map={tex} roughness={0.3} />
      </mesh>
    </group>
  );
}

export function PartView({ part }: { part: Part }) {
  switch (part.type) {
    case 'led': return <Led part={part} />;
    case 'resistor': return <Resistor part={part} />;
    case 'button': return <PushButton part={part} />;
    case 'pot': return <Potentiometer part={part} />;
    case 'rgbled': return <RgbLed part={part} />;
    case 'photoresistor': return <Photoresistor part={part} />;
    default: return null;
  }
}

export { EDGE };
