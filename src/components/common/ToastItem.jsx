import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';

gsap.registerPlugin(useGSAP);

export default function ToastItem({ toast, onDismiss }) {
  const itemRef = useRef(null);
  const barRef = useRef(null);
  const barTweenRef = useRef(null);
  const isDismissingRef = useRef(false);
  const timerRef = useRef(null);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  const duration = toast.duration || (toast.type === 'error' ? 6000 : 4000);
  const remainingRef = useRef(duration);
  const startedAtRef = useRef(0);

  const triggerDismiss = () => {
    if (onDismissRef.current) {
      onDismissRef.current(toast.id);
    }
  };

  const dismiss = () => {
    if (isDismissingRef.current) return;
    isDismissingRef.current = true;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (itemRef.current && typeof window !== 'undefined' && process.env.NODE_ENV !== 'test') {
      gsap.to(itemRef.current, {
        x: 60,
        opacity: 0,
        duration: 0.25,
        ease: 'power2.in',
        onComplete: triggerDismiss,
      });
    } else {
      triggerDismiss();
    }
  };

  const startTimer = () => {
    if (isDismissingRef.current || timerRef.current) return;
    if (remainingRef.current <= 0) {
      dismiss();
      return;
    }
    startedAtRef.current = Date.now();
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      remainingRef.current = 0;
      dismiss();
    }, remainingRef.current);
  };

  const handleMouseEnter = () => {
    if (isDismissingRef.current) return;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
      const elapsed = Math.max(0, Date.now() - startedAtRef.current);
      remainingRef.current = Math.max(0, remainingRef.current - elapsed);
    }
    barTweenRef.current?.pause();
  };

  const handleMouseLeave = () => {
    if (isDismissingRef.current) return;
    barTweenRef.current?.resume();
    startTimer();
  };

  useGSAP(
    () => {
      if (itemRef.current && process.env.NODE_ENV !== 'test') {
        gsap.from(itemRef.current, {
          x: 60,
          opacity: 0,
          duration: 0.35,
          ease: 'power2.out',
        });
      }

      if (barRef.current && process.env.NODE_ENV !== 'test') {
        barTweenRef.current = gsap.fromTo(
          barRef.current,
          { width: '100%' },
          { width: '0%', duration: duration / 1000, ease: 'linear' }
        );
      }
    },
    { scope: itemRef }
  );

  useEffect(() => {
    isDismissingRef.current = false;
    remainingRef.current = duration;
    startTimer();

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [toast.id, duration]);

  const typeConfig = {
    success: {
      color: '#006B2C',
      bgColor: '#E8F5E9',
      borderColor: '#A5D6A7',
      icon: (
        <svg className="w-5 h-5 flex-shrink-0 text-[#006B2C]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
        </svg>
      ),
      badgeText: 'Thành công',
    },
    error: {
      color: '#D92D20',
      bgColor: '#FEE4E2',
      borderColor: '#FDA29B',
      icon: (
        <svg className="w-5 h-5 flex-shrink-0 text-[#D92D20]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
        </svg>
      ),
      badgeText: 'Lỗi',
    },
    warn: {
      color: '#B54708',
      bgColor: '#FFFAEB',
      borderColor: '#FEDF89',
      icon: (
        <svg className="w-5 h-5 flex-shrink-0 text-[#B54708]" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
        </svg>
      ),
      badgeText: 'Cảnh báo',
    },
    info: {
      color: '#00685F',
      bgColor: '#E0F2F1',
      borderColor: '#99F6E4',
      icon: (
        <svg className="w-5 h-5 flex-shrink-0 text-[#00685F]" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      ),
      badgeText: 'Thông báo',
    },
  };

  const currentConfig = typeConfig[toast.type] || typeConfig.info;

  return (
    <div
      ref={itemRef}
      role="alert"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className="pointer-events-auto relative overflow-hidden rounded-2xl bg-white border border-[#DDE5D9] p-4 shadow-[0_8px_30px_rgb(0,0,0,0.08)] flex items-start gap-3 w-full sm:w-[360px] max-w-[420px] font-sans transition-shadow"
    >
      <div className="mt-0.5">{currentConfig.icon}</div>
      <div className="flex-1 text-xs text-[#191C19] leading-relaxed pr-2">
        <p className="font-semibold">{toast.message}</p>
      </div>
      <button
        type="button"
        aria-label="Đóng thông báo"
        onClick={dismiss}
        className="text-[#5B6776] hover:text-[#191C19] text-sm p-1 font-bold leading-none cursor-pointer transition-colors rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#006B2C]/50"
      >
        ✕
      </button>

      {/* Thanh đếm lùi thời gian */}
      <div
        ref={barRef}
        className="absolute bottom-0 left-0 h-1 bg-current opacity-30"
        style={{ color: currentConfig.color, width: '100%' }}
      />
    </div>
  );
}

