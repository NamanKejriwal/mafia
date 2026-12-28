import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Copy,
  Minus,
  Plus,
  Settings2,
  Volume2,
  WifiOff,
} from 'lucide-react';
import {
  DemoPlayer,
  GameMode,
  playTestChime,
  ROLE_PRESETS,
  TieBreakRule,
} from '../demoData';
import { TactileButton } from '../components/TactileButton';

interface LobbyScreenProps {
  roomCode: string;
  players: DemoPlayer[];
  isHost: boolean;
  gameMode: GameMode;
  onGameModeChange: (m: GameMode) => void;
  tieBreakRule: TieBreakRule;
  onTieBreakRuleChange: (r: TieBreakRule) => void;
  audioTested: boolean;
  onAudioTested: () => void;
  volume: number;
  onKickPlayer: (id: string) => void;
  onStartGame: () => void;
  onOpenHostMenu: () => void;
}

export function LobbyScreen({
  roomCode,
  players,
  isHost,
  gameMode,
  onGameModeChange,
  tieBreakRule,
  onTieBreakRuleChange,
  audioTested,
  onAudioTested,
  volume,
  onKickPlayer,
  onStartGame,
  onOpenHostMenu,
}: LobbyScreenProps) {
  const preset = ROLE_PRESETS[Math.min(12, Math.max(4, players.length))] ?? {
    killers: 2,
    doctors: 1,
    police: 1,
  };
  const [killers, setKillers] = useState(preset.killers);
  const [doctors, setDoctors] = useState(preset.doctors);
  const [police, setPolice] = useState(preset.police);
  const [nightSec, setNightSec] = useState(30);
  const [daySec, setDaySec] = useState(180);
  const [voteSec, setVoteSec] = useState(60);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [kickConfirm, setKickConfirm] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const villagers = players.length - (killers + doctors + police);
  const invalidReason =
    players.length < 4
      ? 'Need at least 4 players to start.'
      : killers < 1
        ? 'Need at least 1 Killer.'
        : killers >= players.length - killers
          ? 'Killers must be fewer than non-Killers.'
          : villagers < 0
            ? `Too many special roles for ${players.length} players.`
            : null;

  const handleCopy = () => {
    void navigator.clipboard?.writeText(`${window.location.origin}/?room=${roomCode}`);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleStart = () => {
    if (invalidReason) return;
    setStarting(true);
    window.setTimeout(() => {
      setStarting(false);
      onStartGame();
    }, 280);
  };

  const stepper = (
    label: string,
    val: number,
    setVal: (n: number) => void,
    min: number,
    max: number
  ) => (
    <div className="flex items-center justify-between py-2.5">
      <span className="text-[14px] font-medium text-[#f2ede4]">{label}</span>
      <div className="flex items-center gap-3">
        <button
          type="button"
          aria-label={`Decrease ${label}`}
          onClick={() => setVal(Math.max(min, val - 1))}
          className="tactile-press flex h-9 w-9 cursor-pointer items-center justify-center rounded-[8px] border border-[#33302b] text-[#f2ede4] hover:bg-[#22201d]"
        >
          <Minus className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
        <span className="font-mono tabular-nums w-5 text-center text-[15px] font-medium">
          {val}
        </span>
        <button
          type="button"
          aria-label={`Increase ${label}`}
          onClick={() => setVal(Math.min(max, val + 1))}
          className="tactile-press flex h-9 w-9 cursor-pointer items-center justify-center rounded-[8px] border border-[#33302b] text-[#f2ede4] hover:bg-[#22201d]"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-full flex-col bg-[#111110]">
      {/* Minimal Header */}
      <div className="flex items-center justify-between border-b border-[#282622] px-5 py-3">
        <span className="text-[13px] font-medium text-[#a19b91]">
          {players.length} of 20 joined
        </span>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleCopy}
            className="tactile-press inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 text-[13px] font-medium text-[#f2ede4] underline underline-offset-4 hover:text-[#c89b3c]"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-[#3b8c5e]" strokeWidth={2} />
            ) : (
              <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
            {copied ? 'Copied' : 'Copy link'}
          </button>
          {isHost && (
            <button
              type="button"
              onClick={onOpenHostMenu}
              className="tactile-press inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-[8px] border border-[#33302b] px-2.5 text-[12px] font-semibold text-[#f2ede4] hover:bg-[#1a1917]"
            >
              <Settings2 className="h-3.5 w-3.5" strokeWidth={1.75} /> Host
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Editorial Ledger */}
      <div className="ledger-scroll flex-1 overflow-y-auto">
        {/* Room Code Masthead */}
        <div className="border-b border-[#282622] px-5 py-5">
          <p className="text-[12px] text-[#a19b91]">Share this code</p>
          <p className="font-mono mt-0.5 text-[42px] leading-none font-semibold tracking-[0.14em] text-[#f2ede4]">
            {roomCode}
          </p>
        </div>

        {/* Numbered Hairline Player Roster */}
        <section className="border-b border-[#282622]">
          <div className="divide-y divide-[#282622]">
            <AnimatePresence initial={false}>
              {players.map((p, idx) => {
                const isConfirm = kickConfirm === p.id;
                return (
                  <motion.div
                    key={p.id}
                    layout
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
                    className="flex min-h-[48px] items-center justify-between overflow-hidden px-5 py-2"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="font-mono tabular-nums w-5 text-[11px] text-[#6e6a62]">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="truncate text-[15px] font-medium text-[#f2ede4]">
                        {p.name}
                      </span>
                      {p.isHost && (
                        <span className="text-[12px] text-[#a19b91]">Host</span>
                      )}
                      {!p.isConnected && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#c89b3c]">
                          <WifiOff className="h-3 w-3" strokeWidth={1.75} /> offline
                        </span>
                      )}
                    </div>
                    {isHost && !p.isHost && (
                      <button
                        type="button"
                        onClick={() => {
                          if (isConfirm) {
                            setKickConfirm(null);
                            onKickPlayer(p.id);
                          } else {
                            setKickConfirm(p.id);
                            window.setTimeout(() => setKickConfirm(null), 3500);
                          }
                        }}
                        className={`tactile-press min-h-[30px] cursor-pointer rounded-[6px] px-2.5 text-[12px] font-medium ${
                          isConfirm
                            ? 'bg-[#d43b2c] text-[#f2ede4]'
                            : 'text-[#6e6a62] hover:bg-[#1a1917] hover:text-[#f2ede4]'
                        }`}
                      >
                        {isConfirm ? 'Confirm' : 'Remove'}
                      </button>
                    )}
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        </section>

        {/* Lineup Summary + Progressive Disclosure */}
        <section className="border-b border-[#282622]">
          <div className="px-5 py-4">
            <p className="text-[14px] font-medium text-[#f2ede4]">
              {killers} Killer{killers !== 1 ? 's' : ''}, {doctors} Doctor
              {doctors !== 1 ? 's' : ''}, {police} Police,{' '}
              <span className={villagers < 0 ? 'text-[#ef8d82]' : 'text-[#a19b91]'}>
                {villagers} Villager{villagers !== 1 ? 's' : ''}
              </span>
            </p>
            <p className="mt-1 text-[12px] text-[#6e6a62]">
              {gameMode === 'CLASSIC'
                ? 'Classic mode (roles hidden)'
                : gameMode === 'ROLE_REVEAL'
                  ? 'Full role reveal on death'
                  : 'Killer / Not Killer reveal'}{' '}
              · {tieBreakRule === 'RUNOFF' ? 'Tie runoff' : 'Full revote'}
            </p>
          </div>

          {isHost && (
            <>
              <button
                type="button"
                onClick={() => setRulesOpen((v) => !v)}
                className="flex min-h-[46px] w-full cursor-pointer items-center justify-between border-t border-[#282622] px-5 text-[13px] font-medium text-[#a19b91] hover:bg-[#1a1917] hover:text-[#f2ede4]"
              >
                <span>Customize rules</span>
                <ChevronDown
                  className={`h-4 w-4 transition-transform duration-150 ${
                    rulesOpen ? 'rotate-180' : ''
                  }`}
                  strokeWidth={1.75}
                />
              </button>

              <AnimatePresence initial={false}>
                {rulesOpen && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
                    className="overflow-hidden border-t border-[#282622] bg-[#161513] px-5 pt-2 pb-5"
                  >
                    <div className="divide-y divide-[#282622]">
                      {stepper('Killers', killers, setKillers, 1, 9)}
                      {stepper('Doctors', doctors, setDoctors, 0, 10)}
                      {stepper('Police', police, setPolice, 0, 10)}
                    </div>

                    <div className="mt-4 space-y-3 border-t border-[#282622] pt-4">
                      <div>
                        <p className="mb-1.5 text-[12px] text-[#a19b91]">Reveal on elimination</p>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(
                            [
                              ['CLASSIC', 'Classic'],
                              ['ROLE_REVEAL', 'Full role'],
                              ['KILLER_REVEAL', 'Killer?'],
                            ] as const
                          ).map(([id, lbl]) => (
                            <button
                              key={id}
                              type="button"
                              onClick={() => onGameModeChange(id)}
                              className={`tactile-press min-h-[38px] cursor-pointer rounded-[8px] border text-[12px] font-medium ${
                                gameMode === id
                                  ? 'border-[#f2ede4] bg-[#f2ede4] text-[#111110]'
                                  : 'border-[#33302b] text-[#a19b91]'
                              }`}
                            >
                              {lbl}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <p className="mb-1.5 text-[12px] text-[#a19b91]">
                          On vote tie (Skip stays enabled)
                        </p>
                        <div className="grid grid-cols-2 gap-1.5">
                          {(
                            [
                              ['RUNOFF', 'Runoff (tied only)'],
                              ['FULL_REVOTE', 'Full revote'],
                            ] as const
                          ).map(([id, lbl]) => (
                            <button
                              key={id}
                              type="button"
                              onClick={() => onTieBreakRuleChange(id)}
                              className={`tactile-press min-h-[38px] cursor-pointer rounded-[8px] border text-[12px] font-medium ${
                                tieBreakRule === id
                                  ? 'border-[#f2ede4] bg-[#f2ede4] text-[#111110]'
                                  : 'border-[#33302b] text-[#a19b91]'
                              }`}
                            >
                              {lbl}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 pt-1">
                        {[
                          { label: 'Night (s)', val: nightSec, set: setNightSec, min: 15, max: 90 },
                          { label: 'Day (s)', val: daySec, set: setDaySec, min: 30, max: 600 },
                          { label: 'Vote (s)', val: voteSec, set: setVoteSec, min: 15, max: 180 },
                        ].map((t) => (
                          <div
                            key={t.label}
                            className="rounded-[8px] border border-[#2f2c27] bg-[#1a1917] p-2 text-center"
                          >
                            <p className="text-[11px] text-[#6e6a62]">{t.label}</p>
                            <input
                              type="number"
                              min={t.min}
                              max={t.max}
                              value={t.val}
                              onChange={(e) => t.set(Number(e.target.value) || t.min)}
                              className="font-mono tabular-nums mt-0.5 w-full bg-transparent text-center text-[15px] font-medium text-[#f2ede4] outline-none"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </>
          )}
        </section>

        {/* Speaker Test Row */}
        {isHost && (
          <button
            type="button"
            onClick={() => {
              playTestChime(volume);
              onAudioTested();
            }}
            className="tactile-press flex min-h-[54px] w-full cursor-pointer items-center justify-between border-b border-[#282622] px-5 text-left hover:bg-[#1a1917]"
          >
            <span className="flex items-center gap-2.5 text-[14px] font-medium text-[#f2ede4]">
              <Volume2
                className={`h-4 w-4 ${audioTested ? 'text-[#3b8c5e]' : 'text-[#c89b3c]'}`}
                strokeWidth={1.75}
              />
              {audioTested ? 'Speaker audio ready' : 'Test speaker audio'}
            </span>
            <span
              className={`text-[12px] font-semibold ${
                audioTested ? 'text-[#3b8c5e]' : 'text-[#c89b3c]'
              }`}
            >
              {audioTested ? 'Ready' : 'Required'}
            </span>
          </button>
        )}

        {invalidReason && (
          <p className="flex items-center gap-2 px-5 py-3 text-[13px] font-medium text-[#ef8d82]">
            <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span>{invalidReason}</span>
          </p>
        )}
      </div>

      {/* Bottom Sticky CTA */}
      <div className="border-t border-[#282622] bg-[#111110] px-5 pt-3 pb-6">
        {isHost ? (
          <TactileButton
            variant="vermilion"
            disabled={Boolean(invalidReason)}
            loading={starting}
            onClick={handleStart}
          >
            Start game
          </TactileButton>
        ) : (
          <div className="flex min-h-[52px] items-center justify-center text-[14px] text-[#a19b91]">
            Waiting for host to start.
          </div>
        )}
      </div>
    </div>
  );
}
