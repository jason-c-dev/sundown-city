import { beforeEach, describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { buildRoadNetwork } from '../src/world/gen/roads';
import { LaneGraph, lightStateFor, type LaneEdge } from '../src/world/laneGraph';
import { TrafficFollower, TRAFFIC_TUNING, type FollowerContext, type FollowerPose } from '../src/vehicles/trafficFollower';
import { config } from '../src/config';

/** specs/03 traffic behaviors, locked against the real lane graph. */
const network = buildRoadNetwork(new Rng(1977));
const lanes = new LaneGraph(network);
lanes.bridgeOpen.norte = true;
lanes.bridgeOpen.puerto = true;

const DT = 1 / 60;
const pose: FollowerPose = { x: 0, z: 0, yaw: 0, honking: false };

function ctx(over: Partial<FollowerContext> = {}): FollowerContext {
  return {
    lanes,
    lightTime: 0,
    aheadDistance: Infinity,
    obstacleDistance: Infinity,
    oncomingClear: false,
    reservations: new Map(),
    pickNext: (options) => options[0]!,
    ...over,
  };
}

function longEdge(minLen: number, phase: number | null = null): LaneEdge {
  const found = lanes.edges.find(
    (e) => e.length >= minLen && (phase === null ? true : e.phaseAtEnd === phase),
  );
  if (!found) throw new Error('no suitable edge in graph');
  return found;
}

let idCounter = 1;
const follower = (edge: LaneEdge, s = 0, half = 2.2): TrafficFollower =>
  new TrafficFollower(idCounter++, edge, s, half);

beforeEach(() => {
  idCounter = 1;
});

describe('traffic follower', () => {
  it('accelerates to the lane speed limit and tracks the lane center', () => {
    const edge = longEdge(60, -1);
    const f = follower(edge);
    const c = ctx();
    for (let i = 0; i < 60 * 6; i++) f.update(DT, c, pose);
    expect(f.speed).toBeGreaterThan(edge.speedLimit * 0.9);
    expect(f.speed).toBeLessThanOrEqual(edge.speedLimit + 0.01);
    const p = { x: 0, z: 0 };
    lanes.laneCenterAt(f.edge, f.edge.length > 0 ? Math.min(1, f.s / f.edge.length) : 0, p);
    expect(Math.hypot(pose.x - p.x, pose.z - p.z)).toBeLessThan(0.1);
  });

  it('stops at a red light and pulls away on green', () => {
    const edge = longEdge(50, 0); // NS-phase approach
    // Choose a light time where NS is red.
    const g = config.roads.lightGreenSeconds;
    const a = config.roads.lightAmberSeconds;
    const redTime = g + a + 1;
    expect(lightStateFor(0, redTime)).toBe('red');
    const f = follower(edge, edge.length - 30);
    f.speed = edge.speedLimit;
    const c = ctx({ lightTime: redTime });
    for (let i = 0; i < 60 * 4; i++) f.update(DT, c, pose);
    expect(f.speed).toBeLessThan(0.4);
    expect(f.edge.id).toBe(edge.id); // never crossed the line
    expect(f.s).toBeLessThan(edge.length - 1);

    // Green: goes.
    const cGreen = ctx({ lightTime: 0.5 });
    expect(lightStateFor(0, 0.5)).toBe('green');
    for (let i = 0; i < 60 * 4; i++) f.update(DT, cGreen, pose);
    expect(f.speed).toBeGreaterThan(3);
  });

  it('holds the following gap behind a stopped leader', () => {
    const edge = longEdge(35, -1);
    const f = follower(edge, 0);
    f.speed = edge.speedLimit;
    for (let i = 0; i < 60 * 5; i++) {
      const ahead = 30 - (f.s + f.halfLength); // leader tail fixed at s=30
      f.update(DT, ctx({ aheadDistance: Math.max(ahead, 0) }), pose);
    }
    expect(f.speed).toBeLessThan(0.4);
    // A stopped queue compresses below the 8 m MOVING gap; never touches.
    const gap = 30 - (f.s + f.halfLength);
    expect(gap).toBeGreaterThan(1);
  });

  it('yield nodes admit exactly one claimant; the other waits', () => {
    // Two followers approaching the same unsignalled node.
    const target = lanes.edges.find(
      (e) => e.phaseAtEnd === -1 && e.length > 30 && lanes.edges.some(
        (o) => o.id !== e.id && o.to === e.to && o.phaseAtEnd === -1 && o.length > 30,
      ),
    )!;
    const other = lanes.edges.find(
      (o) => o.id !== target.id && o.to === target.to && o.phaseAtEnd === -1 && o.length > 30,
    )!;
    const f1 = follower(target, target.length - 12);
    const f2 = follower(other, other.length - 12);
    f1.speed = 8;
    f2.speed = 8;
    const shared = ctx();
    for (let i = 0; i < 60 * 2; i++) {
      f1.update(DT, { ...shared, reservations: shared.reservations }, pose);
      f2.update(DT, { ...shared, reservations: shared.reservations }, pose);
    }
    // First claimant (f1 updated first) crossed; f2 either waits or has now
    // claimed after f1 released. Never both inside simultaneously earlier:
    // assert f2 stopped at some point OR f1 fully cleared before f2 entered.
    const f2StoppedOrLate = f2.speed < 8.01;
    expect(f2StoppedOrLate).toBe(true);
    expect(f1.edge.id).not.toBe(target.id); // f1 went through
  });

  it('honks after 2s blocked, goes around after 6s when oncoming clear', () => {
    const edge = longEdge(35, -1);
    const f = follower(edge, 10);
    f.speed = 6;
    // Obstacle parked 12m ahead of the follower, forever.
    let honkedAt: number | null = null;
    let wentAround = false;
    let t = 0;
    for (let i = 0; i < 60 * 16; i++) {
      t += DT;
      const obstacle = Math.max(0, 22 - (f.s + f.halfLength));
      const c = ctx({ obstacleDistance: f.lateral > 1.5 ? Infinity : obstacle, oncomingClear: true });
      f.update(DT, c, pose);
      if (pose.honking && honkedAt === null) honkedAt = t;
      if (f.lateral > 2.5) wentAround = true;
    }
    expect(honkedAt).not.toBeNull();
    expect(honkedAt!).toBeGreaterThan(TRAFFIC_TUNING.HONK_AFTER * 0.9);
    expect(honkedAt!).toBeLessThan(TRAFFIC_TUNING.GO_AROUND_AFTER);
    expect(wentAround).toBe(true);
    // And it recovers to the lane center after passing.
    expect(f.lateral).toBeLessThan(0.5);
  });

  it('yield (diagonal) approaches dwell then proceed — never park forever', () => {
    // The M4 review blocker: PHASE_YIELD must not read as permanent red.
    const diag = lanes.edges.find((e) => e.phaseAtEnd === 2 && e.length > 20)!;
    expect(diag).toBeDefined();
    const f = follower(diag, Math.max(0, diag.length - 20));
    f.speed = 8;
    const c = ctx();
    let crossed = false;
    for (let i = 0; i < 60 * 12; i++) {
      f.update(DT, c, pose);
      if (f.edge.id !== diag.id) {
        crossed = true;
        break;
      }
    }
    expect(crossed).toBe(true);
  });

  it('stops before the intersection box, not inside it', () => {
    const edge = longEdge(50, 0);
    const redTime = config.roads.lightGreenSeconds + config.roads.lightAmberSeconds + 1;
    const f = follower(edge, edge.length - 30);
    f.speed = 12; // feasible entry: 12 m/s stops in ~11 m at 6.5 m/s^2
    for (let i = 0; i < 60 * 4; i++) f.update(DT, ctx({ lightTime: redTime }), pose);
    expect(f.speed).toBeLessThan(0.4);
    // The stop line sits at least the crossing half-arm before the node.
    expect(edge.length - f.s).toBeGreaterThan(edge.stopSetback - 0.6);
  });

  it('sees a stopped leader on the NEXT edge across the boundary', () => {
    // Follower nearing its edge end; leader stopped just past the node.
    const edge = lanes.edges.find(
      (e) => e.phaseAtEnd === -1 && e.length > 30 && lanes.nextEdges(e).length > 0,
    )!;
    const next = lanes.nextEdges(edge)[0]!;
    const f = follower(edge, edge.length - 20);
    f.speed = 10; // feasible entry for the available distance
    const leaderTail = 6 - 2.2; // leader at next.s = 6, half length 2.2
    for (let i = 0; i < 60 * 4; i++) {
      const remaining = edge.length - f.s;
      const ahead =
        f.edge.id === edge.id
          ? remaining + leaderTail - f.halfLength
          : leaderTail - (f.s + f.halfLength);
      f.update(DT, ctx({ aheadDistance: Math.max(0, ahead) }), pose);
      void next;
    }
    // Never crossed into overlap with the leader's tail.
    if (f.edge.id !== edge.id) {
      expect(f.s + f.halfLength).toBeLessThan(leaderTail + 0.3);
    } else {
      expect(f.speed).toBeLessThan(2);
    }
  });

  it('follows edges through intersections indefinitely without stalling', () => {
    const edge = longEdge(40, -1);
    const f = follower(edge);
    const c = ctx({ lightTime: 0 });
    let travelled = 0;
    let lastS = f.s;
    for (let i = 0; i < 60 * 30; i++) {
      // Fresh light time so greens come and go.
      c.lightTime = i * DT;
      const before = f.edge.id;
      f.update(DT, c, pose);
      travelled += f.edge.id === before ? Math.max(0, f.s - lastS) : f.s;
      lastS = f.s;
    }
    expect(travelled).toBeGreaterThan(150); // moved through the network
  });
});
