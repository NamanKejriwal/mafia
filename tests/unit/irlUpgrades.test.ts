import { describe, expect, it } from 'vitest';
import {
  NIGHT_1_START_MS,
  NIGHT_START_MS,
  ROLE_PRESETS,
} from '@mafia/shared';
import {
  DEFAULT_FIXTURE_NOW,
  makeLobbyRoom,
  makeNightRoom,
  makePlayerId,
  makeVotingRoom,
} from '../fixtures/roomFixtures.js';
import {
  ackRole,
  advancePhaseOnTimeout,
  killerSelect,
  policeConfirm,
  setLobbyReady,
  startGame,
  updateConfig,
  voteConfirm,
} from '../../packages/server/src/engine/gameEngine.js';
import { projectRoomForPlayer } from '../../packages/server/src/projection/stateProjector.js';
import { SessionManager } from '../../packages/server/src/services/sessionManager.js';
import { InMemoryRoomStore } from '../../packages/server/src/store/inMemoryRoomStore.js';

describe('IRL Upgrades (Review Focus invariants)', () => {
  it('uses 12s settle buffer on Night 1 and 6.5s on Night 2+', () => {
    const room = makeLobbyRoom(4);
    let now = DEFAULT_FIXTURE_NOW;
    const host = makePlayerId(1);
    for (const id of room.playerOrder.slice(1)) setLobbyReady(room, id, true, now);
    expect(startGame(room, host, now).ok).toBe(true);
    for (const id of room.playerOrder) ackRole(room, id, now);

    // Night 1
    expect(room.phase).toBe('NIGHT_START');
    expect(room.roundNumber).toBe(1);
    expect(room.phaseEndsAt).toBe(now + NIGHT_1_START_MS);

    // Advance through Night 1 -> Day -> Voting (SKIP) -> Night 2
    while (room.phase !== 'DISCUSSION') {
      now = room.phaseEndsAt!;
      expect(advancePhaseOnTimeout(room, room.phaseVersion, now).ok).toBe(true);
    }
    now = room.phaseEndsAt!;
    expect(advancePhaseOnTimeout(room, room.phaseVersion, now).ok).toBe(true);
    expect(room.phase).toBe('VOTING');
    for (const id of room.playerOrder) {
      expect(voteConfirm(room, id, 'SKIP', now).ok).toBe(true);
    }
    now = room.phaseEndsAt!;
    expect(advancePhaseOnTimeout(room, room.phaseVersion, now).ok).toBe(true);

    // Night 2
    expect(room.phase).toBe('NIGHT_START');
    expect(room.roundNumber).toBe(2);
    expect(room.phaseEndsAt).toBe(now + NIGHT_START_MS);
  });

  it('auto-scales presets (7p -> 1K/1D/1P, 8p -> 2K/1D/1P), keeps custom Host overrides, and defaults lobbyReady=true across disconnects', () => {
    const store = new InMemoryRoomStore();
    const sm = new SessionManager(store);
    const created = sm.createRoom('Host', 's1');
    const code = created.room.roomCode;

    // Join 6 more players (total 7) -> 1K/1D/1P
    for (let i = 2; i <= 7; i += 1) {
      const joined = sm.joinRoom(code, `P${i}`, `s${i}`);
      expect(joined.ok).toBe(true);
      if (joined.ok) {
        expect(joined.player.lobbyReady).toBe(true);
      }
    }
    expect(ROLE_PRESETS[7]).toEqual({ killerCount: 1, doctorCount: 1, policeCount: 1 });
    expect(created.room.config).toMatchObject({ killerCount: 1, doctorCount: 1, policeCount: 1 });

    // Disconnect P2 -> lobbyReady stays true
    const disc = sm.handleDisconnect('s2');
    expect(disc?.player.isConnected).toBe(false);
    expect(disc?.player.lobbyReady).toBe(true);

    // Join 8th player -> auto-bumps to 2K/1D/1P
    expect(sm.joinRoom(code, 'P8', 's8').ok).toBe(true);
    expect(created.room.config).toMatchObject({ killerCount: 2, doctorCount: 1, policeCount: 1 });

    // Host manually sets policeCount: 0 -> player #9 joining MUST NOT overwrite Host override
    expect(updateConfig(created.room, created.player.id, { policeCount: 0 }, DEFAULT_FIXTURE_NOW).ok).toBe(true);
    expect(created.room.hasCustomRoleCounts).toBe(true);
    expect(sm.joinRoom(code, 'P9', 's9').ok).toBe(true);
    expect(created.room.config.policeCount).toBe(0);
  });

  it('allows 2 Killers to switch targets during a split vote and locks immediately on agreement', () => {
    const room = makeNightRoom(
      ['KILLER', 'KILLER', 'DOCTOR', 'POLICE', 'VILLAGER', 'VILLAGER', 'VILLAGER', 'VILLAGER'],
      'KILLER_PHASE',
    );
    const k1 = makePlayerId(1);
    const k2 = makePlayerId(2);
    const v1 = makePlayerId(5);
    const v2 = makePlayerId(6);
    const now = DEFAULT_FIXTURE_NOW + 4_000;

    // 1–1 split after both submitted
    expect(killerSelect(room, k1, { targetId: v1, submit: true }, now).ok).toBe(true);
    expect(killerSelect(room, k2, { targetId: v2, submit: true }, now + 500).ok).toBe(true);
    expect(room.night!.killerLockedTargetId).toBeNull();

    // K1 taps "Agree with K2" -> switches straight to v2 and locks immediately with 2s wind-down
    const agree = killerSelect(room, k1, { targetId: v2, submit: true }, now + 1_000);
    expect(agree.ok).toBe(true);
    expect(room.night!.killerLockedTargetId).toBe(v2);
    expect(room.night!.killerConfirmedIds).toEqual([k1, k2]);
    expect(room.internalPhaseEndsAt).toBe(now + 1_000 + 2_000);
  });

  it('sorts voteBreakdown by playerOrder, hides votes while voting, and strips breakdown in ANONYMOUS mode', () => {
    const room = makeVotingRoom(1, 'INITIAL', {
      playerCount: 6,
      configOverrides: { voteVisibility: 'REVEALED' },
    });
    const [p1, p2, p3, p4, p5, p6] = room.playerOrder as [string, string, string, string, string, string];
    const now = DEFAULT_FIXTURE_NOW;

    // Cast out of order (p6 before p1)
    expect(voteConfirm(room, p6, p2, now).ok).toBe(true);
    const midSnap = projectRoomForPlayer(room, p1, now);
    expect(midSnap.voteContext?.revealedTally).toBeNull();
    expect(midSnap.voteContext?.revealedBreakdown).toBeNull();

    expect(voteConfirm(room, p1, p2, now).ok).toBe(true);
    expect(voteConfirm(room, p3, p2, now).ok).toBe(true);
    expect(voteConfirm(room, p2, p3, now).ok).toBe(true);
    expect(voteConfirm(room, p4, 'SKIP', now).ok).toBe(true);
    expect(voteConfirm(room, p5, 'SKIP', now).ok).toBe(true);

    const endSnap = projectRoomForPlayer(room, p1, now);
    const entry = endSnap.publicHistory[0]!;
    // Sorted by playerOrder: p1, p3, p6 (NOT p6, p1, p3!)
    expect(entry.voteBreakdown?.[p2]).toEqual([p1, p3, p6]);
    expect(entry.voteBreakdown?.SKIP).toEqual([p4, p5]);

    // ANONYMOUS mode omits voteBreakdown entirely while game is active
    room.config.voteVisibility = 'ANONYMOUS';
    const anonSnap = projectRoomForPlayer(room, p1, now);
    expect(anonSnap.publicHistory[0]?.voteBreakdown).toBeUndefined();
  });

  it('isolates me.myInvestigations strictly to the owning Police player', () => {
    const room = makeNightRoom(
      ['KILLER', 'DOCTOR', 'POLICE', 'POLICE', 'VILLAGER', 'VILLAGER'],
      'POLICE_PHASE',
    );
    const k1 = makePlayerId(1);
    const d1 = makePlayerId(2);
    const pol1 = makePlayerId(3);
    const pol2 = makePlayerId(4);
    const v1 = makePlayerId(5);
    const now = DEFAULT_FIXTURE_NOW + 4_000;

    expect(policeConfirm(room, pol1, k1, now).ok).toBe(true);
    expect(policeConfirm(room, pol2, v1, now).ok).toBe(true);

    // Advance to DISCUSSION so results live in privateNightHistory
    const sleep = advancePhaseOnTimeout(room, room.phaseVersion, room.internalPhaseEndsAt!);
    expect(sleep.ok).toBe(true);
    expect(advancePhaseOnTimeout(room, room.phaseVersion, room.phaseEndsAt!).ok).toBe(true);
    expect(advancePhaseOnTimeout(room, room.phaseVersion, room.phaseEndsAt!).ok).toBe(true);
    expect(room.phase).toBe('DISCUSSION');

    const pol1Snap = projectRoomForPlayer(room, pol1, now);
    const pol2Snap = projectRoomForPlayer(room, pol2, now);
    const docSnap = projectRoomForPlayer(room, d1, now);
    const killerSnap = projectRoomForPlayer(room, k1, now);

    expect(pol1Snap.me.myInvestigations).toEqual([
      { nightNumber: 1, targetId: k1, targetName: 'Player1', isKiller: true },
    ]);
    expect(pol2Snap.me.myInvestigations).toEqual([
      { nightNumber: 1, targetId: v1, targetName: 'Player5', isKiller: false },
    ]);
    expect(docSnap.me.myInvestigations).toBeUndefined();
    expect(killerSnap.me.myInvestigations).toBeUndefined();
  });
});
