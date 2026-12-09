import { useEffect, useRef } from 'react';

interface UseDialogA11yOptions {
  lockScroll?: boolean;
}

/**
 * Provides Escape-key dismissal and balanced document body scroll locking
 * for modals, drawers, and bottom sheets without leaking inline styles.
 */
export function useDialogA11y(
  open: boolean,
  onClose?: () => void,
  options?: UseDialogA11yOptions
): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const shouldLockScroll = options?.lockScroll !== false;

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && onCloseRef.current) {
        event.stopPropagation();
        onCloseRef.current();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  useEffect(() => {
    if (!open || !shouldLockScroll || typeof document === 'undefined') return;

    const { body } = document;
    const prevCount = Number(body.dataset.dialogLockCount || '0');
    if (prevCount === 0) {
      body.dataset.dialogPrevOverflow = body.style.overflow || '';
      body.style.overflow = 'hidden';
    }
    body.dataset.dialogLockCount = String(prevCount + 1);

    return () => {
      const currentCount = Number(body.dataset.dialogLockCount || '1');
      const nextCount = Math.max(0, currentCount - 1);
      if (nextCount === 0) {
        body.style.overflow = body.dataset.dialogPrevOverflow ?? '';
        delete body.dataset.dialogPrevOverflow;
        delete body.dataset.dialogLockCount;
      } else {
        body.dataset.dialogLockCount = String(nextCount);
      }
    };
  }, [open, shouldLockScroll]);
}
