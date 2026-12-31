import { useEffect, useRef } from 'react';

export interface VisualViewportLike {
  height: number;
  offsetTop: number;
  scale: number;
}

export interface VisibleViewportMetrics {
  height: number;
  offsetTop: number;
  bottom: number;
}

/** Compute CSS visual-viewport bounds when not pinch-zoomed. */
export function computeVisibleViewportMetrics(
  viewport: VisualViewportLike | null | undefined,
  innerHeight: number,
): VisibleViewportMetrics | null {
  if (!viewport || Math.abs(viewport.scale - 1) >= 0.01) {
    return null;
  }
  const offsetTop = Math.max(0, viewport.offsetTop);
  const height = Math.max(0, viewport.height);
  const bottom = Math.max(0, innerHeight - offsetTop - height);
  return { height, offsetTop, bottom };
}

/** Determine whether the virtual keyboard is likely open from visual-viewport inset. */
export function isKeyboardOpen(metrics: VisibleViewportMetrics | null): boolean {
  return Boolean(metrics && metrics.bottom > 100);
}

/** Determine whether a visual-viewport resize shrank enough to re-center a focused input. */
export function shouldScrollFocusedInputOnResize(
  prevHeight: number | null,
  nextHeight: number,
): boolean {
  return prevHeight !== null && nextHeight < prevHeight - 50;
}

export interface ContainerScrollParams {
  containerScrollTop: number;
  containerTop: number;
  containerHeight: number;
  fieldTop: number;
  fieldHeight: number;
  padding?: number;
}

/**
 * Compute the scrollTop needed to center a focused field inside its scroll container
 * without scrolling the document window or visual viewport. Returns null if already visible.
 */
export function computeContainerScrollTop({
  containerScrollTop,
  containerTop,
  containerHeight,
  fieldTop,
  fieldHeight,
  padding = 16,
}: ContainerScrollParams): number | null {
  const safeTop = containerTop + padding;
  const safeBottom = containerTop + containerHeight - padding;
  const fieldBottom = fieldTop + fieldHeight;
  if (fieldTop >= safeTop && fieldBottom <= safeBottom) {
    return null;
  }
  const fieldCenterOffset = fieldTop - containerTop + fieldHeight / 2;
  const targetScrollTop = containerScrollTop + fieldCenterOffset - containerHeight / 2;
  return Math.max(0, targetScrollTop);
}

function findScrollableAncestor(field: HTMLElement, boundary: HTMLElement): HTMLElement | null {
  let current = field.parentElement;
  while (current && current !== boundary) {
    const style = window.getComputedStyle(current);
    const isScrollableY = style.overflowY === 'auto' || style.overflowY === 'scroll';
    if (isScrollableY && current.scrollHeight > current.clientHeight + 1) {
      return current;
    }
    current = current.parentElement;
  }
  return null;
}

/** Fit the game shell to the visible viewport when the keyboard resizes it. */
export function useVisibleViewport() {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const root = ref.current;
    const docEl = document.documentElement;
    const docStyle = docEl.style;
    const viewport = window.visualViewport;
    if (!root) return;

    let frame = 0;
    let prevHeight: number | null = null;

    const clearVars = () => {
      docStyle.removeProperty('--visible-height');
      docStyle.removeProperty('--visible-offset-top');
      docStyle.removeProperty('--visible-bottom');
      docEl.removeAttribute('data-keyboard-open');
    };

    const scrollFocusedInputIntoView = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const field = document.activeElement;
        if (
          !(field instanceof HTMLElement) ||
          !root.contains(field) ||
          !field.hasAttribute('data-keep-input-visible')
        ) {
          return;
        }
        const container = findScrollableAncestor(field, root);
        if (!container) {
          return;
        }
        const cRect = container.getBoundingClientRect();
        const fRect = field.getBoundingClientRect();
        const nextScrollTop = computeContainerScrollTop({
          containerScrollTop: container.scrollTop,
          containerTop: cRect.top,
          containerHeight: cRect.height,
          fieldTop: fRect.top,
          fieldHeight: fRect.height,
        });
        if (nextScrollTop !== null) {
          container.scrollTop = nextScrollTop;
        }
      });
    };

    const synchronize = (fromResize: boolean) => {
      const metrics = computeVisibleViewportMetrics(viewport, window.innerHeight);
      if (metrics) {
        docStyle.setProperty('--visible-height', `${metrics.height}px`);
        docStyle.setProperty('--visible-offset-top', `${metrics.offsetTop}px`);
        docStyle.setProperty('--visible-bottom', `${metrics.bottom}px`);
        if (isKeyboardOpen(metrics)) {
          docEl.setAttribute('data-keyboard-open', 'true');
        } else {
          docEl.removeAttribute('data-keyboard-open');
        }
        if (fromResize && shouldScrollFocusedInputOnResize(prevHeight, metrics.height)) {
          scrollFocusedInputIntoView();
        }
        prevHeight = metrics.height;
      } else {
        prevHeight = null;
        clearVars();
      }
    };

    const handleResize = () => synchronize(true);
    const synchronizePositionOnly = () => synchronize(false);

    const handleFocusIn = () => {
      synchronize(false);
      scrollFocusedInputIntoView();
    };

    synchronize(false);
    root.addEventListener('focusin', handleFocusIn);
    window.addEventListener('resize', handleResize);
    viewport?.addEventListener('resize', handleResize);
    viewport?.addEventListener('scroll', synchronizePositionOnly);
    return () => {
      cancelAnimationFrame(frame);
      root.removeEventListener('focusin', handleFocusIn);
      window.removeEventListener('resize', handleResize);
      viewport?.removeEventListener('resize', handleResize);
      viewport?.removeEventListener('scroll', synchronizePositionOnly);
      clearVars();
    };
  }, []);

  return ref;
}
