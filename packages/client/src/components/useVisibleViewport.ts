import { useEffect, useRef } from 'react';

/** Fit the game to the visible viewport when the keyboard resizes it. */
export function useVisibleViewport() {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const root = ref.current;
    const viewport = window.visualViewport;
    if (!root) return;

    let frame = 0;
    const synchronize = () => {
      if (viewport && viewport.scale === 1) {
        root.style.setProperty('--visible-height', viewport.height + 'px');
      } else {
        root.style.removeProperty('--visible-height');
      }

      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const field = document.activeElement;
        if (field instanceof HTMLElement && root.contains(field) &&
            field.hasAttribute('data-keep-input-visible')) {
          field.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
      });
    };

    synchronize();
    root.addEventListener('focusin', synchronize);
    window.addEventListener('resize', synchronize);
    viewport?.addEventListener('resize', synchronize);
    return () => {
      cancelAnimationFrame(frame);
      root.removeEventListener('focusin', synchronize);
      window.removeEventListener('resize', synchronize);
      viewport?.removeEventListener('resize', synchronize);
      root.style.removeProperty('--visible-height');
    };
  }, []);

  return ref;
}
