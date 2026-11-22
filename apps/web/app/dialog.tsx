'use client';
import { useEffect, useRef, type ReactNode } from 'react';
export default function Dialog({
  title,
  onClose,
  children,
  wide = false,
  returnFocus,
  descriptionId,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  returnFocus?: HTMLElement | null;
  descriptionId?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    const previous = returnFocus ?? (document.activeElement as HTMLElement | null);
    const overflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      dialog.close();
      document.body.style.overflow = overflow;
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={`flow-dialog ${wide ? 'wide-dialog' : ''}`}
      aria-label={title}
      aria-describedby={descriptionId}
      onKeyDown={(e) => {
        if (e.key !== 'Tab') return;
        const dialog = e.currentTarget;
        const targets = Array.from(
          dialog.querySelectorAll<HTMLElement>(
            'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), iframe:not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((element) => element.getClientRects().length > 0);
        const first = targets[0],
          last = targets.at(-1);
        // During loading the close button may be the only available control.
        // Keep both Tab directions inside the dialog, including that single-control case.
        if (
          first &&
          last &&
          ((!e.shiftKey && document.activeElement === last) ||
            (e.shiftKey && document.activeElement === first) ||
            !dialog.contains(document.activeElement))
        ) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="dialog-heading">
        <div>
          <span className="eyebrow">TICKETFLOW / YOUR NEXT EXPERIENCE</span>
          <h2>{title}</h2>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label={`Close ${title}`}
          onClick={onClose}
        >
          ×
        </button>
      </div>
      <div className="dialog-body">{children}</div>
    </dialog>
  );
}
