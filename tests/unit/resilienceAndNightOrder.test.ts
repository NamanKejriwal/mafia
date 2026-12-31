import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_HOST_AWAY_PAUSE_MS,
  HOST_CLAIM_UNLOCK_MS,
  NIGHT_1_START_MS,
  NIGHT_SLEEP_MS,
  NIGHT_START_MS,
  SOCKET_PING_INTERVAL_MS,
  SOCKET_PING_TIMEOUT_MS,
  type NightRolePhase,
  type RoomState,
} from '@mafia/shared';
import {
  advancePhaseOnTimeout,
  claimHost,
  doctorConfirm,
  killerSelect,
  pauseGame,
  policeConfirm,
  setNightPhaseOrderOverrideForTesting,
  setPlayerPresence,
} from '../../packages/server/src/engine/gameEngine.js';
import { projectRoomForPlayer } from '../../packages/server/src/projection/stateProjector.js';
import { DEFAULT_FIXTURE_NOW, makeNightRoom } from '../fixtures/roomFixtures.js';

function runNightWithOrder(order: ReadonlyArray<NightRolePhase>) {
  setNightPhaseOrderOverrideForTesting(order);
  const roles = ['VILLAGER', 'KILLER', 'DOCTOR', 'POLICE', 'VILLAGER', 'VILLAGER'] as const;
  const room: RoomState = makeNightRoom(roles, 'KILLER_PHASE');
  room.phase = 'NIGHT_START';
  room.night = null;

  const killerId = room.playerOrder.find((id) => room.players[id]!.role === 'KILLER')!;
  const doctorId = room.playerOrder.find((id) => room.players[id]!.role === 'DOCTOR')!;
  const policeId = room.playerOrder.find((id) => room.players[id]!.role === 'POLICE')!;
  const targetId = room.playerOrder.find((id) => room.players[id]!.role === 'VILLAGER')!;

  const visited: NightRolePhase[] = [];
  let now = room.phaseEndsAt!;

  let current: RoomState = room;
  for (let step = 0; step < 12 && current.phase !== 'DAY_ANNOUNCEMENT'; step += 1) {
    const res = advancePhaseOnTimeout(current, current.phaseVersion, now);
    expect(res.ok).toBe(true);
    if (!res.ok) break;
    current = res.room;

    if (current.phase === 'KILLER_PHASE') {
      visited.push('KILLER_PHASE');
      const k = killerSelect(current, killerId, { targetId, submit: true }, now + 1_000);
      expect(k.ok).toBe(true);
      now = current.internalPhaseEndsAt ?? current.phaseEndsAt!;
    } else if (current.phase === 'DOCTOR_PHASE') {
      visited.push('DOCTOR_PHASE');
      const d = doctorConfirm(current, doctorId, targetId, now + 1_000);
      expect(d.ok).toBe(true);
      now = current.internalPhaseEndsAt ?? current.phaseEndsAt!;
    } else if (current.phase === 'POLICE_PHASE') {
      visited.push('POLICE_PHASE');
      const p = policeConfirm(current, policeId, killerId, now + 1_000);
      expect(p.ok).toBe(true);
      now = current.internalPhaseEndsAt ?? current.phaseEndsAt!;
    } else if (current.phase === 'NIGHT_SLEEP') {
      expect(current.phaseEndsAt! - current.phaseStartedAt!).toBe(6_000);
      now = current.phaseEndsAt!;
    } else {
      now = current.phaseEndsAt ?? now;
    }
  }

  return {
    visited,
    phase: current.phase,
    lastPublic: current.publicHistory[current.publicHistory.length - 1],
    lastPrivate: current.privateNightHistory[current.privateNightHistory.length - 1],
    targetAlive: current.players[targetId]!.isAlive,
  };
}

