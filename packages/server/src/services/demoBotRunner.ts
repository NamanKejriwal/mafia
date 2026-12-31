import { createHash, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  JESTER_MIN_PLAYERS,
  getSuggestedPreset,
  type DemoRolePreference,
  type KillerSignal,
  type PlayerState,
  type Role,
  type RoomState,
} from '@mafia/shared';
import {
  ackRole,
  doctorConfirm,
  killerConfirm,
  killerSelect,
  policeConfirm,
  voteConfirm,
  type EngineEffects,
  type EngineResult,
} from '../engine/gameEngine.js';
import {
  generateSessionToken,
  hashToken,
  normalizeDisplayName,
} from '../utils/crypto.js';

export const DEMO_BOT_NAMES = [
  'Elena',
  'Marcus',
  'Priya',
  'Vikram',
  'Sora',
  'Nadia',
  'Devon',
  'Chloe',
  'Omar',
  'Tessa',
  'Rohan',
] as const;

export interface DemoBotRunnerOptions {
  readonly fastMode?: boolean;
  readonly nowFn?: () => number;
}

interface DemoRoomRecord {
  readonly botIds: Set<string>;
  readonly preferredHostRole: Role | null;
  lastScheduledPhaseVersion: number;
  readonly pendingTimers: Set<ReturnType<typeof setTimeout>>;
  readonly killerFollowKeys: Set<string>;
}

export type BotActionExecutor = (
  roomCode: string,
  fn: (currentRoom: RoomState, nowMs: number) => EngineResult,
) => void;

function sha256Digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

export function verifyDemoCredentials(
  inputId: string,
  inputPasscode: string,
  expectedId: string,
  expectedPasscode: string,
): boolean {
  const normExpectedId = expectedId.trim().toLowerCase();
  const normExpectedPass = expectedPasscode.trim();
  if (normExpectedId.length === 0 || normExpectedPass.length === 0) {
    return false;
  }

  const normInputId = inputId.trim().toLowerCase();
  const normInputPass = inputPasscode.trim();

  const idMatch = timingSafeEqual(sha256Digest(normInputId), sha256Digest(normExpectedId));
  const passMatch = timingSafeEqual(sha256Digest(normInputPass), sha256Digest(normExpectedPass));
  return idMatch && passMatch;
}

function pickRandom<T>(items: readonly T[]): T | undefined {
  if (items.length === 0) return undefined;
  return items[randomInt(items.length)];
}

export class DemoBotRunner {
  private readonly fastMode: boolean;
  private readonly nowFn: () => number;
  private readonly rooms = new Map<string, DemoRoomRecord>();

  constructor(options: DemoBotRunnerOptions = {}) {
    this.fastMode = options.fastMode ?? false;
    this.nowFn = options.nowFn ?? Date.now;
  }

  isDemoRoom(roomCode: string): boolean {
    return this.rooms.has(roomCode.toUpperCase());
  }

  isBot(roomCode: string, playerId: string): boolean {
    return this.rooms.get(roomCode.toUpperCase())?.botIds.has(playerId) ?? false;
  }

