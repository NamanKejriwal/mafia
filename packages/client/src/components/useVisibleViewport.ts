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
      if (viewport && Math.abs(viewport.scale - 1) < 0.01) {
        const offsetTop = Math.max(0, viewport.offsetTop);
        const visibleBottom = Math.max(0, window.innerHeight - offsetTop - viewport.height);
        root.style.setProperty('--visible-height', viewport.height + 'px');
        root.style.setProperty('--visible-offset-top', offsetTop + 'px');
        root.style.setProperty('--visible-bottom', visibleBottom + 'px');
      } else {
        root.style.removeProperty('--visible-height');
        root.style.removeProperty('--visible-offset-top');
        root.style.removeProperty('--visible-bottom');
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
    viewport?.addEventListener('scroll', synchronize);
    return () => {
      cancelAnimationFrame(frame);
      root.removeEventListener('focusin', synchronize);
      window.removeEventListener('resize', synchronize);
      viewport?.removeEventListener('resize', synchronize);
      viewport?.removeEventListener('scroll', synchronize);
      root.style.removeProperty('--visible-height');
      root.style.removeProperty('--visible-offset-top');
      root.style.removeProperty('--visible-bottom');
    };
  }, []);

  return ref;
}
