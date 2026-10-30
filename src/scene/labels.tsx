// Screen-space labels for 3D points: one DOM layer over the canvas, positioned every frame.
// (Replaces drei <Html>, which mounts a separate React root per label.)
import { useEffect, useRef, type ReactNode } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';

interface Entry {
  pos: THREE.Vector3;
  el: HTMLElement | null;
}

const registry = new Map<string, Entry>();
let layerSize = { w: 0, h: 0 };

export function setLabelPos(id: string, x: number, y: number, z: number) {
  const e = registry.get(id);
  if (e) e.pos.set(x, y, z);
}

/** Inside the Canvas: projects every registered label each frame. */
export function LabelTracker() {
  const { camera, size } = useThree();
  const v = useRef(new THREE.Vector3());
  useFrame(() => {
    layerSize = { w: size.width, h: size.height };
    for (const e of registry.values()) {
      if (!e.el) continue;
      v.current.copy(e.pos).project(camera);
      const x = ((v.current.x + 1) / 2) * size.width;
      const y = ((1 - v.current.y) / 2) * size.height;
      const off = v.current.z > 1 || v.current.z < -1;
      e.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      e.el.style.visibility = off ? 'hidden' : 'visible';
    }
  });
  return null;
}

/** Outside the Canvas: a positioned anchor whose top-left follows a 3D point. */
export function Anchor({ id, at, children, z = 1 }: { id: string; at: [number, number, number]; children: ReactNode; z?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const entry: Entry = { pos: new THREE.Vector3(...at), el: ref.current };
    registry.set(id, entry);
    return () => {
      if (registry.get(id) === entry) registry.delete(id);
    };
  }, [id]);
  useEffect(() => {
    const e = registry.get(id);
    if (e) e.pos.set(...at);
  }, [id, at[0], at[1], at[2]]);
  return (
    <div ref={ref} className="anchor" style={{ zIndex: z, visibility: layerSize.w ? undefined : 'hidden' }}>
      {children}
    </div>
  );
}
