import { useEffect, useState, type ReactNode } from 'react';

/**
 * Two-step destructive button ("Delete" → "Tap again to delete"). Used instead
 * of window.confirm, which embedded frames often block.
 */
export function ConfirmButton({ onConfirm, children, confirmLabel = 'Tap again to delete', className = 'btn small ghost danger', ariaLabel }: { onConfirm: () => void; children: ReactNode; confirmLabel?: string; className?: string; ariaLabel?: string }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3500);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button
      className={className}
      aria-label={armed ? confirmLabel : ariaLabel}
      style={armed ? { borderColor: 'var(--danger)', color: 'var(--danger)' } : undefined}
      onClick={() => {
        if (armed) {
          setArmed(false);
          onConfirm();
        } else setArmed(true);
      }}
    >
      {armed ? confirmLabel : children}
    </button>
  );
}
