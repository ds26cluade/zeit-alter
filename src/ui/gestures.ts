import type { Camera } from './camera';

const TAP_SLOP = 9;

/** Ein Finger schiebt (mit Nachlauf), zwei Finger zoomen, kurzes Antippen wählt. `stop` beendet den Nachlauf. */
export function attachGestures(
  el: HTMLElement,
  camera: Camera,
  on: { change: () => void; tap: (x: number, y: number) => void; grab: () => void },
): { stop: () => void } {
  const pointers = new Map<number, { x: number; y: number }>();
  let start = { x: 0, y: 0 };
  let dragging = false;
  let velocity = { x: 0, y: 0 };
  let lastMove = 0;
  let inertia = 0;

  const local = (e: PointerEvent) => {
    const r = el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const spread = () => {
    const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
  };

  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || pointers.size >= 2) return;
    cancelAnimationFrame(inertia);
    on.grab();
    el.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, local(e));
    if (pointers.size === 1) {
      start = local(e);
      dragging = false;
    } else {
      dragging = true;
    }
    velocity = { x: 0, y: 0 };
  });

  el.addEventListener('pointermove', (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const now = local(e);
    if (pointers.size === 2) {
      const before = spread();
      pointers.set(e.pointerId, now);
      const after = spread();
      camera.pan(after.x - before.x, after.y - before.y);
      if (before.d > 0) camera.zoomAt(after.x, after.y, (camera.zoom * after.d) / before.d);
      on.change();
      return;
    }
    if (!dragging && Math.hypot(now.x - start.x, now.y - start.y) < TAP_SLOP) return;
    const dx = now.x - prev.x;
    const dy = now.y - prev.y;
    pointers.set(e.pointerId, now);
    if (!dragging) {
      dragging = true;
      lastMove = e.timeStamp;
      on.change();
      return;
    }
    const dt = Math.max(1, e.timeStamp - lastMove);
    lastMove = e.timeStamp;
    velocity = { x: 0.7 * (dx / dt) + 0.3 * velocity.x, y: 0.7 * (dy / dt) + 0.3 * velocity.y };
    camera.pan(dx, dy);
    on.change();
  });

  const release = (e: PointerEvent) => {
    if (!pointers.delete(e.pointerId) || pointers.size > 0) return;
    if (e.type === 'pointercancel') return;
    if (!dragging) {
      on.tap(start.x, start.y);
      return;
    }
    if (e.timeStamp - lastMove > 60 || Math.hypot(velocity.x, velocity.y) < 0.15) return;
    let last = performance.now();
    const glide = (t: number) => {
      const dt = Math.min(40, Math.max(0, t - last));
      last = t;
      camera.pan(velocity.x * dt, velocity.y * dt);
      const f = Math.exp(-dt / 260);
      velocity = { x: velocity.x * f, y: velocity.y * f };
      on.change();
      if (Math.hypot(velocity.x, velocity.y) > 0.02) inertia = requestAnimationFrame(glide);
    };
    inertia = requestAnimationFrame(glide);
  };
  el.addEventListener('pointerup', release);
  // Öffnet ein Tipp ein Fenster, träfe der nachfolgende Klick desselben Fingers sonst gleich einen Eintrag darin.
  el.addEventListener('touchend', (e) => e.cancelable && e.preventDefault(), { passive: false });
  el.addEventListener('pointercancel', release);

  el.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      cancelAnimationFrame(inertia);
      on.grab();
      const r = el.getBoundingClientRect();
      camera.zoomAt(e.clientX - r.left, e.clientY - r.top, camera.zoom * Math.exp(-e.deltaY * 0.0015));
      on.change();
    },
    { passive: false },
  );
  // Safari würde sonst zusätzlich die ganze Seite vergrößern.
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  return { stop: () => cancelAnimationFrame(inertia) };
}
