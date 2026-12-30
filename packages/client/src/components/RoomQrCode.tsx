import { useMemo, useState } from 'react';
import { QrCode, X } from 'lucide-react';
import { encode } from 'uqr';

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
  const qr = useMemo(() => encode(url, { ecc: 'M', border: 2 }), [url]);
  const pathD = useMemo(() => buildQrPath(qr.data), [qr.data]);

  const svg = (className: string) => (
    <svg
      viewBox={`0 0 ${qr.size} ${qr.size}`}
      role="img"
      aria-label={`QR code to join room ${roomCode}`}
      className={className}
      shapeRendering="crispEdges"
    >
      <rect width={qr.size} height={qr.size} fill="#f4efe4" />
      <path d={pathD} fill="#141412" />
    </svg>
  );

  return (
    <>
      {compact ? (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          aria-label={`Show QR code for room ${roomCode}`}
          className="tactile-press flex h-12 w-12 shrink-0 cursor-pointer items-center justify-center rounded-full border border-hairline bg-surface text-stone hover:border-edge hover:text-bone"
        >
          <QrCode className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          aria-label={`Show larger QR code for room ${roomCode}`}
          className="tactile-press flex shrink-0 cursor-pointer flex-col items-center gap-1 rounded-panel border border-edge bg-canvas p-1.5 hover:bg-hover"
        >
          {svg('h-16 w-16 rounded-[4px]')}
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-stone">
            <QrCode className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
            Scan
          </span>
        </button>
      )}

      {expanded && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`QR code for room ${roomCode}`}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-y-auto bg-black/90 p-4 sm:p-6"
          onClick={() => setExpanded(false)}
        >
          <div
            className="flex max-h-[90dvh] w-full max-w-[320px] flex-col items-center overflow-y-auto rounded-panel border border-edge bg-surface p-4 text-center sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex w-full items-center justify-between">
              <span className="text-[13px] font-medium text-stone">Scan to join</span>
              <button
                type="button"
                aria-label="Close QR code"
                onClick={() => setExpanded(false)}
                className="tactile-press flex h-12 w-12 cursor-pointer items-center justify-center rounded-full text-stone hover:bg-hover hover:text-bone"
              >
                <X className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
            <div className="rounded-panel bg-[#f4efe4] p-3">
              {svg('h-[min(224px,56vw)] w-[min(224px,56vw)]')}
            </div>
            <p className="font-mono mt-4 text-[clamp(24px,8vw,32px)] leading-none font-semibold tracking-[0.14em] text-bone">
              {roomCode}
            </p>
            <p className="mt-2 text-[12px] text-stone">
              Point any phone camera to open Join with the code filled in.
            </p>
          </div>
        </div>
      )}
    </>
  );
}
