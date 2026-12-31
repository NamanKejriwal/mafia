import { readFileSync } from 'node:fs';
import path from 'node:path';
import { encode } from 'uqr';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { shouldMaskNightScreen } from '../../packages/client/src/appShellState.js';
import { lockBodyScroll } from '../../packages/client/src/components/scrollLock.js';
import {
  computeContainerScrollTop,
  computeVisibleViewportMetrics,
  isKeyboardOpen,
  shouldScrollFocusedInputOnResize,
} from '../../packages/client/src/components/useVisibleViewport.js';

describe('computeVisibleViewportMetrics (RC-1)', () => {
  it('returns null when visualViewport is missing', () => {
    expect(computeVisibleViewportMetrics(null, 844)).toBeNull();
    expect(computeVisibleViewportMetrics(undefined, 844)).toBeNull();
  });

  it('returns null when page is pinch-zoomed', () => {
    expect(
      computeVisibleViewportMetrics({ height: 420, offsetTop: 120, scale: 1.5 }, 844),
    ).toBeNull();
    expect(
      computeVisibleViewportMetrics({ height: 844, offsetTop: 0, scale: 0.9 }, 844),
    ).toBeNull();
  });

  it('computes height, offsetTop, and bottom inset when keyboard shrinks visualViewport', () => {
    expect(
      computeVisibleViewportMetrics({ height: 500, offsetTop: 44, scale: 1 }, 844),
    ).toEqual({
      height: 500,
      offsetTop: 44,
      bottom: 300,
    });
  });

  it('clamps negative offsetTop and bottom to zero', () => {
    expect(
      computeVisibleViewportMetrics({ height: 900, offsetTop: -12, scale: 1.005 }, 844),
    ).toEqual({
      height: 900,
      offsetTop: 0,
      bottom: 0,
    });
  });
});

describe('lockBodyScroll (RC-3)', () => {
  const originalDocument = (globalThis as { document?: unknown }).document;
  let htmlStyle: { overflow: string };
  let bodyStyle: { overflow: string };

  beforeEach(() => {
    htmlStyle = { overflow: 'auto' };
    bodyStyle = { overflow: 'scroll' };
    (globalThis as { document?: unknown }).document = {
      documentElement: { style: htmlStyle },
      body: { style: bodyStyle },
    };
  });

  afterEach(() => {
    if (originalDocument === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = originalDocument;
    }
  });

  it('locks overflow on first call and restores previous values on unlock', () => {
    const unlock = lockBodyScroll();
    expect(htmlStyle.overflow).toBe('hidden');
    expect(bodyStyle.overflow).toBe('hidden');

    unlock();
    expect(htmlStyle.overflow).toBe('auto');
    expect(bodyStyle.overflow).toBe('scroll');
  });

  it('reference-counts nested locks and ignores duplicate unlock calls', () => {
    const unlockA = lockBodyScroll();
    const unlockB = lockBodyScroll();

    unlockA();
    unlockA(); // duplicate call must not decrement past 1
    expect(htmlStyle.overflow).toBe('hidden');
    expect(bodyStyle.overflow).toBe('hidden');

    unlockB();
    expect(htmlStyle.overflow).toBe('auto');
    expect(bodyStyle.overflow).toBe('scroll');
  });
});

describe('shouldMaskNightScreen (RC-4)', () => {
  it('never masks when user is not an active night actor', () => {
    expect(
      shouldMaskNightScreen({
        isActiveNightActor: false,
        documentHidden: true,
        windowBlurred: true,
      }),
    ).toBe(false);
  });

  it('masks active night actor when document is hidden or window loses focus', () => {
    expect(
      shouldMaskNightScreen({
        isActiveNightActor: true,
        documentHidden: true,
        windowBlurred: false,
      }),
    ).toBe(true);
    expect(
      shouldMaskNightScreen({
        isActiveNightActor: true,
        documentHidden: false,
        windowBlurred: true,
      }),
    ).toBe(true);
  });

  it('does not mask active night actor when visible and focused', () => {
    expect(
      shouldMaskNightScreen({
        isActiveNightActor: true,
        documentHidden: false,
        windowBlurred: false,
      }),
    ).toBe(false);
  });

  it('masks synchronously on first frame when document.hidden is already true before state sync', () => {
    const nightDocumentHidden = false;
    const liveDocumentHidden = true;
    expect(
      shouldMaskNightScreen({
        isActiveNightActor: true,
        documentHidden: nightDocumentHidden || liveDocumentHidden,
        windowBlurred: false,
      }),
    ).toBe(true);
  });

  it('recovers from a stale blur once pointer interaction clears blur on a visible document', () => {
    let nightWindowBlurred = true;
    const documentHidden = false;
    expect(
      shouldMaskNightScreen({
        isActiveNightActor: true,
        documentHidden,
        windowBlurred: nightWindowBlurred,
      }),
    ).toBe(true);

    if (!documentHidden) {
      nightWindowBlurred = false;
    }

    expect(
      shouldMaskNightScreen({
        isActiveNightActor: true,
        documentHidden,
        windowBlurred: nightWindowBlurred,
      }),
    ).toBe(false);
  });
});

