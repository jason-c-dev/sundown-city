import { config } from '../config';

/**
 * Car archetype schema + hand-rolled validation (specs/01 error policy:
 * content errors must name the file and field, and never crash the boot
 * into a blank page). Content lives in /content/cars.json — adding a car
 * must never require touching src/.
 */
export interface CarBodySpec {
  length: number;
  width: number;
  height: number;
  cabinLength: number;
  cabinHeight: number;
  groundClearance: number;
}

export interface CarSpec {
  mass: number;
  /** [speed m/s, force N] points, linearly interpolated, sorted by speed. */
  engineForceCurve: [number, number][];
  brakeForce: number;
  reverseForce: number;
  maxSteerDeg: number;
  /** Steering lock at topSpeed (speed-attenuated, lerped). */
  steerAtTopSpeedDeg: number;
  suspensionRestLength: number;
  suspensionStiffness: number;
  suspensionCompression: number;
  suspensionRelaxation: number;
  frictionSlip: number;
  handbrakeRearFrictionMul: number;
  topSpeed: number;
  body: CarBodySpec;
  wheel: { radius: number; width: number };
  doorOffsetRight: number;
  palette: string[];
  hornPitch: number;
}

export type CarCatalog = Record<string, CarSpec>;

class ContentError extends Error {}

function num(obj: Record<string, unknown>, field: string, ctx: string): number {
  const v = obj[field];
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new ContentError(`content/cars.json: ${ctx}.${field} must be a finite number`);
  }
  return v;
}

/** Values that must be strictly positive — zero here NaN-cascades physics. */
function posNum(obj: Record<string, unknown>, field: string, ctx: string): number {
  const v = num(obj, field, ctx);
  if (v <= 0) {
    throw new ContentError(`content/cars.json: ${ctx}.${field} must be > 0 (got ${v})`);
  }
  return v;
}

function validateBody(v: unknown, ctx: string): CarBodySpec {
  if (typeof v !== 'object' || v === null) {
    throw new ContentError(`content/cars.json: ${ctx}.body must be an object`);
  }
  const o = v as Record<string, unknown>;
  return {
    length: posNum(o, 'length', `${ctx}.body`),
    width: posNum(o, 'width', `${ctx}.body`),
    height: posNum(o, 'height', `${ctx}.body`),
    cabinLength: posNum(o, 'cabinLength', `${ctx}.body`),
    cabinHeight: posNum(o, 'cabinHeight', `${ctx}.body`),
    groundClearance: posNum(o, 'groundClearance', `${ctx}.body`),
  };
}

function validateCar(v: unknown, name: string): CarSpec {
  if (typeof v !== 'object' || v === null) {
    throw new ContentError(`content/cars.json: "${name}" must be an object`);
  }
  const o = v as Record<string, unknown>;

  const curve = o['engineForceCurve'];
  if (
    !Array.isArray(curve) ||
    curve.length < 2 ||
    !curve.every(
      (p) => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number'),
    )
  ) {
    throw new ContentError(
      `content/cars.json: ${name}.engineForceCurve must be >= 2 [speed, force] number pairs`,
    );
  }
  const typedCurve = (curve as [number, number][]).map((p) => [p[0], p[1]] as [number, number]);
  for (let i = 1; i < typedCurve.length; i++) {
    const prev = typedCurve[i - 1] as [number, number];
    const here = typedCurve[i] as [number, number];
    if (here[0] <= prev[0]) {
      throw new ContentError(
        `content/cars.json: ${name}.engineForceCurve speeds must strictly increase`,
      );
    }
  }

  const wheelObj = o['wheel'];
  if (typeof wheelObj !== 'object' || wheelObj === null) {
    throw new ContentError(`content/cars.json: ${name}.wheel must be an object`);
  }
  const w = wheelObj as Record<string, unknown>;

  const palette = o['palette'];
  if (!Array.isArray(palette) || palette.length === 0 || !palette.every((c) => typeof c === 'string')) {
    throw new ContentError(`content/cars.json: ${name}.palette must be a non-empty string array`);
  }

  for (const [s, f] of typedCurve) {
    if (s < 0 || f < 0) {
      throw new ContentError(
        `content/cars.json: ${name}.engineForceCurve speeds and forces must be >= 0`,
      );
    }
  }

  return {
    mass: posNum(o, 'mass', name),
    engineForceCurve: typedCurve,
    brakeForce: posNum(o, 'brakeForce', name),
    reverseForce: posNum(o, 'reverseForce', name),
    maxSteerDeg: posNum(o, 'maxSteerDeg', name),
    steerAtTopSpeedDeg: posNum(o, 'steerAtTopSpeedDeg', name),
    suspensionRestLength: posNum(o, 'suspensionRestLength', name),
    suspensionStiffness: posNum(o, 'suspensionStiffness', name),
    suspensionCompression: posNum(o, 'suspensionCompression', name),
    suspensionRelaxation: posNum(o, 'suspensionRelaxation', name),
    frictionSlip: posNum(o, 'frictionSlip', name),
    handbrakeRearFrictionMul: posNum(o, 'handbrakeRearFrictionMul', name),
    topSpeed: posNum(o, 'topSpeed', name),
    body: validateBody(o['body'], name),
    wheel: {
      radius: posNum(w, 'radius', `${name}.wheel`),
      width: posNum(w, 'width', `${name}.wheel`),
    },
    doorOffsetRight: posNum(o, 'doorOffsetRight', name),
    palette: palette as string[],
    hornPitch: posNum(o, 'hornPitch', name),
  };
}

export function validateCarCatalog(raw: unknown): CarCatalog {
  if (typeof raw !== 'object' || raw === null) {
    throw new ContentError('content/cars.json: root must be an object of archetypes');
  }
  const out: CarCatalog = {};
  for (const [name, spec] of Object.entries(raw)) {
    out[name] = validateCar(spec, name);
  }
  return out;
}

/** Wheel attachment layout shared by physics and visuals. Front axle at -Z. */
export function wheelLayout(spec: CarSpec): { wheelX: number; axleZ: number; attachY: number } {
  return {
    wheelX: spec.body.width / 2 - spec.wheel.width / 2 - config.vehicle.rimInset,
    axleZ: spec.body.length / 2 - config.vehicle.axleInset,
    attachY: -spec.body.height / 2 + config.vehicle.wheelAttachLift,
  };
}

/** Linear interpolation over the [speed, force] curve, clamped at the ends. */
export function engineForceAt(curve: [number, number][], speed: number): number {
  const first = curve[0] as [number, number];
  const last = curve[curve.length - 1] as [number, number];
  if (speed <= first[0]) return first[1];
  if (speed >= last[0]) return last[1];
  for (let i = 1; i < curve.length; i++) {
    const a = curve[i - 1] as [number, number];
    const b = curve[i] as [number, number];
    if (speed <= b[0]) {
      const t = (speed - a[0]) / (b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * t;
    }
  }
  return last[1];
}
