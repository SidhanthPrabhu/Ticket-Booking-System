'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import { IconClose } from './ui';

export default function Dialog({
  title,
  onClose,
  children,
  wide = false,
  allowBackdropClose = false,
  returnFocus,
  descriptionId,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  allowBackdropClose?: boolean;
  returnFocus?: HTMLElement | null;
  descriptionId?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const dialog = ref.current!;
    const previous = returnFocus ?? (document.activeElement as HTMLElement | null);
    const overflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = 'hidden';
    // Move initial focus to the dialog heading so users aren't dropped onto the Close button.
    headingRef.current?.focus();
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
      onClick={(e) => {
        if (allowBackdropClose && e.target === e.currentTarget) onClose();
      }}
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
        <h2 ref={headingRef} tabIndex={-1}>
          {title}
        </h2>
        <button
          type="button"
          className="icon-button"
          aria-label={`Close ${title}`}
          onClick={onClose}
        >
          <IconClose />
        </button>
      </div>
      <div className="dialog-body">{children}</div>
    </dialog>
  );
}
