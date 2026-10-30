import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, ThreeEvent } from '@react-three/fiber';
import { Edges, useCursor } from '@react-three/drei';
import { BOARD } from './layout';
import { M, EDGE } from './materials';
import { glowTexture, photonTexture, stickerTexture } from './textures';
import { sim } from '../state/store';
import type { StatusLed } from '../sim/runner';
import { useState } from 'react';

function roundedRect(w: number, h: number, r: number) {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

const STATUS_COLOR: Record<StatusLed, THREE.Color> = {
  off: new THREE.Color('#000000'),
  'breathing-cyan': new THREE.Color('#00d4ff'),
  'blink-magenta': new THREE.Color('#ff2bd6'),
  'blink-green': new THREE.Color('#2bff59'),
  'fast-cyan': new THREE.Color('#00d4ff'),
  'breathing-white': new THREE.Color('#ffffff'),
  'sos-red': new THREE.Color('#ff1f1f'),
};

/** 0..1 brightness of the status LED for a pattern at time t (s). */
export function statusLevel(s: StatusLed, t: number): number {
  switch (s) {
    case 'breathing-cyan':
    case 'breathing-white':
      return 0.12 + 0.88 * (0.5 - 0.5 * Math.cos((t * 2 * Math.PI) / 3.2)) ** 1.6;
    case 'blink-magenta':
    case 'blink-green':
      return (t * 3.2) % 1 < 0.5 ? 1 : 0.04;
    case 'fast-cyan':
      return (t * 9) % 1 < 0.5 ? 1 : 0.04;
    case 'sos-red': {
      // ... --- ... then a pause, about 3.6 s per cycle
      const seq = [1, 0, 1, 0, 1, 0, 0, 2, 0, 2, 0, 2, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0, 0, 0];
      const unit = 0.15;
      let acc = 0;
      const total = seq.reduce((a, v) => a + (v === 2 ? 3 : 1) * unit, 0);
      let tt = t % total;
      for (const v of seq) {
        const len = (v === 2 ? 3 : 1) * unit;
        if (tt < acc + len) return v ? 1 : 0.03;
        acc += len;
      }
      tt = 0;
      return 0.03;
    }
    default:
      return 0;
  }
}

export function Photon2({ onReset, onMode }: { onReset?: () => void; onMode?: () => void }) {
  const tex = useMemo(() => photonTexture(), []);
  const sticker = useMemo(() => stickerTexture(), []);
  const glow = useMemo(() => glowTexture(), []);
  const { body, top } = useMemo(() => {
    const shape = roundedRect(BOARD.len, BOARD.wid, 1.05);
    const body = new THREE.ExtrudeGeometry(shape, { depth: BOARD.thick - 0.02, bevelEnabled: false, curveSegments: 10 });
    const top = new THREE.ShapeGeometry(shape, 10);
    const uv = top.attributes.uv as THREE.BufferAttribute;
    const pos = top.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (pos.getX(i) + BOARD.len / 2) / BOARD.len, (pos.getY(i) + BOARD.wid / 2) / BOARD.wid);
    }
    return { body, top };
  }, []);

  const statusMat = useRef<THREE.MeshStandardMaterial>(null);
  const statusGlow = useRef<THREE.Sprite>(null);
  const d7Mat = useRef<THREE.MeshStandardMaterial>(null);
  const d7Glow = useRef<THREE.Sprite>(null);
  const resetCap = useRef<THREE.Mesh>(null);
  const [hoverReset, setHoverReset] = useState(false);
  const [hoverMode, setHoverMode] = useState(false);
  useCursor(hoverReset || hoverMode);

  useFrame(({ clock }) => {
    const r = sim.runner;
    const level = statusLevel(r.status, clock.elapsedTime);
    const col = STATUS_COLOR[r.status];
    if (statusMat.current) {
      statusMat.current.emissive.copy(col);
      statusMat.current.emissiveIntensity = level * 2.2;
    }
    if (statusGlow.current) {
      (statusGlow.current.material as THREE.SpriteMaterial).color.copy(col);
      (statusGlow.current.material as THREE.SpriteMaterial).opacity = level * 0.95;
      const s = 1.6 + level * 1.4;
      statusGlow.current.scale.set(s, s, 1);
    }
    const p7 = r.device.pins.get(7);
    const on = p7 ? (p7.pwm !== null ? p7.pwm / 255 : p7.mode === 1 ? p7.out : 0) : 0;
    if (d7Mat.current) d7Mat.current.emissiveIntensity = on * 3;
    if (d7Glow.current) {
      (d7Glow.current.material as THREE.SpriteMaterial).opacity = on * 0.95;
      d7Glow.current.visible = on > 0.01;
    }
  });

  const pressReset = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (resetCap.current) resetCap.current.position.y = BOARD.thick + 0.42;
    onReset?.();
  };
  const releaseReset = () => {
    if (resetCap.current) resetCap.current.position.y = BOARD.thick + 0.55;
  };

  const longPins = Array.from({ length: 16 }, (_, i) => -7.5 + i);
  const shortPins = Array.from({ length: 12 }, (_, i) => -3.5 + i);
  const T = BOARD.thick;

  return (
    <group position={[BOARD.cx, BOARD.bottom, BOARD.cz]}>
      {/* PCB */}
      <mesh geometry={body} rotation={[-Math.PI / 2, 0, 0]} material={M.pcbSide} castShadow receiveShadow>
        <Edges threshold={30} color="#0c0d0f" transparent opacity={0.6} />
      </mesh>
      <mesh geometry={top} rotation={[-Math.PI / 2, 0, 0]} position={[0, T - 0.01, 0]} receiveShadow>
        <meshStandardMaterial map={tex} roughness={0.55} />
      </mesh>

      {/* headers: black spacer under the board, gold pins through it */}
      {[{ xs: longPins, z: 4.0 }, { xs: shortPins, z: -4.0 }].map((h, hi) => (
        <group key={hi}>
          <mesh position={[(h.xs[0] + h.xs[h.xs.length - 1]) / 2, -0.5, h.z]} material={M.header} castShadow>
            <boxGeometry args={[h.xs.length, 1.0, 1.0]} />
            <Edges threshold={20} color={EDGE} transparent opacity={0.4} />
          </mesh>
          {h.xs.map((x) => (
            <mesh key={x} position={[x, T + 0.05, h.z]} material={M.gold}>
              <boxGeometry args={[0.26, 0.5, 0.26]} />
            </mesh>
          ))}
        </group>
      ))}

      {/* micro USB */}
      <mesh position={[-9.15, T + 0.5, 0]} material={M.metal} castShadow>
        <boxGeometry args={[2.4, 1.0, 2.9]} />
        <Edges threshold={20} color="#59616a" transparent opacity={0.6} />
      </mesh>
      <mesh position={[-10.36, T + 0.5, 0]} material={M.black}>
        <boxGeometry args={[0.04, 0.55, 2.3]} />
      </mesh>

      {/* LiPo JST-PH connector */}
      <mesh position={[-5.35, T + 0.85, -3.25]} material={M.black} castShadow>
        <boxGeometry args={[3.1, 1.7, 2.4]} />
        <Edges threshold={20} color="#000" transparent opacity={0.5} />
      </mesh>
      {[-6.1, -4.6].map((x) => (
        <mesh key={x} position={[x, T + 1.15, -4.46]} material={M.darkMetal}>
          <boxGeometry args={[0.45, 0.45, 0.06]} />
        </mesh>
      ))}

      {/* SWD debug header 2x5 */}
      <mesh position={[-5.7, T + 0.3, 1.68]} material={M.black}>
        <boxGeometry args={[2.6, 0.6, 1.1]} />
      </mesh>
      {Array.from({ length: 10 }, (_, i) => (
        <mesh key={i} position={[-6.7 + (i % 5) * 0.5, T + 0.7, 1.43 + Math.floor(i / 5) * 0.5]} material={M.gold}>
          <boxGeometry args={[0.13, 0.5, 0.13]} />
        </mesh>
      ))}

      {/* RESET and MODE buttons */}
      {[
        { z: -2.28, cap: resetCap, hover: setHoverReset, down: pressReset, up: releaseReset },
        { z: 1.75, cap: null, hover: setHoverMode, down: (e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onMode?.(); }, up: () => {} },
      ].map((b, i) => (
        <group key={i} position={[-2.64, 0, b.z]}>
          <mesh position={[0, T + 0.22, 0]} material={M.white} castShadow>
            <boxGeometry args={[1.25, 0.44, 1.65]} />
            <Edges threshold={20} color={EDGE} transparent opacity={0.4} />
          </mesh>
          <mesh
            ref={b.cap ?? undefined}
            position={[0, T + 0.55, 0]}
            material={M.black}
            onPointerDown={b.down}
            onPointerUp={b.up}
            onPointerOut={() => { b.up(); b.hover(false); }}
            onPointerOver={(e) => { e.stopPropagation(); b.hover(true); }}
          >
            <cylinderGeometry args={[0.36, 0.36, 0.3, 20]} />
          </mesh>
        </group>
      ))}

      {/* RGB status LED */}
      <mesh position={[-2.64, T + 0.18, 0.0]} castShadow>
        <boxGeometry args={[1.1, 0.36, 1.1]} />
        <meshStandardMaterial ref={statusMat} color="#f4f4f2" roughness={0.35} emissive="#00d4ff" emissiveIntensity={0} />
      </mesh>
      <sprite ref={statusGlow} position={[-2.64, T + 0.7, 0]} scale={[2.6, 2.6, 1]}>
        <spriteMaterial map={glow} transparent depthWrite={false} blending={THREE.AdditiveBlending} opacity={0} />
      </sprite>

      {/* D7 blue LED and charge LED */}
      <mesh position={[-9.0, T + 0.12, -2.22]}>
        <boxGeometry args={[0.62, 0.24, 0.36]} />
        <meshStandardMaterial ref={d7Mat} color="#cfe0ff" roughness={0.3} emissive="#2f6bff" emissiveIntensity={0} />
      </mesh>
      <sprite ref={d7Glow} position={[-9.0, T + 0.45, -2.22]} scale={[2.4, 2.4, 1]} visible={false}>
        <spriteMaterial map={glow} color="#3a78ff" transparent depthWrite={false} blending={THREE.AdditiveBlending} opacity={0} />
      </sprite>
      <mesh position={[-8.6, T + 0.12, 2.17]}>
        <boxGeometry args={[0.62, 0.24, 0.36]} />
        <meshStandardMaterial color="#ffd7b0" roughness={0.3} />
      </mesh>

      {/* RTL8721DM module: shield can with the label on top */}
      <mesh position={[2.75, T + 0.36, -0.07]} material={M.metal} castShadow>
        <boxGeometry args={[4.9, 0.72, 5.35]} />
        <Edges threshold={20} color="#5c646d" transparent opacity={0.6} />
      </mesh>
      <mesh position={[2.71, T + 0.73, -0.02]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[4.4, 5.0]} />
        <meshStandardMaterial map={sticker} roughness={0.7} />
      </mesh>

      {/* u.FL antenna connector */}
      <mesh position={[7.75, T + 0.2, -0.25]} material={M.metal}>
        <boxGeometry args={[0.8, 0.4, 0.8]} />
      </mesh>
      <mesh position={[7.75, T + 0.42, -0.25]} material={M.gold}>
        <cylinderGeometry args={[0.24, 0.24, 0.1, 16]} />
      </mesh>
    </group>
  );
}
