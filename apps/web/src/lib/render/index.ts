import { Scene, WebGLRenderer } from 'three';
import { Studio } from './paint';
import type { RenderStats, RenderView } from './model';
import { Showcase } from './showcase';
import { sky } from './sky';
import { World } from './world';
export { CAMERA_YAW } from './model';
export type { RenderStats, RenderView } from './model';

export function createRenderer(canvas: HTMLCanvasElement) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false });
  const scene = new Scene();
  const studio = new Studio();
  sky(studio, scene);
  const menu = new Showcase(studio, scene);
  const world = new World(studio, scene);
  let objects = 0;
  scene.traverse(() => objects++);
  let last = 0,
    scale = 1,
    slow = 0,
    fast = 0,
    disposed = false;
  const stats: RenderStats = {
    calls: 0,
    triangles: 0,
    dpr: 0,
    width: 0,
    height: 0,
    labels: [],
    objects,
    geometries: 0,
    textures: 0,
  };
  function draw(view: RenderView): RenderStats {
    if (disposed) return stats;
    const w = Math.max(1, canvas.clientWidth),
      h = Math.max(1, canvas.clientHeight);
    const delta = last > 0 ? view.now - last : 16.67;
    last = view.now;
    if (delta > 0 && delta < 200) {
      slow = delta > 27 ? slow + 1 : Math.max(0, slow - 1);
      fast = delta < 18 ? fast + 1 : Math.max(0, fast - 2);
      if (slow >= 30) {
        scale = Math.max(0.72, scale - 0.14);
        slow = 0;
        fast = 0;
      }
      if (fast >= 300) {
        scale = Math.min(1, scale + 0.14);
        slow = 0;
        fast = 0;
      }
    }
    const dpr =
      Math.min(
        window.devicePixelRatio,
        Math.min(w, h) < 600 ? 1.65 : 1.5,
        Math.sqrt(2500000 / (w * h)),
      ) * scale;
    if (
      canvas.width !== Math.floor(w * dpr) ||
      canvas.height !== Math.floor(h * dpr) ||
      stats.dpr !== dpr
    )
      renderer.setDrawingBufferSize(w, h, dpr);
    const dt = Math.min(0.08, Math.max(0, delta / 1000));
    const snapshot = view.mode === 'game' || view.mode === 'podium' ? view.snapshot : null;
    menu.root.visible = !snapshot;
    world.root.visible = !!snapshot;
    studio.haze.value = snapshot ? 0 : 1;
    stats.labels.length = 0;
    const camera = snapshot
      ? world.frame(view, snapshot, dt, w, h, scale < 0.9, stats.labels)
      : menu.frame(view, dt, w, h);
    renderer.render(scene, camera);
    stats.calls = renderer.info.render.calls;
    stats.triangles = renderer.info.render.triangles;
    stats.dpr = dpr;
    stats.width = canvas.width;
    stats.height = canvas.height;
    stats.geometries = renderer.info.memory.geometries;
    stats.textures = renderer.info.memory.textures;
    return stats;
  }
  return {
    draw,
    dispose() {
      if (disposed) return;
      disposed = true;
      studio.dispose();
      scene.clear();
      renderer.dispose();
    },
  };
}
