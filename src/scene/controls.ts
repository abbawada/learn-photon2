// Shared handle on the camera controls so draggable parts can pause orbiting.
import type { CameraControls } from '@react-three/drei';

type Controls = CameraControls;

let controls: Controls | null = null;

export function setControls(c: Controls | null) {
  controls = c;
}

export function getControls(): Controls | null {
  return controls;
}

export function pauseControls(paused: boolean) {
  if (controls) controls.enabled = !paused;
}
