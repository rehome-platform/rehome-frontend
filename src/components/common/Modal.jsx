import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';

gsap.registerPlugin(useGSAP);

const openModalStack = [];
let bodyOverflowBeforeModals = '';
const FOCUSABLE_SELECTOR =
  'button:not(:disabled), a[href], input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]';

export default function Modal({
  isOpen,
  onClose,
  title,
  children,
  size = 'md', // 'sm' | 'md' | 'lg' | 'xl'
  maxWidth,
  showCloseButton = true,
  closeOnEscape = true,
  preventClose = false,
  initialFocusRef = null,
}) {
  const panel = useRef(null);
  const titleId = useId();
  const modalId = titleId;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const closeOnEscapeRef = useRef(closeOnEscape);
  closeOnEscapeRef.current = closeOnEscape;
  const preventCloseRef = useRef(preventClose);
  preventCloseRef.current = preventClose;
  const initialFocusTargetRef = useRef(initialFocusRef);
  initialFocusTargetRef.current = initialFocusRef;

  useGSAP(
    () => {
      if (isOpen && panel.current && process.env.NODE_ENV !== 'test') {
        const prefersReduced =
          typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (!prefersReduced) {
          gsap.from(panel.current, {
            scale: 0.95,
            opacity: 0,
            duration: 0.25,
            ease: 'power2.out',
          });
        }
      }
    },
    { dependencies: [isOpen], scope: panel }
  );

  const sizeMap = {
    sm: 'max-w-md',
    md: 'max-w-lg',
    lg: 'max-w-2xl',
    xl: 'max-w-4xl',
  };
  const effectiveMaxWidth = maxWidth || sizeMap[size] || 'max-w-lg';

  useEffect(() => {
    if (!isOpen) return;
    if (openModalStack.length === 0) {
      bodyOverflowBeforeModals = document.body.style.overflow;
    }
    openModalStack.push(modalId);
    const previous = document.activeElement;
    document.body.style.overflow = 'hidden';

    const selectAll = () => [
      ...(panel.current?.querySelectorAll(FOCUSABLE_SELECTOR) || []),
    ];
    const selectBody = () => {
      const bodyEl = panel.current?.querySelector('[data-modal-body]');
      return [...(bodyEl?.querySelectorAll(FOCUSABLE_SELECTOR) || [])];
    };

    const explicitTarget = initialFocusTargetRef.current?.current;
    const initialTarget =
      (explicitTarget && !explicitTarget.disabled ? explicitTarget : null) ||
      selectBody()[0] ||
      panel.current;
    initialTarget?.focus?.();

    const handleKeyDown = (e) => {
      if (openModalStack[openModalStack.length - 1] !== modalId) return;
      if (e.key === 'Escape') {
        if (preventCloseRef.current || !closeOnEscapeRef.current) return;
        closeRef.current?.();
      }
      if (e.key === 'Tab') {
        const focusable = selectAll(),
          first = focusable[0],
          last = focusable.at(-1);
        if (!first) {
          e.preventDefault();
          panel.current?.focus();
        } else if (
          e.shiftKey &&
          (document.activeElement === first || document.activeElement === panel.current)
        ) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      const idx = openModalStack.lastIndexOf(modalId);
      if (idx !== -1) openModalStack.splice(idx, 1);
      window.removeEventListener('keydown', handleKeyDown);
      if (openModalStack.length === 0) {
        document.body.style.overflow = bodyOverflowBeforeModals;
      }
      previous?.focus?.();
    };
  }, [isOpen, modalId]);

  if (!isOpen) return null;

  const modalContent = (
    <div
      className="fixed inset-0 !m-0 z-[60] flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-sm animate-fadeIn"
      onClick={(e) => {
        if (e.target === e.currentTarget && !preventClose) {
          onClose?.();
        }
      }}
    >
      <div
        ref={panel}
        tabIndex={-1}
        className={`w-full ${effectiveMaxWidth} max-h-[90dvh] flex flex-col bg-white rounded-2xl shadow-2xl border border-neutral overflow-hidden`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="flex items-center justify-between gap-3 px-5 sm:px-6 py-4 border-b border-neutral bg-[#FAFBF9] shrink-0">
          <h3 id={titleId} className="text-base sm:text-lg font-bold text-[#1F2A37] leading-snug">
            {title}
          </h3>
          {showCloseButton && (
            <button
              type="button"
              disabled={preventClose}
              onClick={() => {
                if (preventClose) return;
                onClose?.();
              }}
              className="w-10 h-10 rounded-xl flex items-center justify-center text-[#5B6776] hover:text-[#1F2A37] hover:bg-[#EBF1E8] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#006B2C]/40 disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
              aria-label="Đóng"
            >
              ✕
            </button>
          )}
        </div>
        <div data-modal-body className="p-5 sm:p-6 overflow-y-auto flex-1 text-sm text-[#1F2A37]">
          {children}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
