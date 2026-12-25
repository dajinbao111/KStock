import { useEffect, useRef, type ReactNode, type SyntheticEvent } from 'react';

export function Modal({ className = '', titleId, onCancel, children }: { className?: string; titleId: string; onCancel: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  function cancel(event: SyntheticEvent) {
    event.preventDefault();
    onCancel();
  }
  return <dialog ref={ref} className={`editor ${className}`} aria-labelledby={titleId} onCancel={cancel}>{children}</dialog>;
}