  createBotsForRoom(
    room: RoomState,
    botCount: number,
    preferredRole: DemoRolePreference,
    nowMs: number,
  ): void {
    const code = room.roomCode.toUpperCase();
    this.cleanupRoom(code);

    const usedNames = new Set<string>();
    for (const id of room.playerOrder) {
      const existing = room.players[id];
      if (existing) {
        usedNames.add(existing.normalizedName);
      }
    }

    const botIds = new Set<string>();
    let nameIdx = 0;
    let fallbackNum = 1;

    for (let i = 0; i < botCount; i += 1) {
      let displayName = '';
      while (nameIdx < DEMO_BOT_NAMES.length) {
        const candidate = DEMO_BOT_NAMES[nameIdx]!;
        nameIdx += 1;
        const normalized = normalizeDisplayName(candidate);
        if (!usedNames.has(normalized)) {
          displayName = candidate;
          usedNames.add(normalized);
          break;
        }
      }
      if (displayName.length === 0) {
        while (usedNames.has(normalizeDisplayName(`Player ${fallbackNum}`))) {
          fallbackNum += 1;
        }
        displayName = `Player ${fallbackNum}`;
        usedNames.add(normalizeDisplayName(displayName));
        fallbackNum += 1;
      }

      const id = randomUUID();
      const bot: PlayerState = {
        id,
        displayName,
        normalizedName: normalizeDisplayName(displayName),
        sessionTokenHash: hashToken(generateSessionToken()),
        isHost: false,
        isAlive: true,
        isConnected: true,
        lastSeenAt: nowMs,
        activeSocketId: null,
        role: null,
        team: null,
        isBot: true,
        lobbyReady: true,
        roleAcked: false,
        eliminatedAtNight: null,
        eliminatedAtPhase: null,
      };
      room.players[id] = bot;
      room.playerOrder.push(id);
      botIds.add(id);
    }

    const preset = getSuggestedPreset(room.playerOrder.length);
    room.config.killerCount = preset.killerCount;
    room.config.doctorCount = preset.doctorCount;
    room.config.policeCount = preset.policeCount;
    room.config.jesterEnabled =
      preferredRole === 'JESTER' && room.playerOrder.length >= JESTER_MIN_PLAYERS;
    room.config.wakeBufferSec = 3;
    room.config.nightActionSec = 18;
    room.config.discussionSec = 45;
    room.config.votingSec = 25;
    room.updatedAt = nowMs;

    this.rooms.set(code, {
      botIds,
      preferredHostRole: preferredRole === 'RANDOM' ? null : preferredRole,
      lastScheduledPhaseVersion: -1,
      pendingTimers: new Set(),
      killerFollowKeys: new Set(),
    });
  }

  applyHostPreferredRole(room: RoomState, effects: EngineEffects): void {
    const record = this.rooms.get(room.roomCode.toUpperCase());
    if (!record || record.preferredHostRole === null) {
      return;
    }

    const hostId = room.playerOrder.find((id) => room.players[id]?.isHost === true);
    if (!hostId) {
      return;
    }
    const host = room.players[hostId];
    if (!host || host.role === record.preferredHostRole) {
      return;
    }

    let swapBot: PlayerState | undefined;
    for (const botId of record.botIds) {
      const candidate = room.players[botId];
      if (candidate && candidate.role === record.preferredHostRole) {
        swapBot = candidate;
        break;
      }
    }
    if (!swapBot) {
      return;
    }

    const prevHostRole = host.role;
    const prevHostTeam = host.team;
    host.role = swapBot.role;
    host.team = swapBot.team;
    swapBot.role = prevHostRole;
    swapBot.team = prevHostTeam;

    effects.killersJoin = room.playerOrder.filter((id) => {
      const p = room.players[id];
      return p?.isAlive === true && p.role === 'KILLER';
    });
  }

  removeBotIfPresent(roomCode: string, playerId: string): void {
    this.rooms.get(roomCode.toUpperCase())?.botIds.delete(playerId);
  }

