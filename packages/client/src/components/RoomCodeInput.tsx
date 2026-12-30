import { useRef, type ChangeEvent, type ClipboardEvent, type KeyboardEvent } from 'react';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@mafia/shared';

export interface RoomCodeInputProps {
  value: string;
  onChange: (value: string) => void;
  hasError?: boolean;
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
    const next = chars.slice();
    if (!cleaned) {
      next[idx] = '';
      emitSlots(next);
      return;
    }
    const ch = cleaned[cleaned.length - 1] ?? '';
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
    <div className={`grid grid-cols-5 gap-1.5 sm:gap-2 ${hasError ? 'animate-shake-x' : ''}`}>
      {chars.map((char, idx) => (
        <input
          key={idx}
          ref={(el) => {
            refs.current[idx] = el;
          }}
          type="text"
          inputMode="text"
          data-keep-input-visible
          enterKeyHint="next"
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={2}
          disabled={disabled}
          aria-label={`Room code character ${idx + 1}`}
          value={char}
          onChange={(e) => handleInput(idx, e)}
          onKeyDown={(e) => handleKeyDown(idx, e)}
          onPaste={handlePaste}
          className={`font-mono h-[clamp(48px,13.5vw,56px)] w-full min-w-0 rounded-panel border bg-surface text-center text-[clamp(18px,5.5vw,22px)] font-semibold uppercase transition-colors duration-150 outline-none disabled:opacity-45 ${
            hasError
              ? 'border-vermilion text-bone'
              : char
                ? 'border-bone/60 text-bone'
                : 'border-control text-bone focus:border-bone'
          }`}
        />
      ))}
    </div>
  );
}
