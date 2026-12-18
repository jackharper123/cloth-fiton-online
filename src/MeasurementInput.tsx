import { useEffect, useRef, useState } from 'react';
type Props = {
  value?: number;
  min: number;
  max: number;
  step?: number;
  label: string;
  placeholder?: string;
  onCommit: (value: number) => void;
  onClear?: () => void;
};
export default function MeasurementInput({
  value,
  min,
  max,
  step = 1,
  label,
  placeholder,
  onCommit,
  onClear,
}: Props) {
  const [draft, setDraft] = useState(value === undefined ? '' : String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setDraft(value === undefined ? '' : String(value));
  }, [value]);
  return (
    <input
      type="number"
      aria-label={label}
      min={min}
      max={max}
      step={step}
      inputMode="decimal"
      placeholder={placeholder}
      value={draft}
      onFocus={() => {
        focused.current = true;
      }}
      onChange={(e) => {
        const text = e.target.value;
        setDraft(text);
        if (!text) {
          onClear?.();
          return;
        }
        const n = Number(text);
        if (Number.isFinite(n) && n >= min && n <= max) onCommit(n);
      }}
      onBlur={() => {
        focused.current = false;
        if (!draft) {
          if (!onClear) setDraft(value === undefined ? '' : String(value));
          return;
        }
        const n = Number(draft);
        if (Number.isFinite(n)) {
          const clamped = Math.min(max, Math.max(min, n));
          setDraft(String(clamped));
          onCommit(clamped);
        }
      }}
    />
  );
}
