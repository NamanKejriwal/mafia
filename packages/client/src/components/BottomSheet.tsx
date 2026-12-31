import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { lockBodyScroll } from './scrollLock.js';

export interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  ariaLabel: string;
  title?: string;
  subtitle?: string;
  closeLabel?: string;
  closeDisabled?: boolean;
  headerSlot?: ReactNode;
  footer?: ReactNode;
  maxHeightClass?: string;
  /** Fires immediately when a pointer drag begins (used by RolePeekDrawer to snap role shut in 0ms). */
  onDragStart?: () => void;
  /** Optional custom content class for body scroll container. */
  bodyClassName?: string;
  children: ReactNode;
}

const DISMISS_DISTANCE_PX = 90;
const DISMISS_VELOCITY_PX_PER_MS = 0.5;
const RUBBER_BAND_FACTOR = 0.2;
const FOCUSABLE_SELECTOR =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/**
 * Shared mobile bottom sheet with:
 * - Concentric rounded-t-[24px] surface and svh-safe height
 * - Real pointer swipe-to-dismiss with upward rubber-band resistance
 * - Escape key dismissal
 * - Predictive back (history.pushState / popstate) without interfering with ?room= params
 */
export function BottomSheet({
  open,
  onClose,
  ariaLabel,
  title,
  subtitle,
  closeLabel = 'Close',
  closeDisabled = false,
  headerSlot,
  footer,
  maxHeightClass = 'max-h-[min(88svh,calc(var(--visible-height,100svh)-env(safe-area-inset-top,0px)-16px))]',
  onDragStart,
  bodyClassName = '',
  children,
}: BottomSheetProps) {
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [hasDragged, setHasDragged] = useState(false);

  const sheetRef = useRef<HTMLDivElement>(null);
  const previousActiveRef = useRef<HTMLElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startY: number;
    startTime: number;
    lastY: number;
    lastTime: number;
  } | null>(null);
  const historyPushedRef = useRef(false);
  const closedViaPopstateRef = useRef(false);
  const onCloseRef = useRef(onClose);
  const closeDisabledRef = useRef(closeDisabled);

  onCloseRef.current = onClose;
  closeDisabledRef.current = closeDisabled;

  // Reset drag offset whenever sheet closes
  useEffect(() => {
    if (!open) {
      setDragY(0);
      setIsDragging(false);
      setHasDragged(false);
      dragStateRef.current = null;
    }
  }, [open]);

  // Lock background document scrolling while sheet is open
  useEffect(() => {
    if (!open) return undefined;
    return lockBodyScroll();
  }, [open]);

  // Capture/restore focus and trap Tab / Shift+Tab inside the open sheet
  useEffect(() => {
    if (!open) return undefined;
    const sheet = sheetRef.current;
    previousActiveRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (sheet && !sheet.contains(document.activeElement)) {
      const firstFocusable = sheet.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
      (firstFocusable ?? sheet).focus({ preventScroll: true });
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!closeDisabledRef.current) {
          e.preventDefault();
          onCloseRef.current();
        }
        return;
      }
      if (e.key !== 'Tab' || !sheet) return;
      const focusables = [...sheet.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
      if (focusables.length === 0) {
        e.preventDefault();
        sheet.focus();
        return;
      }
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey) {
        if (!active || !sheet.contains(active) || active === first) {
          e.preventDefault();
          last.focus();
        }
      } else if (!active || !sheet.contains(active) || active === last) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      const prev = previousActiveRef.current;
      previousActiveRef.current = null;
      if (prev?.isConnected) {
        prev.focus({ preventScroll: true });
      }
    };
  }, [open]);

  // Predictive back: push a transient history entry so phone back-swipe closes the sheet
  useEffect(() => {
    if (!open || typeof window === 'undefined' || !window.history?.pushState) return undefined;

    const sheetToken = `sheet-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    closedViaPopstateRef.current = false;
    try {
      const currentState =
        typeof window.history.state === 'object' && window.history.state !== null
          ? window.history.state
          : {};
      window.history.pushState({ ...currentState, __mafiaSheet: sheetToken }, '');
      historyPushedRef.current = true;
    } catch {
      historyPushedRef.current = false;
      return undefined;
    }

    const onPopState = () => {
      if (!historyPushedRef.current) return;
      historyPushedRef.current = false;
      closedViaPopstateRef.current = true;
      if (!closeDisabledRef.current) {
        onCloseRef.current();
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      if (historyPushedRef.current && !closedViaPopstateRef.current) {
        const state = window.history.state as { __mafiaSheet?: string } | null;
        historyPushedRef.current = false;
        if (state?.__mafiaSheet === sheetToken) {
          try {
            window.history.back();
          } catch {
            // Ignore restricted history back calls
          }
        }
      }
    };
  }, [open]);

  if (!open) {
    return null;
  }

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary || closeDisabled) return;
    // Allow interactive buttons inside header (like Close) to click normally
    if ((e.target as HTMLElement).closest('button, a, input, select')) return;

    onDragStart?.();
    const now = performance.now();
    dragStateRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      startTime: now,
      lastY: e.clientY,
      lastTime: now,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setHasDragged(true);
    setIsDragging(true);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const rawDy = e.clientY - st.startY;
    st.lastY = e.clientY;
    st.lastTime = performance.now();
    setDragY(rawDy < 0 ? rawDy * RUBBER_BAND_FACTOR : rawDy);
  };

  const finishDrag = (e: PointerEvent<HTMLDivElement>, allowDismiss: boolean) => {
    const st = dragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    dragStateRef.current = null;
    setIsDragging(false);

    const dy = e.clientY - st.startY;
    const elapsed = Math.max(16, performance.now() - st.startTime);
    const velocity = dy / elapsed;

    if (
      allowDismiss &&
      !closeDisabled &&
      (dy > DISMISS_DISTANCE_PX || (dy > 32 && velocity > DISMISS_VELOCITY_PX_PER_MS))
    ) {
      setDragY(0);
      onClose();
      return;
    }
    setDragY(0);
  };

  const handleBackdropClick = () => {
    if (!closeDisabled) {
      onClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      className="absolute inset-0 z-50 flex flex-col justify-end"
    >
      <div
        aria-hidden="true"
        onClick={handleBackdropClick}
        className="sheet-backdrop-in absolute inset-0 bg-sleep/75"
        style={{
          opacity: dragY > 0 ? Math.max(0.25, 1 - dragY / 360) : 1,
        }}
      />

      <div
        ref={sheetRef}
        tabIndex={-1}
        style={{
          transform: dragY !== 0 ? `translateY(${dragY}px)` : undefined,
          transition: isDragging
            ? 'none'
            : hasDragged
              ? 'transform 220ms var(--ease-drawer)'
              : undefined,
        }}
        className={`animate-sheet-up relative z-10 flex w-full flex-col overflow-hidden rounded-t-[24px] border-t border-edge bg-surface shadow-surface ${maxHeightClass}`}
      >
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(e) => finishDrag(e, true)}
          onPointerCancel={(e) => finishDrag(e, false)}
          className="shrink-0 touch-none border-b border-hairline px-4 pt-2 pb-3 select-none"
        >
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-edge" aria-hidden="true" />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1 text-left">
              {title && (
                <h2 className="font-display text-balance text-[20px] leading-tight font-semibold text-bone">
                  {title}
                </h2>
              )}
              {subtitle && (
                <p className="mt-1 text-[12px] leading-snug text-dim">{subtitle}</p>
              )}
              {headerSlot}
            </div>
            <button
              type="button"
              aria-label={closeLabel}
              disabled={closeDisabled}
              onClick={onClose}
              className="tactile-press flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-hairline bg-canvas text-stone hover:border-edge hover:text-bone disabled:opacity-45"
            >
              <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div
          className={`ledger-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-4 pb-4 [scroll-padding-block:16px] ${
            footer ? '' : 'safe-bottom'
          } ${bodyClassName}`}
        >
          {children}
        </div>

        {footer && (
          <div className="sheet-footer safe-bottom shrink-0 border-t border-hairline bg-surface px-4 pt-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
