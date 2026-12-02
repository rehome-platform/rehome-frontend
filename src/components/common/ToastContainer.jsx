import React, { useContext } from 'react';
import ToastContext from '../../context/ToastContext.jsx';
import ToastItem from './ToastItem.jsx';

export default function ToastContainer() {
  const context = useContext(ToastContext);
  const toasts = context?.toasts || [];
  const dismissToast = context?.dismissToast;

  if (!toasts.length) return null;

  const visibleToasts = toasts.slice(-3);

  return (
    <div
      data-testid="rehome-toast-container"
      role="region"
      aria-live="polite"
      aria-label="Thông báo hệ thống"
      className="fixed top-20 right-4 sm:right-6 z-[9999] flex flex-col gap-3 pointer-events-none items-end w-[calc(100vw-2rem)] sm:w-auto max-w-[420px]"
    >
      {visibleToasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} onDismiss={dismissToast} />
      ))}
    </div>
  );
}

