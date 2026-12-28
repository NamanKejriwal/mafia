import React, { useRef } from 'react';
import { motion } from 'motion/react';
import { ROOM_CODE_ALPHABET } from '../demoData';

interface RoomCodeInputProps {
  value: string;
  onChange: (value: string) => void;
  length?: number;
  hasError?: boolean;
}

export function RoomCodeInput({
  value,
  onChange,
  length = 5,
  hasError = false,
}: RoomCodeInputProps) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const chars = Array.from({ length }, (_, i) => value[i] ?? '');

  const sanitize = (raw: string) =>
    raw
      .toUpperCase()
      .split('')
      .filter((ch) => ROOM_CODE_ALPHABET.includes(ch))
      .join('')
      .slice(0, length);

  const handleInput = (idx: number, e: React.ChangeEvent<HTMLInputElement>) => {
    const cleaned = sanitize(e.target.value);
    const next = chars.slice();
    if (!cleaned) {
      next[idx] = '';
      onChange(next.join('').trimEnd());
      return;
    }
    const ch = cleaned[cleaned.length - 1] ?? '';
    next[idx] = ch;
    onChange(next.join('').slice(0, length));
    if (idx < length - 1 && ch) {
      refs.current[idx + 1]?.focus();
    }
  };

  const handleKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !chars[idx] && idx > 0) {
      refs.current[idx - 1]?.focus();
    }
    if (e.key === 'ArrowLeft' && idx > 0) refs.current[idx - 1]?.focus();
    if (e.key === 'ArrowRight' && idx < length - 1) refs.current[idx + 1]?.focus();
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const cleaned = sanitize(e.clipboardData.getData('text'));
    if (!cleaned) return;
    onChange(cleaned);
    refs.current[Math.min(cleaned.length, length - 1)]?.focus();
  };

  return (
    <motion.div
      animate={hasError ? { x: [0, -6, 6, -3, 3, 0] } : { x: 0 }}
      transition={{ duration: 0.28 }}
      className="grid grid-cols-5 gap-2"
    >
      {chars.map((char, idx) => (
        <input
          key={idx}
          ref={(el) => {
            refs.current[idx] = el;
          }}
          type="text"
          inputMode="text"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          maxLength={2}
          aria-label={`Room code character ${idx + 1}`}
          value={char}
          onChange={(e) => handleInput(idx, e)}
          onKeyDown={(e) => handleKeyDown(idx, e)}
          onPaste={handlePaste}
          className={`font-mono h-[56px] w-full rounded-[10px] border bg-[#1a1917] text-center text-[22px] font-semibold uppercase transition-colors duration-150 outline-none ${
            hasError
              ? 'border-[#d43b2c] text-[#f2ede4]'
              : char
                ? 'border-[#f2ede4]/60 text-[#f2ede4]'
                : 'border-[#2f2c27] text-[#f2ede4] focus:border-[#f2ede4]'
          }`}
        />
      ))}
    </motion.div>
  );
}