describe('isKeyboardOpen (keyboard spacing)', () => {
  it('returns false when metrics are null or bottom inset is small', () => {
    expect(isKeyboardOpen(null)).toBe(false);
    expect(isKeyboardOpen({ height: 844, offsetTop: 0, bottom: 0 })).toBe(false);
    expect(isKeyboardOpen({ height: 760, offsetTop: 0, bottom: 84 })).toBe(false);
    expect(isKeyboardOpen({ height: 744, offsetTop: 0, bottom: 100 })).toBe(false);
  });

  it('returns true when bottom inset exceeds 100px', () => {
    expect(isKeyboardOpen({ height: 500, offsetTop: 44, bottom: 300 })).toBe(true);
    expect(isKeyboardOpen({ height: 743, offsetTop: 0, bottom: 101 })).toBe(true);
  });
});

describe('shouldScrollFocusedInputOnResize (keyboard shrink)', () => {
  it('returns false on initial measurement, minor jitter, or viewport growth', () => {
    expect(shouldScrollFocusedInputOnResize(null, 500)).toBe(false);
    expect(shouldScrollFocusedInputOnResize(844, 800)).toBe(false);
    expect(shouldScrollFocusedInputOnResize(844, 794)).toBe(false);
    expect(shouldScrollFocusedInputOnResize(500, 844)).toBe(false);
  });

  it('returns true when viewport shrinks by more than 50px', () => {
    expect(shouldScrollFocusedInputOnResize(844, 500)).toBe(true);
    expect(shouldScrollFocusedInputOnResize(844, 793)).toBe(true);
  });
});

describe('computeContainerScrollTop (container-only scroll)', () => {
  const clientRoot = path.resolve(process.cwd(), 'packages/client/src');

  it('returns null when focused field is already visible within safe padding', () => {
    expect(
      computeContainerScrollTop({
        containerScrollTop: 20,
        containerTop: 100,
        containerHeight: 300,
        fieldTop: 180,
        fieldHeight: 48,
      }),
    ).toBeNull();
  });

  it('scrolls down to center a field clipped below the container bottom', () => {
    expect(
      computeContainerScrollTop({
        containerScrollTop: 100,
        containerTop: 100,
        containerHeight: 200,
        fieldTop: 270,
        fieldHeight: 48,
      }),
    ).toBe(194);
  });

  it('scrolls up and clamps at 0 for a field clipped above the container top', () => {
    expect(
      computeContainerScrollTop({
        containerScrollTop: 10,
        containerTop: 100,
        containerHeight: 200,
        fieldTop: 90,
        fieldHeight: 48,
      }),
    ).toBe(0);
  });

  it('does not call scrollIntoView in useVisibleViewport', () => {
    const src = readFileSync(path.join(clientRoot, 'components/useVisibleViewport.ts'), 'utf8');
    expect(src).not.toContain('scrollIntoView(');
    expect(src).toContain('computeContainerScrollTop');
  });
});

describe('QR code encoding & structural regressions', () => {
  const clientRoot = path.resolve(process.cwd(), 'packages/client/src');

  it('encodes room invite URL into a valid square QR matrix', () => {
    const qr = encode('https://mafia-mamalog.up.railway.app/?room=ABCDE', {
      ecc: 'M',
      border: 2,
    });
    expect(qr.size).toBeGreaterThan(20);
    expect(qr.data.length).toBe(qr.size);
    expect(qr.data.every((row) => row.length === qr.size)).toBe(true);
    const darkModules = qr.data.flat().filter(Boolean).length;
    expect(darkModules).toBeGreaterThan(0);
    expect(darkModules).toBeLessThan(qr.size * qr.size);
  });

  it('uses preventScroll focus, deferred drag transition, scrollable body, and separated footer in BottomSheet', () => {
    const src = readFileSync(path.join(clientRoot, 'components/BottomSheet.tsx'), 'utf8');
    expect(src).toContain('.focus({ preventScroll: true })');
    expect(src).toContain('hasDragged');
    expect(src).toContain('min-h-0 flex-1 overflow-y-auto overscroll-contain');
    expect(src).toContain('[scroll-padding-block:16px]');
    expect(src).toContain('sheet-footer safe-bottom shrink-0');
  });

  it('portals RoomQrCode modal to document.body and clears GSAP props in LobbyScreen', () => {
    const qrSrc = readFileSync(path.join(clientRoot, 'components/RoomQrCode.tsx'), 'utf8');
    const lobbySrc = readFileSync(path.join(clientRoot, 'screens/LobbyScreen.tsx'), 'utf8');
    const cssSrc = readFileSync(path.join(clientRoot, 'index.css'), 'utf8');

    expect(qrSrc).toContain('createPortal(');
    expect(qrSrc).toContain('document.body');
    expect(qrSrc).toContain('#f4efe4');
    expect(qrSrc).toContain('#12110f');

    expect(lobbySrc).toContain("clearProps: 'transform,clipPath'");
    expect(lobbySrc).toContain('Customize rules');
    expect(lobbySrc).toContain('Fix rules');
    expect(lobbySrc).toContain('title="Game setup"');
    expect(lobbySrc).not.toContain('Audio mode and speaker volume live in Host controls.');

    expect(cssSrc).toContain('html[data-keyboard-open="true"] .sheet-footer.safe-bottom');
  });
});
