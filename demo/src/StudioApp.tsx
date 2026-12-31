import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { GameMode, Role, TieBreakRule, Winner } from '@mafia/shared';
import type { ConnectionState } from '../../packages/client/src/store/useGameStore.js';
import type { DemoEventEntry } from './mockSocketClient.js';
import {
  DEFAULT_DEMO_CONTROLS,
  DEMO_SCREENS,
  type DemoControls,
  type DemoScreenGroup,
} from './scenarios.js';

const VIEWPORTS = [
  { id: 'android', label: '360×640', width: 360, height: 640 },
  { id: 'iphone', label: '390×844', width: 390, height: 844 },
  { id: 'keyboard', label: '360×420 (KB)', width: 360, height: 420 },
  { id: 'large', label: '430×932', width: 430, height: 932 },
] as const;

const GROUPS: readonly DemoScreenGroup[] = ['Setup', 'Night', 'Day & Vote', 'Spectator & End'];

function Chip({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`min-h-[34px] cursor-pointer rounded-[6px] border px-2.5 text-[12px] font-medium transition-colors ${
        active
          ? 'border-ochre bg-ochre text-canvas'
          : 'border-edge bg-canvas text-stone hover:text-bone'
      }`}
    >
      {label}
    </button>
  );
}

function OptionRow<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{ id: T; label: string }>;
  onChange: (next: T) => void;
}) {
  return (
    <div className="space-y-1.5">
      <p className="text-[11px] font-semibold tracking-[0.04em] text-dim uppercase">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {options.map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={`min-h-[32px] cursor-pointer rounded-[6px] border px-2.5 text-[12px] font-medium transition-colors ${
              value === opt.id
                ? 'border-bone bg-bone text-canvas'
                : 'border-edge bg-canvas text-stone hover:text-bone'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={checked}
      onClick={() => onChange(!checked)}
      className={`flex min-h-[34px] w-full cursor-pointer items-center justify-between rounded-[6px] border px-2.5 text-[12px] font-medium transition-colors ${
        checked
          ? 'border-ochre bg-hover text-bone'
          : 'border-edge bg-canvas text-stone hover:text-bone'
      }`}
    >
      <span>{label}</span>
      <span className={checked ? 'text-ochre' : 'text-dim'}>{checked ? 'On' : 'Off'}</span>
    </button>
  );
}

export function StudioApp() {
  const [controls, setControls] = useState<DemoControls>(DEFAULT_DEMO_CONTROLS);
  const [viewportId, setViewportId] = useState<(typeof VIEWPORTS)[number]['id']>('iphone');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [events, setEvents] = useState<DemoEventEntry[]>([]);
  const [resetKey, setResetKey] = useState(0);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const frameReadyRef = useRef(false);

  const postControls = useCallback((next: DemoControls) => {
    const win = iframeRef.current?.contentWindow;
    if (!win || !frameReadyRef.current) return;
    win.postMessage({ type: 'DEMO_APPLY_STATE', controls: next }, window.location.origin);
  }, []);

  const update = useCallback(
    (patch: Partial<DemoControls>) => {
      setControls((prev) => {
        const next = { ...prev, ...patch };
        postControls(next);
        return next;
      });
    },
    [postControls],
  );

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as { type?: string; entry?: DemoEventEntry } | null;
      if (data?.type === 'DEMO_FRAME_READY') {
        frameReadyRef.current = true;
        postControls(controls);
      } else if (data?.type === 'DEMO_EVENT' && data.entry) {
        const entry = data.entry;
        setEvents((prev) => [entry, ...prev].slice(0, 40));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [controls, postControls]);

  const currentIdx = DEMO_SCREENS.findIndex((s) => s.id === controls.screen);
  const goPrev = useCallback(() => {
    const prevIdx = (currentIdx - 1 + DEMO_SCREENS.length) % DEMO_SCREENS.length;
    update({ screen: DEMO_SCREENS[prevIdx]!.id });
  }, [currentIdx, update]);
  const goNext = useCallback(() => {
    const nextIdx = (currentIdx + 1) % DEMO_SCREENS.length;
    update({ screen: DEMO_SCREENS[nextIdx]!.id });
  }, [currentIdx, update]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.key === 'ArrowLeft') goPrev();
      if (e.key === 'ArrowRight') goNext();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goPrev, goNext]);

  const viewport = VIEWPORTS.find((v) => v.id === viewportId) ?? VIEWPORTS[1];
  const resetScenario = () => {
    frameReadyRef.current = false;
    setResetKey((k) => k + 1);
  };

  return (
    <div className="flex min-h-dvh flex-col bg-[#0c0c0b] text-bone lg:flex-row">
      {/* Sidebar (collapsible for centered preview) */}
      {sidebarOpen && (
      <aside className="ledger-scroll flex w-full shrink-0 flex-col gap-5 border-b border-hairline bg-canvas p-4 lg:h-dvh lg:w-[290px] lg:overflow-y-auto lg:border-r lg:border-b-0">
        <div className="flex items-center justify-between border-b border-hairline pb-3">
          <div>
            <h1 className="font-display text-[26px] leading-none text-bone">MAFIA</h1>
            <p className="mt-1 text-[11px] text-stone">UI Testbench · Live client screens</p>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Previous screen"
              onClick={goPrev}
              className="flex min-h-[38px] min-w-[38px] cursor-pointer items-center justify-center rounded-[6px] border border-edge text-bone hover:bg-surface"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Next screen"
              onClick={goNext}
              className="flex min-h-[38px] min-w-[38px] cursor-pointer items-center justify-center rounded-[6px] border border-edge text-bone hover:bg-surface"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Screen Directory */}
        <section className="space-y-3">
          {GROUPS.map((group) => (
            <div key={group}>
              <p className="mb-1.5 text-[11px] font-semibold tracking-[0.04em] text-dim uppercase">
                {group}
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {DEMO_SCREENS.filter((s) => s.group === group).map((item) => (
                  <Chip
                    key={item.id}
                    label={item.label}
                    active={controls.screen === item.id}
                    onClick={() => update({ screen: item.id })}
                  />
                ))}
              </div>
            </div>
          ))}
        </section>

        {/* Active Screen Context */}
        <section className="space-y-3 border-t border-hairline pt-4">
          <p className="text-[12px] font-semibold text-bone">Scenario Controls</p>

          <Toggle
            label="Viewing as Host"
            checked={controls.isHost}
            onChange={(isHost) => update({ isHost })}
          />

          <OptionRow<Role>
            label="Viewer Role"
            value={controls.viewerRole}
            options={[
              { id: 'KILLER', label: 'Killer' },
              { id: 'DOCTOR', label: 'Doctor' },
              { id: 'POLICE', label: 'Police' },
              { id: 'VILLAGER', label: 'Villager' },
              { id: 'JESTER', label: 'Jester' },
            ]}
            onChange={(viewerRole) => update({ viewerRole })}
          />

          <OptionRow<GameMode>
            label="Game Mode"
            value={controls.gameMode}
            options={[
              { id: 'CLASSIC', label: 'Classic' },
              { id: 'MASKED', label: 'Masked' },
            ]}
            onChange={(gameMode) => update({ gameMode })}
          />

          <OptionRow<TieBreakRule>
            label="Tie Rule"
            value={controls.tieBreakRule}
            options={[
              { id: 'RUNOFF', label: 'Runoff' },
              { id: 'FULL_REVOTE', label: 'Full revote' },
            ]}
            onChange={(tieBreakRule) => update({ tieBreakRule })}
          />

          {controls.screen === 'LOBBY' && (
            <OptionRow
              label="Lobby State"
              value={controls.lobbyVariant}
              options={[
                { id: 'ready', label: 'All ready' },
                { id: 'waiting', label: 'Waiting' },
                { id: 'too_few', label: '< 4 players' },
                { id: 'invalid_roles', label: 'Invalid roles' },
              ]}
              onChange={(lobbyVariant) => update({ lobbyVariant })}
            />
          )}

          {controls.screen === 'ROLE_REVEAL' && (
            <>
              <Toggle
                label="Solo Killer (1 Killer game)"
                checked={controls.soloKiller}
                onChange={(soloKiller) => update({ soloKiller })}
              />
              <Toggle
                label="Role already confirmed"
                checked={controls.roleConfirmed}
                onChange={(roleConfirmed) => update({ roleConfirmed })}
              />
            </>
          )}

          {(controls.screen === 'KILLER_PICK' || controls.screen === 'KILLER_CONFIRM') && (
            <>
              <Toggle
                label="Solo Killer (no teammate)"
                checked={controls.soloKiller}
                onChange={(soloKiller) => update({ soloKiller })}
              />
              <Toggle
                label="Teammate offline"
                checked={controls.offlineKiller}
                onChange={(offlineKiller) => update({ offlineKiller })}
              />
              {controls.screen === 'KILLER_CONFIRM' && (
                <Toggle
                  label="All Killers confirmed"
                  checked={controls.killerConfirmed}
                  onChange={(killerConfirmed) => update({ killerConfirmed })}
                />
              )}
            </>
          )}

          {controls.screen === 'DOCTOR_NIGHT' && (
            <Toggle
              label="Save already submitted"
              checked={controls.doctorConfirmed}
              onChange={(doctorConfirmed) => update({ doctorConfirmed })}
            />
          )}

          {controls.screen === 'POLICE_NIGHT' && (
            <OptionRow
              label="Police State"
              value={controls.policeVariant}
              options={[
                { id: 'picking', label: 'Picking' },
                { id: 'result_killer', label: 'Result: Killer' },
                { id: 'result_clear', label: 'Result: Clear' },
              ]}
              onChange={(policeVariant) => update({ policeVariant })}
            />
          )}

          {controls.screen === 'DAY_ANNOUNCEMENT' && (
            <OptionRow
              label="Night Outcome"
              value={controls.dawnOutcome}
              options={[
                { id: 'killed', label: 'Player killed' },
                { id: 'nobody', label: 'Nobody died' },
              ]}
              onChange={(dawnOutcome) => update({ dawnOutcome })}
            />
          )}

          {controls.screen === 'DISCUSSION' && (
            <Toggle
              label="Eliminated spectator"
              checked={controls.discussionSpectator}
              onChange={(discussionSpectator) => update({ discussionSpectator })}
            />
          )}

          {controls.screen === 'VOTING' && (
            <OptionRow
              label="Voting State"
              value={controls.votingVariant}
              options={[
                { id: 'initial', label: 'Initial' },
                { id: 'runoff', label: 'Runoff' },
                { id: 'full_revote', label: 'Full revote' },
                { id: 'locked', label: 'Locked' },
                { id: 'spectator', label: 'Spectator' },
              ]}
              onChange={(votingVariant) => update({ votingVariant })}
            />
          )}

          {controls.screen === 'VOTE_RESULT' && (
            <OptionRow
              label="Vote Outcome"
              value={controls.voteResultVariant}
              options={[
                { id: 'caught', label: 'Killer caught' },
                { id: 'hidden', label: 'Classic hidden' },
                { id: 'masked', label: 'Masked' },
                { id: 'skip', label: 'Skip won' },
                { id: 'double_tie', label: 'Double tie' },
                { id: 'no_votes', label: 'No votes' },
              ]}
              onChange={(voteResultVariant) => update({ voteResultVariant })}
            />
          )}

          {controls.screen === 'SPECTATOR' && (
            <>
              <OptionRow
                label="Elimination Cause"
                value={controls.spectatorCause}
                options={[
                  { id: 'candle', label: 'Night kill' },
                  { id: 'ballot', label: 'Voted out' },
                  { id: 'caught', label: 'Killer caught' },
                  { id: 'masked', label: 'Masked' },
                ]}
                onChange={(spectatorCause) => update({ spectatorCause })}
              />
              <OptionRow
                label="Current Phase"
                value={controls.spectatorPhaseKind}
                options={[
                  { id: 'DAY', label: 'Day' },
                  { id: 'NIGHT', label: 'Night' },
                ]}
                onChange={(spectatorPhaseKind) => update({ spectatorPhaseKind })}
              />
            </>
          )}

          {controls.screen === 'GAME_OVER' && (
            <OptionRow<Winner>
              label="Winner"
              value={controls.winner}
              options={[
                { id: 'CITY', label: 'City' },
                { id: 'MAFIA', label: 'Mafia' },
                { id: 'JESTER', label: 'Jester' },
                { id: 'HOST_ENDED', label: 'Host ended' },
              ]}
              onChange={(winner) => update({ winner })}
            />
          )}
        </section>

        {/* Global App-Shell & Recovery Controls */}
        <section className="space-y-3 border-t border-hairline pt-4">
          <p className="text-[12px] font-semibold text-bone">App Shell & Recovery</p>
          <OptionRow
            label="Pause Overlay"
            value={controls.pauseMode}
            options={[
              { id: 'none', label: 'None' },
              { id: 'manual', label: 'Manual' },
              { id: 'host_disconnect', label: 'Host DC' },
            ]}
            onChange={(pauseMode) => update({ pauseMode })}
          />
          <OptionRow<ConnectionState>
            label="Connection Badge"
            value={controls.connectionState}
            options={[
              { id: 'connected', label: 'Connected' },
              { id: 'connecting', label: 'Connecting' },
              { id: 'reconnecting', label: 'Reconnecting' },
              { id: 'offline', label: 'Offline' },
            ]}
            onChange={(connectionState) => update({ connectionState })}
          />
          <OptionRow
            label="Terminal Overlay"
            value={controls.terminalOverlay}
            options={[
              { id: 'none', label: 'None' },
              { id: 'superseded', label: 'Other tab' },
              { id: 'session_expired', label: 'Closed' },
            ]}
            onChange={(terminalOverlay) => update({ terminalOverlay })}
          />
          <Toggle
            label="Audio blocked banner (Host)"
            checked={controls.audioBlocked}
            onChange={(audioBlocked) => update({ audioBlocked })}
          />
          <Toggle
            label="Action error banner"
            checked={controls.actionError}
            onChange={(actionError) => update({ actionError })}
          />
          <Toggle
            label="Simulate network failure"
            checked={controls.simulateNetworkError}
            onChange={(simulateNetworkError) => update({ simulateNetworkError })}
          />
        </section>

        {/* Emitted Events Log */}
        <section className="space-y-2 border-t border-hairline pt-4">
          <div className="flex items-center justify-between">
            <p className="text-[12px] font-semibold text-bone">
              Emitted Events ({events.length})
            </p>
            <button
              type="button"
              onClick={() => setEvents([])}
              className="inline-flex min-h-[30px] cursor-pointer items-center gap-1 rounded-[6px] border border-edge px-2 text-[11px] text-stone hover:text-bone"
            >
              <Trash2 className="h-3 w-3" />
              Clear
            </button>
          </div>
          <div className="max-h-[180px] space-y-1.5 overflow-y-auto">
            {events.length === 0 ? (
              <p className="text-[11px] text-dim">
                Interact with the phone screen to inspect emitted socket events.
              </p>
            ) : (
              events.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-[6px] border border-hairline bg-surface px-2.5 py-1.5 font-mono text-[11px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={ev.ok ? 'text-success-ink' : 'text-danger-ink'}>
                      {ev.event}
                    </span>
                    <span className="text-dim">{ev.time}</span>
                  </div>
                  <pre className="mt-0.5 truncate text-[10px] text-stone">
                    {JSON.stringify(ev.payload)}
                  </pre>
                </div>
              ))
            )}
          </div>
        </section>
      </aside>
      )}

      {/* Main Stage — always centered */}
      <main className="flex min-h-dvh min-w-0 flex-1 flex-col items-center justify-center gap-3 p-4 lg:h-dvh lg:overflow-auto lg:p-6">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[6px] border border-edge bg-surface px-3 text-[12px] font-medium text-bone hover:bg-hover"
          >
            {sidebarOpen ? <PanelLeftClose className="h-3.5 w-3.5" /> : <PanelLeftOpen className="h-3.5 w-3.5" />}
            {sidebarOpen ? 'Hide controls' : 'Controls'}
          </button>
          {VIEWPORTS.map((vp) => (
            <button
              key={vp.id}
              type="button"
              onClick={() => setViewportId(vp.id)}
              className={`min-h-[36px] cursor-pointer rounded-[6px] border px-3 text-[12px] font-medium transition-colors ${
                viewportId === vp.id
                  ? 'border-ochre bg-ochre text-canvas'
                  : 'border-edge bg-surface text-stone hover:text-bone'
              }`}
            >
              {vp.label}
            </button>
          ))}
          <button
            type="button"
            onClick={resetScenario}
            className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[6px] border border-edge bg-surface px-3 text-[12px] font-medium text-bone hover:bg-hover"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        </div>

        <div
          className="overflow-hidden rounded-[28px] border-[6px] border-[#29261f] bg-canvas shadow-2xl"
          style={{ width: viewport.width + 12, height: viewport.height + 12 }}
        >
          <iframe
            key={resetKey}
            ref={iframeRef}
            title="MAFIA live screen preview"
            src="?frame=1"
            className="block border-0 bg-canvas"
            style={{ width: viewport.width, height: viewport.height }}
          />
        </div>
      </main>
    </div>
  );
}
