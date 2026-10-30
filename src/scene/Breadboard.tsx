import { useMemo } from 'react';
import { Edges } from '@react-three/drei';
import { BB } from './layout';
import { M, EDGE } from './materials';
import { breadboardTexture } from './textures';

export function Breadboard() {
  const tex = useMemo(() => breadboardTexture(), []);
  const w = BB.x1 - BB.x0;
  const d = BB.z1 - BB.z0;
  const cx = (BB.x0 + BB.x1) / 2;
  const cz = (BB.z0 + BB.z1) / 2;
  return (
    <group>
      <mesh position={[cx, BB.h / 2 - 0.02, cz]} castShadow receiveShadow material={M.plasticSide}>
        <boxGeometry args={[w, BB.h - 0.04, d]} />
        <Edges threshold={20} color={EDGE} transparent opacity={0.35} />
      </mesh>
      <mesh position={[cx, BB.h - 0.005, cz]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[w, d]} />
        <meshStandardMaterial map={tex} roughness={0.85} />
      </mesh>
      {/* adhesive backing */}
      <mesh position={[cx, 0.05, cz]}>
        <boxGeometry args={[w - 0.4, 0.1, d - 0.4]} />
        <meshStandardMaterial color="#d8d6cf" roughness={0.9} />
      </mesh>
    </group>
  );
}
