import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { SlidersHorizontal } from 'lucide-react';
import {
  DemoPlayer,
  GameMode,
  INITIAL_PLAYERS,
  playTestChime,
  Role,
  SCREEN_DIRECTORY,
  ScreenId,
  TieBreakRule,
  Winner,
} from './demoData';
import { HostControlsDrawer } from './components/HostControlsDrawer';
import { RecoveryMode, RecoveryOverlays } from './components/RecoveryOverlays';
import { LandingScreen } from './screens/LandingScreen';
import { LobbyScreen } from './screens/LobbyScreen';
import { RoleRevealScreen } from './screens/RoleRevealScreen';
import { SleepingScreen } from './screens/SleepingScreen';
import { KillerNightScreen } from './screens/KillerNightScreen';
import { DoctorNightScreen } from './screens/DoctorNightScreen';
import { PoliceNightScreen } from './screens/PoliceNightScreen';
import { DayAnnouncementScreen } from './screens/DayAnnouncementScreen';
import { DiscussionScreen } from './screens/DiscussionScreen';
import { VotingScreen } from './screens/VotingScreen';
import { GameOverScreen } from './screens/GameOverScreen';

export function App() {
  const [screen, setScreen] = useState<ScreenId>('S01');
  const [roomCode, setRoomCode] = useState('MK7P4');
  const [players, setPlayers] = useState<DemoPlayer[]>(INITIAL_PLAYERS);
  const [isHost, setIsHost] = useState(true);
  const [viewerRole, setViewerRole] = useState<Role>('KILLER');
  const [isDeadSpectator, setIsDeadSpectator] = useState(false);
  const [gameMode, setGameMode] = useState<GameMode>('CLASSIC');
  const [tieBreakRule, setTieBreakRule] = useState<TieBreakRule>('RUNOFF');
  const [tieRound, setTieRound] = useState<'INITIAL' | 'RUNOFF' | 'FULL_REVOTE'>('INITIAL');
  const [dawnSaved, setDawnSaved] = useState(false);
  const [offlineKiller, setOfflineKiller] = useState(true);
  const [winner, setWinner] = useState<Winner>('CITY');
  const [audioTested, setAudioTested] = useState(false);
  const [volume, setVolume] = useState(0.8);
  const [hostMenuOpen, setHostMenuOpen] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [recovery, setRecovery] = useState<RecoveryMode>('NONE');
  const [studioOpen, setStudioOpen] = useState(true);

  const kickPlayer = (id: string) => {
    setPlayers((prev) => prev.filter((p) => p.id !== id));
  };

  const resetMatch = () => {
    setPlayers(INITIAL_PLAYERS);
    setRecovery('NONE');
    setIsPaused(false);
    setTieRound('INITIAL');
    setScreen('S02');
  };

  const renderScreen = () => {
    switch (screen) {
      case 'S01':
        return (
          <LandingScreen
            onJoinRoom={(code) => {
              setRoomCode(code);
              setScreen('S02');
            }}
            onCreateRoom={() => {
              setIsHost(true);
              setScreen('S02');
            }}
          />
        );
      case 'S02':
        return (
          <LobbyScreen
            roomCode={roomCode}
            players={players}
            isHost={isHost}
            gameMode={gameMode}
            onGameModeChange={setGameMode}
            tieBreakRule={tieBreakRule}
            onTieBreakRuleChange={setTieBreakRule}
            audioTested={audioTested}
            onAudioTested={() => setAudioTested(true)}
            volume={volume}
            onKickPlayer={kickPlayer}
            onStartGame={() => setScreen('S03')}
            onOpenHostMenu={() => setHostMenuOpen(true)}
          />
        );
      case 'S03':
        return (
          <RoleRevealScreen
            role={viewerRole}
            fellowKillers={viewerRole === 'KILLER' ? ['Rahul', 'Sam'] : []}
            onConfirmed={() => setScreen('S04')}
          />
        );
      case 'S04':
        return <SleepingScreen />;
      case 'S05':
        return (
          <KillerNightScreen
            key="gate-only"
            players={players}
            skipGate={false}
            offlineTeammate={offlineKiller}
            onPhaseDone={() => setScreen('S07')}
          />
        );
      case 'S06':
        return (
          <KillerNightScreen
            key="killer-direct"
            players={players}
            skipGate={true}
            offlineTeammate={offlineKiller}
            onPhaseDone={() => setScreen('S07')}
          />
        );
      case 'S07':
        return (
          <DoctorNightScreen
            players={players}
            skipGate={true}
            onPhaseDone={() => setScreen('S08')}
          />
        );
      case 'S08':
        return (
          <PoliceNightScreen
            players={players}
            skipGate={true}
            volume={volume}
            onPhaseDone={() => setScreen('S09')}
          />
        );
      case 'S09':
        return (
          <DayAnnouncementScreen
            nightNumber={1}
            victimName={dawnSaved ? null : 'Neha'}
            victimRole="Police"
            victimIsKiller={false}
            gameMode={gameMode}
            isHost={isHost}
            volume={volume}
            onOpenHostMenu={() => setHostMenuOpen(true)}
            onContinue={() => setScreen('S10')}
          />
        );
      case 'S10':
        return (
          <DiscussionScreen
            dayNumber={1}
            players={players.map((p) =>
              p.id === 'p4' && !dawnSaved ? { ...p, isAlive: false } : p
            )}
            isHost={isHost}
            gameMode={gameMode}
            onOpenHostMenu={() => setHostMenuOpen(true)}
            onEndDiscussion={() => setScreen('S11')}
          />
        );
      case 'S11':
        return (
          <VotingScreen
            players={players.map((p) =>
              p.id === 'p4' && !dawnSaved ? { ...p, isAlive: false } : p
            )}
            isHost={isHost}
            isDeadSpectator={isDeadSpectator}
            tieRound={tieRound}
            onOpenHostMenu={() => setHostMenuOpen(true)}
            onVotingDone={() => setScreen('S12')}
          />
        );
      case 'S12':
        return (
          <GameOverScreen
            winner={winner}
            players={players.map((p) =>
              p.id === 'p4'
                ? { ...p, isAlive: false, eliminatedAt: 'Night 1' }
                : p.id === 'p5'
                  ? { ...p, isAlive: false, eliminatedAt: 'Day 1' }
                  : p.id === 'p3'
                    ? { ...p, isAlive: false, eliminatedAt: 'Day 2' }
                    : p
            )}
            isHost={isHost}
            onPlayAgain={resetMatch}
            onOpenHostMenu={() => setHostMenuOpen(true)}
          />
        );
    }
  };

  return (
    <div className="flex min-h-dvh w-full flex-col items-center justify-center bg-[#0c0c0b] lg:flex-row lg:gap-10 lg:px-8 lg:py-6">
      {/* Clean Mobile Frame — matte border, zero neon glow or noise */}
      <div className="relative h-dvh w-full overflow-hidden bg-[#111110] sm:h-[812px] sm:w-[390px] sm:rounded-[32px] sm:border sm:border-[#2c2925]">
        <AnimatePresence mode="wait">
          <motion.div
            key={`${screen}-${recovery}`}
            initial={screen === 'S04' ? { opacity: 1 } : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={screen === 'S04' ? { opacity: 1 } : { opacity: 0 }}
            transition={{ duration: screen === 'S04' ? 0 : 0.14 }}
            className="h-full w-full"
          >
            {renderScreen()}
          </motion.div>
        </AnimatePresence>

        <HostControlsDrawer
          open={hostMenuOpen}
          onClose={() => setHostMenuOpen(false)}
          phase={screen}
          isPaused={isPaused}
          onTogglePause={() => {
            setIsPaused((p) => {
              const next = !p;
              setRecovery(next ? 'HOST_OFFLINE_PAUSE' : 'NONE');
              return next;
            });
          }}
          onEndDiscussion={() => setScreen('S11')}
          onForceAdvance={() => setScreen(screen === 'S03' ? 'S04' : 'S10')}
          players={players}
          onKickPlayer={kickPlayer}
          onRestartLobby={resetMatch}
          onEndGame={() => {
            setWinner('HOST_ENDED');
            setScreen('S12');
          }}
          volume={volume}
          onVolumeChange={setVolume}
        />

        <RecoveryOverlays
          mode={recovery}
          hostName="Aarav"
          isHost={isHost}
          onResumeAudio={() => {
            playTestChime(volume);
            setRecovery('NONE');
          }}
          onResumeFromPause={() => {
            setIsPaused(false);
            setRecovery('NONE');
          }}
          onBackHome={() => {
            setRecovery('NONE');
            setScreen('S01');
          }}
        />
      </div>

      {/* Mobile Demo Toggle */}
      <button
        type="button"
        onClick={() => setStudioOpen((v) => !v)}
        className="tactile-press fixed right-4 bottom-4 z-50 inline-flex cursor-pointer items-center gap-1.5 rounded-[10px] border border-[#38342e] bg-[#1a1917] px-3 py-2 text-[12px] font-semibold text-[#f2ede4] lg:hidden"
      >
        <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} /> Demo
      </button>

      {/* Quiet Editorial Demo Control Panel */}
      <aside
        className={`ledger-scroll max-h-[812px] w-full max-w-[332px] overflow-y-auto rounded-[16px] border border-[#282622] bg-[#141413] p-5 ${
          studioOpen ? 'block' : 'hidden lg:block'
        } max-lg:fixed max-lg:inset-x-4 max-lg:bottom-16 max-lg:z-50 max-lg:max-h-[65vh] max-lg:w-auto max-lg:max-w-none`}
      >
        <div className="mb-4 flex items-baseline justify-between border-b border-[#282622] pb-3">
          <h2 className="font-display text-[28px] leading-none text-[#f2ede4]">
            Demo controls
          </h2>
          <span className="font-mono text-[11px] text-[#a19b91]">{screen}</span>
        </div>

        <p className="mb-2 text-[12px] font-medium text-[#a19b91]">Screens</p>
        <div className="grid grid-cols-2 gap-1.5">
          {SCREEN_DIRECTORY.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setRecovery('NONE');
                setScreen(item.id);
              }}
              className={`tactile-press flex cursor-pointer items-center justify-between rounded-[8px] border px-2.5 py-2 text-left text-[12px] ${
                screen === item.id
                  ? 'border-[#f2ede4] bg-[#f2ede4] font-semibold text-[#111110]'
                  : 'border-[#282622] bg-transparent text-[#d8d2c8] hover:bg-[#1e1d1a]'
              }`}
            >
              <span className="truncate">{item.label}</span>
              <span
                className={`font-mono text-[10px] ${
                  screen === item.id ? 'text-[#524e47]' : 'text-[#6e6a62]'
                }`}
              >
                {item.id}
              </span>
            </button>
          ))}
        </div>

        <div className="mt-5 space-y-2.5 border-t border-[#282622] pt-4 text-[12px]">
          <p className="font-medium text-[#a19b91]">State toggles</p>

          <div className="flex items-center justify-between">
            <span className="text-[#d8d2c8]">View as Host</span>
            <button
              type="button"
              onClick={() => setIsHost((v) => !v)}
              className={`tactile-press cursor-pointer rounded-[6px] border px-2.5 py-1 text-[11px] font-semibold ${
                isHost
                  ? 'border-[#f2ede4] bg-[#f2ede4] text-[#111110]'
                  : 'border-[#33302b] text-[#a19b91]'
              }`}
            >
              {isHost ? 'Host' : 'Player'}
            </button>
          </div>

          {[
            {
              label: 'Role card',
              value: viewerRole,
              onChange: (v: string) => setViewerRole(v as Role),
              options: [
                ['KILLER', 'Killer'],
                ['DOCTOR', 'Doctor'],
                ['POLICE', 'Police'],
                ['VILLAGER', 'Villager'],
              ],
            },
            {
              label: 'Reveal mode',
              value: gameMode,
              onChange: (v: string) => setGameMode(v as GameMode),
              options: [
                ['CLASSIC', 'Classic'],
                ['ROLE_REVEAL', 'Role reveal'],
                ['KILLER_REVEAL', 'Killer reveal'],
              ],
            },
            {
              label: 'Vote round',
              value: tieRound,
              onChange: (v: string) =>
                setTieRound(v as 'INITIAL' | 'RUNOFF' | 'FULL_REVOTE'),
              options: [
                ['INITIAL', 'Round 1'],
                ['RUNOFF', 'Runoff tie'],
                ['FULL_REVOTE', 'Full revote'],
              ],
            },
            {
              label: 'Winner',
              value: winner,
              onChange: (v: string) => setWinner(v as Winner),
              options: [
                ['CITY', 'City wins'],
                ['MAFIA', 'Mafia wins'],
                ['HOST_ENDED', 'Ended by host'],
              ],
            },
          ].map((row) => (
            <div key={row.label} className="flex items-center justify-between">
              <span className="text-[#d8d2c8]">{row.label}</span>
              <select
                value={row.value}
                onChange={(e) => row.onChange(e.target.value)}
                className="rounded-[6px] border border-[#33302b] bg-[#1a1917] px-2 py-1 text-[11px] text-[#f2ede4] outline-none"
              >
                {row.options.map(([val, lbl]) => (
                  <option key={val} value={val}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
          ))}

          <div className="grid grid-cols-3 gap-1.5 pt-1">
            {[
              ['Offline K', offlineKiller, () => setOfflineKiller((v) => !v)],
              ['Dawn saved', dawnSaved, () => setDawnSaved((v) => !v)],
              ['Spectator', isDeadSpectator, () => setIsDeadSpectator((v) => !v)],
            ].map(([lbl, active, toggle]) => (
              <button
                key={lbl as string}
                type="button"
                onClick={toggle as () => void}
                className={`tactile-press cursor-pointer rounded-[8px] border px-2 py-1.5 text-[11px] font-medium ${
                  active
                    ? 'border-[#f2ede4] bg-[#f2ede4] text-[#111110]'
                    : 'border-[#282622] text-[#a19b91]'
                }`}
              >
                {lbl as string}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 space-y-2 border-t border-[#282622] pt-4">
          <p className="text-[12px] font-medium text-[#a19b91]">Overlays</p>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setHostMenuOpen(true)}
              className="tactile-press cursor-pointer rounded-[8px] border border-[#282622] px-2.5 py-2 text-[11px] font-medium text-[#d8d2c8] hover:bg-[#1e1d1a]"
            >
              Host drawer
            </button>
            <button
              type="button"
              onClick={() =>
                setRecovery(recovery === 'HOST_OFFLINE_PAUSE' ? 'NONE' : 'HOST_OFFLINE_PAUSE')
              }
              className="tactile-press cursor-pointer rounded-[8px] border border-[#282622] px-2.5 py-2 text-[11px] font-medium text-[#d8d2c8] hover:bg-[#1e1d1a]"
            >
              Host offline &gt;10s
            </button>
            <button
              type="button"
              onClick={() =>
                setRecovery(recovery === 'AUDIO_BLOCKED' ? 'NONE' : 'AUDIO_BLOCKED')
              }
              className="tactile-press cursor-pointer rounded-[8px] border border-[#282622] px-2.5 py-2 text-[11px] font-medium text-[#d8d2c8] hover:bg-[#1e1d1a]"
            >
              Audio blocked
            </button>
            <button
              type="button"
              onClick={() =>
                setRecovery(recovery === 'SUPERSEDED' ? 'NONE' : 'SUPERSEDED')
              }
              className="tactile-press cursor-pointer rounded-[8px] border border-[#282622] px-2.5 py-2 text-[11px] font-medium text-[#d8d2c8] hover:bg-[#1e1d1a]"
            >
              Duplicate tab
            </button>
            <button
              type="button"
              onClick={() => setRecovery(recovery === 'EXPIRED' ? 'NONE' : 'EXPIRED')}
              className="tactile-press col-span-2 cursor-pointer rounded-[8px] border border-[#282622] px-2.5 py-2 text-[11px] font-medium text-[#d8d2c8] hover:bg-[#1e1d1a]"
            >
              Expired room
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
export default App;
