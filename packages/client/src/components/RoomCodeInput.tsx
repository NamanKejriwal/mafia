import { useRef, type ChangeEvent, type ClipboardEvent, type KeyboardEvent } from 'react';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@mafia/shared';

export interface RoomCodeInputProps {
  value: string;
  onChange: (value: string) => void;
  hasError?: boolean;
  errorId?: string | undefined;
  disabled?: boolean;
}

export function filterRoomCode(raw: string): string {
  return raw
    .toUpperCase()
    .split('')
    .filter((ch) => ROOM_CODE_ALPHABET.includes(ch))
    .join('')
    .slice(0, ROOM_CODE_LENGTH);
}

export function RoomCodeInput({
  value,
  onChange,
  hasError = false,
  errorId,
  disabled = false,
}: RoomCodeInputProps) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const chars = Array.from({ length: ROOM_CODE_LENGTH }, (_, i) => {
    const ch = value[i];
    return ch && ch !== ' ' ? ch : '';
  });

  const emitSlots = (slots: string[]) => {
    onChange(
      slots
        .map((c) => (c === '' ? ' ' : c))
        .join('')
        .trimEnd()
        .slice(0, ROOM_CODE_LENGTH),
    );
  };

  const handleInput = (idx: number, e: ChangeEvent<HTMLInputElement>) => {
    const cleaned = filterRoomCode(e.target.value);
    if (!cleaned) {
      const next = chars.slice();
      next[idx] = '';
      emitSlots(next);
      return;
    }

    // Handle multi-character OS autofill (one-time-code) or paste directly into a slot
    if (cleaned.length > 1 && idx === 0 && cleaned.length >= 2) {
      const prev = chars[0] ?? '';
      const isReplacingSingle = cleaned.length === 2 && prev && cleaned.startsWith(prev);
      if (!isReplacingSingle) {
        onChange(cleaned);
        refs.current[Math.min(cleaned.length, ROOM_CODE_LENGTH - 1)]?.focus();
        return;
      }
    }

    const ch = cleaned[cleaned.length - 1] ?? '';
    const next = chars.slice();
    next[idx] = ch;
    emitSlots(next);
    if (idx < ROOM_CODE_LENGTH - 1 && ch) {
      refs.current[idx + 1]?.focus();
    }
  };

  const handleKeyDown = (idx: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !chars[idx] && idx > 0) {
      refs.current[idx - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && idx > 0) {
      refs.current[idx - 1]?.focus();
    } else if (e.key === 'ArrowRight' && idx < ROOM_CODE_LENGTH - 1) {
      refs.current[idx + 1]?.focus();
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const cleaned = filterRoomCode(e.clipboardData.getData('text'));
    if (!cleaned) return;
    onChange(cleaned);
    refs.current[Math.min(cleaned.length, ROOM_CODE_LENGTH - 1)]?.focus();
  };

  return (
    <div className={`grid grid-cols-5 gap-2 ${hasError ? 'animate-shake-x' : ''}`}>
      {chars.map((char, idx) => (
        <input
          key={idx}
          ref={(el) => {
            refs.current[idx] = el;
          }}
          type="text"
          inputMode="text"
          data-keep-input-visible
          enterKeyHint={idx === ROOM_CODE_LENGTH - 1 ? 'next' : 'next'}
          autoCapitalize="characters"
          autoComplete={idx === 0 ? 'one-time-code' : 'off'}
          autoCorrect="off"
          spellCheck={false}
          maxLength={idx === 0 ? ROOM_CODE_LENGTH : 2}
          disabled={disabled}
          aria-label={`Room code character ${idx + 1}`}
          aria-invalid={hasError || undefined}
          aria-describedby={hasError && errorId ? errorId : undefined}
          value={char}
          onChange={(e) => handleInput(idx, e)}
          onKeyDown={(e) => handleKeyDown(idx, e)}
          onPaste={handlePaste}
          className={`font-mono h-[52px] w-full min-w-0 rounded-panel border bg-canvas text-center text-[20px] font-semibold uppercase transition-colors duration-150 disabled:opacity-45 ${
            hasError
              ? 'border-danger-ink text-bone'
              : char
                ? 'border-ochre-border text-bone'
                : 'border-control text-bone focus:border-ochre'
          }`}
        />
      ))}
    </div>
  );
}
