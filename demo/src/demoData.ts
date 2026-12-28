export type Role = 'KILLER' | 'DOCTOR' | 'POLICE' | 'VILLAGER';
export type Team = 'MAFIA' | 'CITY';
export type GameMode = 'CLASSIC' | 'ROLE_REVEAL' | 'KILLER_REVEAL';
export type TieBreakRule = 'RUNOFF' | 'FULL_REVOTE';
export type KillerSignal = 'POLICE_Q' | 'DOCTOR_Q' | 'DANGEROUS' | 'TRUST_ME';
export type Winner = 'CITY' | 'MAFIA' | 'HOST_ENDED';

export type ScreenId =
  | 'S01'
  | 'S02'
  | 'S03'
  | 'S04'
  | 'S05'
  | 'S06'
  | 'S07'
  | 'S08'
  | 'S09'
  | 'S10'
  | 'S11'
  | 'S12';

export interface DemoPlayer {
  id: string;
  name: string;
  role: Role;
  team: Team;
  isHost: boolean;
  isAlive: boolean;
  isConnected: boolean;
  eliminatedAt?: string;
}

export const ROOM_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export const SIGNAL_OPTIONS: Array<{ id: KillerSignal; label: string }> = [
  { id: 'POLICE_Q', label: 'Police?' },
  { id: 'DOCTOR_Q', label: 'Doctor?' },
  { id: 'DANGEROUS', label: 'Dangerous' },
  { id: 'TRUST_ME', label: 'Trust me' },
];

export const ROLE_PRESETS: Record<number, { killers: number; doctors: number; police: number }> = {
  4: { killers: 1, doctors: 1, police: 0 },
  5: { killers: 1, doctors: 1, police: 1 },
  6: { killers: 1, doctors: 1, police: 1 },
  7: { killers: 2, doctors: 1, police: 1 },
  8: { killers: 2, doctors: 1, police: 1 },
  9: { killers: 2, doctors: 1, police: 1 },
  10: { killers: 2, doctors: 1, police: 1 },
  11: { killers: 3, doctors: 1, police: 1 },
  12: { killers: 3, doctors: 1, police: 1 },
};

export const INITIAL_PLAYERS: DemoPlayer[] = [
  { id: 'p1', name: 'Aarav', role: 'KILLER', team: 'MAFIA', isHost: true, isAlive: true, isConnected: true },
  { id: 'p2', name: 'Priya', role: 'DOCTOR', team: 'CITY', isHost: false, isAlive: true, isConnected: true },
  { id: 'p3', name: 'Rahul', role: 'KILLER', team: 'MAFIA', isHost: false, isAlive: true, isConnected: true },
  { id: 'p4', name: 'Neha', role: 'POLICE', team: 'CITY', isHost: false, isAlive: true, isConnected: true },
  { id: 'p5', name: 'Kabir', role: 'VILLAGER', team: 'CITY', isHost: false, isAlive: true, isConnected: true },
  { id: 'p6', name: 'Sam', role: 'KILLER', team: 'MAFIA', isHost: false, isAlive: true, isConnected: true },
  { id: 'p7', name: 'Riya', role: 'VILLAGER', team: 'CITY', isHost: false, isAlive: true, isConnected: true },
  { id: 'p8', name: 'Amit', role: 'VILLAGER', team: 'CITY', isHost: false, isAlive: true, isConnected: true },
];

export const ROLE_META: Record<
  Role,
  { title: string; teamLabel: string; summary: string; accent: string }
> = {
  KILLER: {
    title: 'Killer',
    teamLabel: 'Mafia Team',
    summary: 'Wake at night to silently pick a target with your team.',
    accent: '#c4313b',
  },
  DOCTOR: {
    title: 'Doctor',
    teamLabel: 'City Team',
    summary: 'Wake at night to protect one living player (even yourself).',
    accent: '#2f8f63',
  },
  POLICE: {
    title: 'Police',
    teamLabel: 'City Team',
    summary: 'Wake at night to check if one player is a Killer.',
    accent: '#d4af63',
  },
  VILLAGER: {
    title: 'Villager',
    teamLabel: 'City Team',
    summary: 'Talk, deduce, and vote out all Killers during the day.',
    accent: '#9ca0ab',
  },
};

export const TIMELINE_RECORDS = [
  {
    id: 't1',
    tag: 'NIGHT 1',
    headline: 'Target: Neha · Saved: Priya',
    detail: 'Police check: Rahul = KILLER',
    tone: 'gold' as const,
  },
  {
    id: 't2',
    tag: 'DAY 1',
    headline: 'Kabir voted out (3–2–1)',
    detail: 'Tie resolved in Runoff (Skip stayed enabled)',
    tone: 'crimson' as const,
  },
  {
    id: 't3',
    tag: 'NIGHT 2',
    headline: 'Target: Priya · Saved: Priya (self)',
    detail: 'Nobody was eliminated last night.',
    tone: 'emerald' as const,
  },
  {
    id: 't4',
    tag: 'DAY 2',
    headline: 'Rahul voted out (4–1)',
    detail: 'Final Killer removed — City wins.',
    tone: 'emerald' as const,
  },
];

export const SCREEN_DIRECTORY: Array<{ id: ScreenId; label: string; group: string }> = [
  { id: 'S01', label: 'Landing', group: 'Setup' },
  { id: 'S02', label: 'Lobby', group: 'Setup' },
  { id: 'S03', label: 'Role Reveal', group: 'Setup' },
  { id: 'S04', label: 'Sleeping', group: 'Night' },
  { id: 'S05', label: '5s Wake Gate', group: 'Night' },
  { id: 'S06', label: 'Killer Grid', group: 'Night' },
  { id: 'S07', label: 'Doctor Save', group: 'Night' },
  { id: 'S08', label: 'Police Check', group: 'Night' },
  { id: 'S09', label: 'Dawn Reveal', group: 'Day' },
  { id: 'S10', label: 'Discussion', group: 'Day' },
  { id: 'S11', label: 'Voting', group: 'Day' },
  { id: 'S12', label: 'Game Over', group: 'End' },
];

// Lightweight Web Audio API synthesizer so zero external MP3s are needed in the prototype
let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume();
  }
  return audioCtx;
}

export function playTestChime(volume = 0.8): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  const notes = [440, 554.37, 659.25];
  notes.forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now + i * 0.08);
    gain.gain.setValueAtTime(0.0001, now + i * 0.08);
    gain.gain.exponentialRampToValueAtTime(0.14 * Math.max(0.05, volume), now + i * 0.08 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.08 + 0.55);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + i * 0.08);
    osc.stop(now + i * 0.08 + 0.6);
  });
}

export function playStampThud(volume = 0.7): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(140, now);
  osc.frequency.exponentialRampToValueAtTime(42, now + 0.16);
  gain.gain.setValueAtTime(0.28 * Math.max(0.05, volume), now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.24);
}

export function speakAnnouncement(text: string, volume = 0.8): void {
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 0.94;
    utter.pitch = 0.9;
    utter.volume = Math.min(1, Math.max(0, volume));
    window.speechSynthesis.speak(utter);
  } catch {
    // Graceful fallback: visual headline always remains visible
  }
}
