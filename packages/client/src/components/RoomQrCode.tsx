import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { QrCode, X } from 'lucide-react';
import { encode } from 'uqr';
import { lockBodyScroll } from './scrollLock.js';

export interface RoomQrCodeProps {
  roomCode: string;
  url: string;
  compact?: boolean;
}

function buildQrPath(data: boolean[][]): string {
  const parts: string[] = [];
  for (let y = 0; y < data.length; y += 1) {
    const row = data[y]!;
    for (let x = 0; x < row.length; x += 1) {
      if (row[x]) {
        parts.push(`M${x} ${y}h1v1h-1z`);
      }
    }
  }
  return parts.join('');
}

export function RoomQrCode({ roomCode, url, compact = false }: RoomQrCodeProps) {
  const [expanded, setExpanded] = useState(false);
  const [origin, setOrigin] = useState<string>('50% 50%');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const qr = useMemo(() => encode(url, { ecc: 'M', border: 2 }), [url]);
  const pathD = useMemo(() => buildQrPath(qr.data), [qr.data]);

  const openQrModal = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect && typeof window !== 'undefined') {
      const px = Math.round(((rect.left + rect.width / 2) / Math.max(1, window.innerWidth)) * 100);
      const py = Math.round(((rect.top + rect.height / 2) / Math.max(1, window.innerHeight)) * 100);
      setOrigin(`${Math.max(15, Math.min(85, px))}% ${Math.max(12, Math.min(88, py))}%`);
    }
    setExpanded(true);
  };

  useEffect(() => {
    if (!expanded) return undefined;
    return lockBodyScroll();
  }, [expanded]);

  useEffect(() => {
    if (!expanded) return undefined;
    closeBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setExpanded(false);
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = [
          ...dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
          ),
        ];
        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey) {
          if (!active || !dialogRef.current.contains(active) || active === first) {
            e.preventDefault();
            last.focus();
          }
        } else if (!active || !dialogRef.current.contains(active) || active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (triggerRef.current?.isConnected) {
        triggerRef.current.focus();
      }
    };
  }, [expanded]);

  const svg = (className: string) => (
    <svg
      viewBox={`0 0 ${qr.size} ${qr.size}`}
      role="img"
      aria-label={`QR code to join room ${roomCode}`}
      className={className}
      shapeRendering="crispEdges"
    >
      <rect width={qr.size} height={qr.size} fill="#f4efe4" />
      <path d={pathD} fill="#12110f" />
    </svg>
  );

  return (
    <>
      {compact ? (
        <button
          ref={triggerRef}
          type="button"
          onClick={openQrModal}
          aria-label={`Show QR code for room ${roomCode}`}
          className="tactile-press flex h-12 w-12 shrink-0 cursor-pointer items-center justify-center rounded-full border border-hairline bg-surface text-stone hover:border-edge hover:text-bone"
        >
          <QrCode className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
        </button>
      ) : (
        <button
          ref={triggerRef}
          type="button"
          onClick={openQrModal}
          aria-label={`Show larger QR code for room ${roomCode}`}
          className="tactile-press flex shrink-0 cursor-pointer flex-col items-center gap-1 rounded-panel border border-edge bg-canvas p-2 hover:bg-hover"
        >
          {svg('h-16 w-16 rounded-[4px]')}
          <span className="inline-flex items-center gap-1 text-[12px] font-medium text-stone">
            <QrCode className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            Scan
          </span>
        </button>
      )}

      {expanded &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`QR code for room ${roomCode}`}
            className="sheet-backdrop-in safe-top safe-bottom safe-x fixed inset-0 z-50 flex flex-col items-center justify-center overflow-y-auto overscroll-contain bg-sleep/90 p-4"
            onClick={() => setExpanded(false)}
          >
            {/* Outer rounded-[16px] + p-4 (16px) -> inner QR wrapper rounded-[8px] */}
            <div
              ref={dialogRef}
              style={{ transformOrigin: origin }}
              className="animate-modal-in flex max-h-[90svh] w-full max-w-[320px] flex-col items-center overflow-y-auto rounded-[16px] border border-edge bg-surface p-4 text-center shadow-surface"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-4 flex w-full items-center justify-between">
                <span className="text-[15px] font-semibold text-bone">Scan to join</span>
                <button
                  ref={closeBtnRef}
                  type="button"
                  aria-label="Close QR code"
                  onClick={() => setExpanded(false)}
                  className="tactile-press flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-hairline bg-canvas text-stone hover:border-edge hover:text-bone"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
              <div className="rounded-[8px] bg-bone p-2">
                {svg('h-[min(224px,56vw)] w-[min(224px,56vw)] rounded-[4px]')}
              </div>
              <p className="font-mono tabular-nums mt-4 text-[28px] leading-none font-semibold tracking-[0.14em] text-bone">
                {roomCode}
              </p>
              <p className="mt-2 text-[12px] leading-snug text-stone">
                Point any phone camera to open Join with the code filled in.
              </p>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