  onRoomUpdated(room: RoomState, executeBotAction: BotActionExecutor): void {
    const code = room.roomCode.toUpperCase();
    const record = this.rooms.get(code);
    if (!record) {
      return;
    }

    if (room.isPaused || room.phase === 'LOBBY' || room.phase === 'GAME_OVER') {
      this.cancelTimers(record);
      record.lastScheduledPhaseVersion = -1;
      record.killerFollowKeys.clear();
      return;
    }

    const now = this.nowFn();
    const expectedVersion = room.phaseVersion;

    // Live teammate final confirmation only when server has not already auto-confirmed
    if (
      room.phase === 'KILLER_PHASE' &&
      room.night !== null &&
      room.night.killerLockedTargetId !== null
    ) {
      const confirmedIds = room.night.killerConfirmedIds ?? [];
      const livingBots = this.livingBotIdsByRole(room, record, 'KILLER');
      if (livingBots.every((id) => confirmedIds.includes(id))) {
        return;
      }
      const hasLivingHumanKiller = room.playerOrder.some((id) => {
        if (record.botIds.has(id)) return false;
        const p = room.players[id];
        return p?.isAlive === true && p.role === 'KILLER';
      });
      const humanConfirmed = confirmedIds.some((id) => !record.botIds.has(id));
      if (!hasLivingHumanKiller || humanConfirmed) {
        for (const botId of this.livingBotIdsByRole(room, record, 'KILLER')) {
          if (confirmedIds.includes(botId)) continue;
          const dedupKey = `${expectedVersion}:${botId}:confirm`;
          if (record.killerFollowKeys.has(dedupKey)) continue;
          record.killerFollowKeys.add(dedupKey);
          const delay = this.fastMode ? 40 : 450;
          this.schedule(record, delay, () => {
            executeBotAction(code, (currentRoom, nowMs) => {
              if (
                currentRoom.phaseVersion !== expectedVersion ||
                currentRoom.isPaused ||
                currentRoom.phase !== 'KILLER_PHASE' ||
                currentRoom.night === null ||
                currentRoom.night.killerLockedTargetId === null
              ) {
                return { ok: false, code: 'WRONG_PHASE', message: 'Phase changed' };
              }
              return killerConfirm(currentRoom, botId, nowMs);
            });
          });
        }
      }
      return;
    }

    // Live teammate coordination: match human Killer highlight/submit with TRUST_ME
    if (
      room.phase === 'KILLER_PHASE' &&
      room.night !== null &&
      room.night.killerLockedTargetId === null
    ) {
      let humanTargetId: string | null = null;
      let humanSubmitted = false;
      for (const [selectorId, selection] of Object.entries(room.night.killerSelections)) {
        if (!record.botIds.has(selectorId)) {
          const p = room.players[selectorId];
          if (p?.isAlive && p.role === 'KILLER') {
            humanTargetId = selection.targetId;
            humanSubmitted = selection.submitted === true;
            break;
          }
        }
      }
      if (humanTargetId !== null) {
        for (const botId of this.livingBotIdsByRole(room, record, 'KILLER')) {
          const current = room.night.killerSelections[botId];
          const actionKind = humanSubmitted ? 'submit' : 'pick';
          if (
            current?.targetId === humanTargetId &&
            (humanSubmitted ? current.submitted === true : true)
          ) {
            continue;
          }
          const dedupKey = `${expectedVersion}:${botId}:${actionKind}:${humanTargetId}`;
          if (record.killerFollowKeys.has(dedupKey)) continue;
          record.killerFollowKeys.add(dedupKey);
          const targetId = humanTargetId;
          const shouldSubmit = humanSubmitted;
          const delay = this.fastMode ? 50 : humanSubmitted ? 500 : 700;
          this.schedule(record, delay, () => {
            executeBotAction(code, (currentRoom, nowMs) => {
              if (
                currentRoom.phaseVersion !== expectedVersion ||
                currentRoom.isPaused ||
                currentRoom.phase !== 'KILLER_PHASE' ||
                currentRoom.night === null ||
                currentRoom.night.killerLockedTargetId !== null
              ) {
                return { ok: false, code: 'WRONG_PHASE', message: 'Phase changed' };
              }
              return killerSelect(
                currentRoom,
                botId,
                { targetId, signal: 'TRUST_ME', submit: shouldSubmit },
                nowMs,
              );
            });
          });
        }
      }
    }

    if (record.lastScheduledPhaseVersion === expectedVersion) {
      return;
    }

    this.cancelTimers(record);
    record.lastScheduledPhaseVersion = expectedVersion;
    record.killerFollowKeys.clear();

    const wakeDelay = this.fastMode
      ? 0
      : Math.max(0, (room.wakeBufferEndsAt ?? now) - now);

    if (room.phase === 'ROLE_REVEAL') {
      const bots = this.livingBotIds(room, record).filter((id) => !room.players[id]?.roleAcked);
      bots.forEach((botId, idx) => {
        const delay = this.fastMode ? 10 + idx * 5 : 450 + idx * 150;
        this.schedule(record, delay, () => {
          executeBotAction(code, (currentRoom, nowMs) => {
            if (
              currentRoom.phaseVersion !== expectedVersion ||
              currentRoom.isPaused ||
              currentRoom.phase !== 'ROLE_REVEAL'
            ) {
              return { ok: false, code: 'WRONG_PHASE', message: 'Phase changed' };
            }
            return ackRole(currentRoom, botId, nowMs);
          });
        });
      });
      return;
    }

    if (room.phase === 'KILLER_PHASE' && room.night !== null) {
      const killerBots = this.livingBotIdsByRole(room, record, 'KILLER');
      if (killerBots.length === 0) return;

      const livingNonKillers = room.playerOrder.filter((id) => {
        const p = room.players[id];
        return p?.isAlive === true && p.role !== 'KILLER';
      });
      const nonHostNonKillers = livingNonKillers.filter((id) => !room.players[id]?.isHost);
      const targetPool =
        room.roundNumber === 1 && nonHostNonKillers.length > 0
          ? nonHostNonKillers
          : livingNonKillers;
      const chosenTargetId = pickRandom(targetPool);
      if (!chosenTargetId) return;

      killerBots.forEach((botId, idx) => {
        const signal: KillerSignal =
          idx === 0 ? (randomInt(2) === 0 ? 'POLICE_Q' : 'DANGEROUS') : 'TRUST_ME';
        const delay = this.fastMode
          ? 20 + idx * 10
          : wakeDelay + 1000 + idx * 900;
        this.schedule(record, delay, () => {
          executeBotAction(code, (currentRoom, nowMs) => {
            if (
              currentRoom.phaseVersion !== expectedVersion ||
              currentRoom.isPaused ||
              currentRoom.phase !== 'KILLER_PHASE' ||
              currentRoom.night === null ||
              currentRoom.night.killerLockedTargetId !== null
            ) {
              return { ok: false, code: 'WRONG_PHASE', message: 'Phase changed' };
            }
            // Respect a human Killer's active selection if they tapped first
            let targetToTap = chosenTargetId;
            let submitFlag = true;
            const hasLivingHumanKiller = currentRoom.playerOrder.some((id) => {
              if (record.botIds.has(id)) return false;
              const p = currentRoom.players[id];
              return p?.isAlive === true && p.role === 'KILLER';
            });
            if (hasLivingHumanKiller) {
              submitFlag = false;
            }
            for (const [selectorId, sel] of Object.entries(currentRoom.night.killerSelections)) {
              if (!record.botIds.has(selectorId)) {
                const p = currentRoom.players[selectorId];
                if (p?.isAlive && p.role === 'KILLER') {
                  targetToTap = sel.targetId;
                  submitFlag = sel.submitted === true;
                  break;
                }
              }
            }
            return killerSelect(
              currentRoom,
              botId,
              { targetId: targetToTap, signal, submit: submitFlag },
              nowMs,
            );
          });
        });
      });
      return;
    }

    if (room.phase === 'DOCTOR_PHASE' && room.night !== null) {
      const doctorBots = this.livingBotIdsByRole(room, record, 'DOCTOR').filter(
        (id) => !Object.prototype.hasOwnProperty.call(room.night!.doctorSaves, id),
      );
      const livingAll = room.playerOrder.filter((id) => room.players[id]?.isAlive === true);
      doctorBots.forEach((botId, idx) => {
        const targetId = pickRandom(livingAll);
        if (!targetId) return;
        const delay = this.fastMode
          ? 20 + idx * 10
          : wakeDelay + 1200 + idx * 600;
        this.schedule(record, delay, () => {
          executeBotAction(code, (currentRoom, nowMs) => {
            if (
              currentRoom.phaseVersion !== expectedVersion ||
              currentRoom.isPaused ||
              currentRoom.phase !== 'DOCTOR_PHASE'
            ) {
              return { ok: false, code: 'WRONG_PHASE', message: 'Phase changed' };
            }
            return doctorConfirm(currentRoom, botId, targetId, nowMs);
          });
        });
      });
      return;
    }

    if (room.phase === 'POLICE_PHASE' && room.night !== null) {
      const policeBots = this.livingBotIdsByRole(room, record, 'POLICE').filter(
        (id) => !Object.prototype.hasOwnProperty.call(room.night!.policeChecks, id),
      );
      policeBots.forEach((botId, idx) => {
        const pool = room.playerOrder.filter(
          (id) => id !== botId && room.players[id]?.isAlive === true,
        );
        const targetId = pickRandom(pool);
        if (!targetId) return;
        const delay = this.fastMode
          ? 20 + idx * 10
          : wakeDelay + 1200 + idx * 600;
        this.schedule(record, delay, () => {
          executeBotAction(code, (currentRoom, nowMs) => {
            if (
              currentRoom.phaseVersion !== expectedVersion ||
              currentRoom.isPaused ||
              currentRoom.phase !== 'POLICE_PHASE'
            ) {
              return { ok: false, code: 'WRONG_PHASE', message: 'Phase changed' };
            }
            return policeConfirm(currentRoom, botId, targetId, nowMs);
          });
        });
      });
      return;
    }

    if ((room.phase === 'VOTING' || room.phase === 'VOTE_TIE_ROUND') && room.vote !== null) {
      const bots = this.livingBotIds(room, record);
      const isProtectHostRound = room.roundNumber === 1 && room.vote.mode === 'INITIAL';
      bots.forEach((botId, idx) => {
        const delay = this.fastMode ? 20 + idx * 5 : 1200 + idx * 350;
        this.schedule(record, delay, () => {
          executeBotAction(code, (currentRoom, nowMs) => {
            if (
              currentRoom.phaseVersion !== expectedVersion ||
              currentRoom.isPaused ||
              (currentRoom.phase !== 'VOTING' && currentRoom.phase !== 'VOTE_TIE_ROUND') ||
              currentRoom.vote === null
            ) {
              return { ok: false, code: 'WRONG_PHASE', message: 'Phase changed' };
            }
            const eligible = currentRoom.vote.eligibleCandidateIds.filter(
              (id) => id !== botId && currentRoom.players[id]?.isAlive === true,
            );
            const nonHostEligible = eligible.filter((id) => !currentRoom.players[id]?.isHost);
            const pool = isProtectHostRound && nonHostEligible.length > 0 ? nonHostEligible : eligible;
            const shouldSkip = pool.length === 0 || randomInt(100) < 15;
            const targetId: string | 'SKIP' = shouldSkip ? 'SKIP' : (pickRandom(pool) ?? 'SKIP');
            return voteConfirm(currentRoom, botId, targetId, nowMs);
          });
        });
      });
    }
  }

