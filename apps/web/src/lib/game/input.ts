import { clampMagnitude } from '@overload/shared';
import type { Ability, Vec2 } from '@overload/shared';

const abilities: Record<string, Ability> = { Space: 'dash', KeyQ: 'shield', KeyE: 'pulse' };
const radius = 46;
export function cameraMove(x: number, y: number, yaw: number): Vec2 {
  const v = clampMagnitude(x, y);
  return {
    x: v.x * Math.cos(yaw) + v.y * Math.sin(yaw),
    y: -v.x * Math.sin(yaw) + v.y * Math.cos(yaw),
  };
}

/** One controller per mounted surface. Pointer capture keeps the stick independent
 * of the second or third finger on an ability button. */
export class Controls {
  private readonly keys = new Set<string>();
  private pointer: number | null = null;
  private x = 0;
  private y = 0;
  private dx = 0;
  private dy = 0;
  enabled = false;
  constructor(
    private readonly stick: HTMLElement,
    signal: AbortSignal,
    action: (kind: Ability) => void,
  ) {
    const options = { signal };
    // Pointer clicks must not turn the next Space dash into a second toolbar click.
    window.addEventListener(
      'click',
      (e) => {
        if (e.detail && e.target instanceof Element) e.target.closest('button')?.blur();
      },
      options,
    );
    window.addEventListener(
      'keydown',
      (e) => {
        if (
          !this.enabled ||
          e.altKey ||
          e.ctrlKey ||
          e.metaKey ||
          e.target instanceof HTMLInputElement
        )
          return;
        if (
          e.code === 'Space' &&
          e.target instanceof HTMLButtonElement &&
          e.target.matches(':focus-visible')
        )
          return;
        if (abilities[e.code] || e.code.startsWith('Arrow')) e.preventDefault();
        if (e.repeat || this.keys.has(e.code)) return;
        this.keys.add(e.code);
        const kind = abilities[e.code];
        if (kind) action(kind);
      },
      options,
    );
    window.addEventListener('keyup', (e) => this.keys.delete(e.code), options);
    window.addEventListener('blur', () => this.reset(), options);
    window.addEventListener('resize', () => this.reset(), options);
    window.addEventListener(
      'pointerdown',
      (e) => {
        if (
          !this.enabled ||
          this.pointer !== null ||
          e.clientX > innerWidth * 0.57 ||
          !(e.target instanceof HTMLElement) ||
          !e.target.closest('.arena') ||
          e.target.closest('button,input,aside,dialog')
        )
          return;
        this.pointer = e.pointerId;
        e.target.setPointerCapture(e.pointerId);
        this.x = e.clientX;
        this.y = e.clientY;
        this.stick.style.transform = 'translate(' + this.x + 'px,' + this.y + 'px)';
        this.stick.hidden = false;
      },
      options,
    );
    window.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerId !== this.pointer) return;
        const v = clampMagnitude((e.clientX - this.x) / radius, (e.clientY - this.y) / radius);
        this.dx = v.x;
        this.dy = v.y;
        this.stick.style.setProperty('--x', String(v.x * radius) + 'px');
        this.stick.style.setProperty('--y', String(v.y * radius) + 'px');
      },
      options,
    );
    for (const name of ['pointercancel', 'pointerup', 'lostpointercapture'] as const) {
      window.addEventListener(
        name,
        (e) => {
          if (e.pointerId === this.pointer) this.resetStick();
        },
        options,
      );
    }
  }
  private resetStick() {
    this.pointer = null;
    this.dx = this.dy = 0;
    this.stick.hidden = true;
    this.stick.removeAttribute('style');
  }
  reset() {
    this.resetStick();
    this.keys.clear();
  }
  read(yaw: number) {
    if (!this.enabled) return { x: 0, y: 0 };
    if (this.pointer !== null) return cameraMove(this.dx, this.dy, yaw);
    const pressed = (a: string, b: string) => Number(this.keys.has(a) || this.keys.has(b));
    return cameraMove(
      pressed('KeyD', 'ArrowRight') - pressed('KeyA', 'ArrowLeft'),
      pressed('KeyS', 'ArrowDown') - pressed('KeyW', 'ArrowUp'),
      yaw,
    );
  }
}
