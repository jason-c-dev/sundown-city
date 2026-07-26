/**
 * Mission DSL (specs/06). Missions are pure data in content/missions/*.json;
 * adding one must never require touching src/. Validation errors name the
 * file and field (specs/01 error policy).
 */
export interface TargetRef {
  /** A landmark kind ("garage", "impound") or explicit coordinates. */
  landmark?: string;
  x?: number;
  z?: number;
  /** Trigger radius (m); defaults per step type. */
  radius?: number;
}

export interface DialogLine {
  speaker: string;
  line: string;
}

export type StepDoc =
  | { type: 'goto'; target: TargetRef; objective: string }
  | { type: 'drive_to'; target: TargetRef; objective: string; vehicleRequired?: string }
  | { type: 'pickup_vehicle'; vehicle: string; target: TargetRef; objective: string; archetype?: string }
  | { type: 'pickup_item'; target: TargetRef; objective: string; item?: string }
  | { type: 'deliver'; target: TargetRef; objective: string; timerSeconds?: number }
  | { type: 'tail'; routeCar: string; objective: string }
  | { type: 'chase_destroy'; routeCar: string; objective: string }
  | { type: 'escape_heat'; maxStars: number; objective: string; grantStars?: number }
  | { type: 'timer_race'; checkpoints: TargetRef[]; seconds: number; objective: string }
  | { type: 'dialog'; lines: DialogLine[] }
  | { type: 'wait'; seconds: number; objective?: string };

export interface RouteCarDoc {
  id: string;
  archetype: string;
  /** Route start landmark and drive length (m); speed multiplier vs limits. */
  start: TargetRef;
  routeLength: number;
  speedMul: number;
  color?: string;
  /** chase_destroy targets take this many player rams. */
  hp?: number;
}

export interface FailConditionDoc {
  type: 'carDestroyed';
  vehicle: string;
}

export interface MissionDoc {
  id: string;
  title: string;
  giver: { landmark: string };
  prereq: string[];
  rewardCash: number;
  unlock?: 'bridge_norte' | 'bridge_puerto';
  intro: DialogLine[];
  steps: StepDoc[];
  routeCars?: RouteCarDoc[];
  failConditions?: FailConditionDoc[];
}

class ContentError extends Error {}

const STEP_TYPES = new Set([
  'goto',
  'drive_to',
  'pickup_vehicle',
  'pickup_item',
  'deliver',
  'tail',
  'chase_destroy',
  'escape_heat',
  'timer_race',
  'dialog',
  'wait',
]);

function fail(file: string, msg: string): never {
  throw new ContentError(`content/missions/${file}: ${msg}`);
}

function validTarget(t: unknown, file: string, ctx: string): TargetRef {
  if (typeof t !== 'object' || t === null) fail(file, `${ctx} must be an object`);
  const o = t as TargetRef;
  const hasLandmark = typeof o.landmark === 'string';
  const hasXZ = typeof o.x === 'number' && typeof o.z === 'number';
  if (!hasLandmark && !hasXZ) fail(file, `${ctx} needs landmark or x/z`);
  return o;
}

function validDialog(lines: unknown, file: string, ctx: string): DialogLine[] {
  if (!Array.isArray(lines) || lines.length === 0) fail(file, `${ctx} must be a non-empty array`);
  for (const l of lines) {
    const line = l as DialogLine;
    if (typeof line.speaker !== 'string' || typeof line.line !== 'string') {
      fail(file, `${ctx} entries need speaker and line strings`);
    }
  }
  return lines as DialogLine[];
}

export function validateMission(raw: unknown, file: string): MissionDoc {
  if (typeof raw !== 'object' || raw === null) fail(file, 'root must be an object');
  const m = raw as MissionDoc;
  if (typeof m.id !== 'string' || !/^m\d\d$/.test(m.id)) fail(file, 'id must look like "m01"');
  if (typeof m.title !== 'string' || m.title.length === 0) fail(file, 'title required');
  if (typeof m.giver !== 'object' || typeof m.giver?.landmark !== 'string') {
    fail(file, 'giver.landmark required');
  }
  if (!Array.isArray(m.prereq) || !m.prereq.every((p) => typeof p === 'string')) {
    fail(file, 'prereq must be a string array');
  }
  if (typeof m.rewardCash !== 'number' || m.rewardCash < 0) fail(file, 'rewardCash must be >= 0');
  if (m.unlock !== undefined && m.unlock !== 'bridge_norte' && m.unlock !== 'bridge_puerto') {
    fail(file, 'unlock must be bridge_norte or bridge_puerto');
  }
  validDialog(m.intro, file, 'intro');
  if (!Array.isArray(m.steps) || m.steps.length === 0) fail(file, 'steps must be non-empty');

  const routeCarIds = new Set((m.routeCars ?? []).map((r) => r.id));
  m.steps.forEach((step, i) => {
    const ctx = `steps[${i}]`;
    if (!STEP_TYPES.has(step.type)) fail(file, `${ctx}.type "${(step as { type: string }).type}" unknown`);
    switch (step.type) {
      case 'goto':
      case 'drive_to':
      case 'pickup_item':
      case 'deliver':
        validTarget(step.target, file, `${ctx}.target`);
        break;
      case 'pickup_vehicle':
        validTarget(step.target, file, `${ctx}.target`);
        if (typeof step.vehicle !== 'string') fail(file, `${ctx}.vehicle required`);
        break;
      case 'tail':
      case 'chase_destroy':
        if (!routeCarIds.has(step.routeCar)) {
          fail(file, `${ctx}.routeCar "${step.routeCar}" not defined in routeCars`);
        }
        break;
      case 'escape_heat':
        if (typeof step.maxStars !== 'number') fail(file, `${ctx}.maxStars required`);
        break;
      case 'timer_race':
        if (!Array.isArray(step.checkpoints) || step.checkpoints.length < 2) {
          fail(file, `${ctx}.checkpoints needs >= 2 entries`);
        }
        step.checkpoints.forEach((c, j) => validTarget(c, file, `${ctx}.checkpoints[${j}]`));
        if (typeof step.seconds !== 'number' || step.seconds <= 0) fail(file, `${ctx}.seconds > 0 required`);
        break;
      case 'dialog':
        validDialog(step.lines, file, `${ctx}.lines`);
        break;
      case 'wait':
        if (typeof step.seconds !== 'number' || step.seconds <= 0) fail(file, `${ctx}.seconds > 0 required`);
        break;
    }
    const withObjective = step as { objective?: unknown };
    if (step.type !== 'dialog' && step.type !== 'wait' && typeof withObjective.objective !== 'string') {
      fail(file, `${ctx}.objective required`);
    }
  });

  for (const rc of m.routeCars ?? []) {
    if (typeof rc.id !== 'string' || typeof rc.archetype !== 'string') {
      fail(file, 'routeCars entries need id and archetype');
    }
    validTarget(rc.start, file, `routeCars[${rc.id}].start`);
    if (typeof rc.routeLength !== 'number' || typeof rc.speedMul !== 'number') {
      fail(file, `routeCars[${rc.id}] needs routeLength and speedMul`);
    }
  }
  for (const fc of m.failConditions ?? []) {
    if (fc.type !== 'carDestroyed' || typeof fc.vehicle !== 'string') {
      fail(file, 'failConditions entries must be {type:"carDestroyed", vehicle}');
    }
  }
  return m;
}
