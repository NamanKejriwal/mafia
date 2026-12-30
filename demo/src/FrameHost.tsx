import { useEffect } from 'react';
import { App } from '../../packages/client/src/App.js';
import { clockSync } from '../../packages/client/src/net/clockSync.js';
import { useGameStore } from '../../packages/client/src/store/useGameStore.js';
import {
  setEventLogger,
  setSimulateNetworkError,
  type DemoEventEntry,
} from './mockSocketClient.js';
import { buildDemoStorePayload, type DemoControls } from './scenarios.js';

interface ApplyStateMessage {
  type: 'DEMO_APPLY_STATE';
  controls: DemoControls;
}

function isApplyStateMessage(data: unknown): data is ApplyStateMessage {
  return (
    typeof data === 'object' &&
    data !== null &&
    'type' in data &&
    (data as { type?: unknown }).type === 'DEMO_APPLY_STATE' &&
    'controls' in data
  );
}

export function FrameHost() {
  useEffect(() => {
    setEventLogger((entry: DemoEventEntry) => {
      window.parent?.postMessage({ type: 'DEMO_EVENT', entry }, window.location.origin);
    });

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!isApplyStateMessage(event.data)) return;
      const { controls } = event.data;
      setSimulateNetworkError(controls.simulateNetworkError);
      clockSync.reset();
      useGameStore.setState(buildDemoStorePayload(controls));
    };

    window.addEventListener('message', onMessage);
    window.parent?.postMessage({ type: 'DEMO_FRAME_READY' }, window.location.origin);

    return () => {
      window.removeEventListener('message', onMessage);
      setEventLogger(null);
    };
  }, []);

  return <App />;
}
