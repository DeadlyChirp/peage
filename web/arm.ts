/**
 * The barrier arm: a long light tube on a motor, so it starts slowly, bends behind its own movement,
 * and falls back with a bounce. Angles in radians, 0 is down.
 */
export interface Arm { angle: number; speed: number; bend: number; bendSpeed: number }
export type Drive = 'lift' | 'drop' | { held: number };

export const UP = 1.5;
export const rest = (angle = 0): Arm => ({ angle, speed: 0, bend: 0, bendSpeed: 0 });

const STEP = 1 / 240;

export function advance(arm: Arm, drive: Drive, seconds: number): Arm {
  let { angle, speed, bend, bendSpeed } = arm;
  for (let t = 0; t < seconds; t += STEP) {
    const before = speed;
    if (typeof drive === 'object') {
      speed = (drive.held - angle) * 14;
    } else if (drive === 'lift') {
      speed += ((UP - angle) * 11 - speed * 4.6) * STEP;
    } else {
      speed -= (5.2 * Math.cos(angle) + speed * 0.35) * STEP;
    }
    angle += speed * STEP;
    if (angle < 0) {
      angle = 0;
      speed = drive === 'drop' && speed < -0.12 ? -speed * 0.3 : 0;
    }
    // The tip lags behind the pivot, then swings: a damped spring pushed by the acceleration.
    const push = (speed - before) / STEP;
    bendSpeed += (-bend * 420 - bendSpeed * 7 - push * 2.6) * STEP;
    bend += bendSpeed * STEP;
  }
  return { angle, speed, bend, bendSpeed };
}

export const settled = (arm: Arm, drive: Drive): boolean =>
  typeof drive === 'string' && Math.abs(arm.speed) < 0.004 && Math.abs(arm.bendSpeed) < 0.02 && Math.abs(arm.bend) < 0.002 &&
  Math.abs(arm.angle - (drive === 'lift' ? UP : 0)) < 0.01;

export interface Point { x: number; y: number }

/** Outline of one painted band, from `from` to `to` along the arm (0 at the pivot, 1 at the tip). */
export function band(arm: Arm, pivot: Point, length: number, from: number, to: number, slant: number): Point[] {
  const at = (s: number, side: number): Point => {
    const half = (17 - 8 * s) * (length / 1000 + 0.32) * side;
    const flex = arm.bend * s * s;
    const a = arm.angle + flex;
    return { x: pivot.x - Math.cos(a) * s * length - Math.sin(a) * half, y: pivot.y - Math.sin(a) * s * length + Math.cos(a) * half };
  };
  const lean = (s: number) => (s === 0 || s === 1 ? s : Math.min(1, s + slant));
  return [at(from, 1), at(to, 1), at(lean(to), -1), at(lean(from), -1)];
}
