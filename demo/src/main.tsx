import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { FrameHost } from './FrameHost.js';
import { StudioApp } from './StudioApp.js';
import './demo.css';

const isFrame = new URLSearchParams(window.location.search).has('frame');

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

createRoot(rootEl).render(
  <StrictMode>
    {isFrame ? <FrameHost /> : <StudioApp />}
  </StrictMode>,
);
