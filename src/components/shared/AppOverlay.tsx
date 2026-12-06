import type { HTMLAttributes } from 'react';
import { createPortal } from 'react-dom';

export default function AppOverlay({ children, className = '', ...props }: HTMLAttributes<HTMLDivElement>) {
  return createPortal(
    <div role="dialog" aria-modal="true" {...props} className={`app-overlay ${className}`}>{children}</div>,
    document.body,
  );
}