describe('Upgrades: 6s sleep gap, randomized night order, presence, host claim', () => {
  afterEach(() => {
    setNightPhaseOrderOverrideForTesting(null);
  });

  it('uses updated sleep and heartbeat/resilience constants', () => {
    expect(NIGHT_SLEEP_MS).toBe(6_000);
    expect(NIGHT_START_MS).toBe(6_500);
    expect(NIGHT_1_START_MS).toBe(12_000);
    expect(SOCKET_PING_INTERVAL_MS).toBe(5_000);
    expect(SOCKET_PING_TIMEOUT_MS).toBe(8_000);
    expect(DEFAULT_HOST_AWAY_PAUSE_MS).toBe(5_000);
    expect(HOST_CLAIM_UNLOCK_MS).toBe(60_000);
  });

  it('visits all 3 role phases exactly once per night and produces identical dawn resolution regardless of order', () => {
    const orderA: NightRolePhase[] = ['POLICE_PHASE', 'DOCTOR_PHASE', 'KILLER_PHASE'];
    const orderB: NightRolePhase[] = ['DOCTOR_PHASE', 'KILLER_PHASE', 'POLICE_PHASE'];

    const resA = runNightWithOrder(orderA);
    const resB = runNightWithOrder(orderB);

    expect(resA.visited).toEqual(orderA);
    expect(resB.visited).toEqual(orderB);
    expect(resA.phase).toBe('DAY_ANNOUNCEMENT');
    expect(resB.phase).toBe('DAY_ANNOUNCEMENT');
    expect(resA.targetAlive).toBe(true);
    expect(resB.targetAlive).toBe(true);
    expect(resA.lastPublic).toEqual(resB.lastPublic);
    expect(resA.lastPrivate).toEqual(resB.lastPrivate);
  });

  it('randomizes night phase order across runs', () => {
    setNightPhaseOrderOverrideForTesting(null);
    const seen = new Set<string>();
    const roles = ['VILLAGER', 'KILLER', 'DOCTOR', 'POLICE'] as const;

    for (let i = 0; i < 40; i += 1) {
      const room: RoomState = makeNightRoom(roles, 'KILLER_PHASE');
      room.phase = 'NIGHT_START';
      room.night = null;
      const res = advancePhaseOnTimeout(room, room.phaseVersion, room.phaseEndsAt!);
      expect(res.ok).toBe(true);
      if (!res.ok) continue;
      const seq = [res.room.phase, ...(res.room.night?.phaseQueue ?? [])];
      expect([...seq].sort()).toEqual(['DOCTOR_PHASE', 'KILLER_PHASE', 'POLICE_PHASE']);
      seen.add(seq.join('->'));
    }

    expect(seen.size).toBeGreaterThan(1);
  });

  it('projects isAway in Lobby/Day and strictly forces isAway=false during all Night phases', () => {
    const roles = ['VILLAGER', 'KILLER', 'DOCTOR', 'POLICE'] as const;
    const room: RoomState = makeNightRoom(roles, 'KILLER_PHASE');
    room.phase = 'DISCUSSION';
    const hostId = room.playerOrder[0]!;
    const guestId = room.playerOrder[1]!;

    const awayRes = setPlayerPresence(room, guestId, true, DEFAULT_FIXTURE_NOW);
    expect(awayRes.ok).toBe(true);
    if (!awayRes.ok) return;
    expect(awayRes.effects.snapshotAll).toBe(true);

    const daySnap = projectRoomForPlayer(room, hostId, DEFAULT_FIXTURE_NOW);
    expect(daySnap.players.find((p) => p.id === guestId)?.isAway).toBe(true);

    // Night phases must strictly force isAway: false and avoid broadcasting presence changes
    for (const phase of [
      'NIGHT_START',
      'KILLER_PHASE',
      'DOCTOR_PHASE',
      'POLICE_PHASE',
      'NIGHT_SLEEP',
      'NIGHT_RESOLUTION',
    ] as const) {
      room.phase = phase;
      const nightSnap = projectRoomForPlayer(room, hostId, DEFAULT_FIXTURE_NOW);
      for (const p of nightSnap.players) {
        expect(p.isAway).toBe(false);
      }
      const noBroadcast = setPlayerPresence(room, guestId, false, DEFAULT_FIXTURE_NOW + 100);
      expect(noBroadcast.ok).toBe(true);
      if (noBroadcast.ok) {
        expect(noBroadcast.effects.snapshotAll).toBe(false);
      }
      room.players[guestId]!.isAway = true;
    }
  });

  it('rejects host:claim before 60s and transfers host cleanly into paused state after 60s', () => {
    const roles = ['VILLAGER', 'KILLER', 'DOCTOR', 'POLICE'] as const;
    const room: RoomState = makeNightRoom(roles, 'KILLER_PHASE');
    room.phase = 'DISCUSSION';
    const oldHostId = room.playerOrder[0]!;
    const claimantId = room.playerOrder[1]!;

    room.players[oldHostId]!.isConnected = false;
    const paused = pauseGame(room, oldHostId, DEFAULT_FIXTURE_NOW, { byHostDisconnect: true });
    expect(paused.ok).toBe(true);
    expect(room.hostDisconnectedAt).toBe(DEFAULT_FIXTURE_NOW);

    const tooEarly = claimHost(room, claimantId, DEFAULT_FIXTURE_NOW + HOST_CLAIM_UNLOCK_MS - 1);
    expect(tooEarly.ok).toBe(false);

    const selfClaim = claimHost(room, oldHostId, DEFAULT_FIXTURE_NOW + HOST_CLAIM_UNLOCK_MS);
    expect(selfClaim.ok).toBe(false);

    const claimed = claimHost(room, claimantId, DEFAULT_FIXTURE_NOW + HOST_CLAIM_UNLOCK_MS);
    expect(claimed.ok).toBe(true);
    expect(room.players[oldHostId]!.isHost).toBe(false);
    expect(room.players[claimantId]!.isHost).toBe(true);
    expect(room.isPaused).toBe(true);
    expect(room.pausedByHostDisconnect).toBe(false);
    expect(room.hostDisconnectedAt).toBeNull();
  });
});