  cleanupRoom(roomCode: string): void {
    const code = roomCode.toUpperCase();
    const record = this.rooms.get(code);
    if (!record) return;
    this.cancelTimers(record);
    this.rooms.delete(code);
  }

  clearAll(): void {
    for (const record of this.rooms.values()) {
      this.cancelTimers(record);
    }
    this.rooms.clear();
  }

  private livingBotIds(room: RoomState, record: DemoRoomRecord): string[] {
    const ids: string[] = [];
    for (const id of room.playerOrder) {
      if (!record.botIds.has(id)) continue;
      if (room.players[id]?.isAlive === true) {
        ids.push(id);
      }
    }
    return ids;
  }

  private livingBotIdsByRole(room: RoomState, record: DemoRoomRecord, role: Role): string[] {
    const ids: string[] = [];
    for (const id of room.playerOrder) {
      if (!record.botIds.has(id)) continue;
      const p = room.players[id];
      if (p?.isAlive === true && p.role === role) {
        ids.push(id);
      }
    }
    return ids;
  }

  private schedule(record: DemoRoomRecord, delayMs: number, fn: () => void): void {
    const timer = setTimeout(() => {
      record.pendingTimers.delete(timer);
      fn();
    }, delayMs);
    record.pendingTimers.add(timer);
  }

  private cancelTimers(record: DemoRoomRecord): void {
    for (const timer of record.pendingTimers) {
      clearTimeout(timer);
    }
    record.pendingTimers.clear();
  }
}
