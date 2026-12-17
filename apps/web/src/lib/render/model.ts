import type { Snapshot, Vec2 } from '@overload/shared';

export const CAMERA_YAW = 0.132;

export interface RenderView {
  now: number;
  mode: 'menu' | 'lobby' | 'game' | 'podium';
  skin: number;
  snapshot: Snapshot | null;
  selfId: string;
  focusId: string;
  positions: Map<string, Vec2>;
  reducedMotion: boolean;
  debug: { colliders: boolean; authority: boolean; prediction: boolean; trail: boolean };
  predicted: Vec2 | null;
  corrections: Vec2[];
}

export interface RenderStats {
  calls: number;
  triangles: number;
  dpr: number;
  width: number;
  height: number;
  labels: { id: string; x: number; y: number }[];
  objects: number;
  geometries: number;
  textures: number;
}
