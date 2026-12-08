import React from 'react';
import { Link } from 'react-router-dom';
import rehomeLogo from '../../assets/logo/rehome-logo.png';
import rehomeLogoIcon from '../../assets/logo/rehome-logo-icon.png';

export default function Logo({
  size = 'md',
  showText = true,
  className = '',
  to = '/',
  subtitle = null,
}) {
  const iconSizes = {
    sm: 'w-9 h-9',
    md: 'w-11 h-11',
    lg: 'w-14 h-14',
    xl: 'w-20 h-20',
  };

  const wordmarkHeights = {
    sm: subtitle ? 'h-7' : 'h-9',
    md: 'h-10',
    lg: 'h-12',
    xl: 'h-14',
  };

  const content = showText ? (
    <div className={`inline-flex flex-col items-start select-none ${className}`}>
      <img
        src={rehomeLogo}
        alt="ReHome"
        decoding="async"
        className={`${wordmarkHeights[size] || wordmarkHeights.md} w-auto max-w-full object-contain shrink-0`}
      />
      {subtitle && (
        <span className="mt-1 text-[11px] font-semibold text-[#5B6776] tracking-wide uppercase leading-none">
          {subtitle}
        </span>
      )}
    </div>
  ) : (
    <div className={`inline-flex items-center justify-center select-none ${className}`}>
      <img
        src={rehomeLogoIcon}
        alt="ReHome"
        decoding="async"
        className={`${iconSizes[size] || iconSizes.md} shrink-0 object-contain`}
      />
    </div>
  );

  if (to) {
    return (
      <Link
        to={to}
        className="group inline-flex items-center rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#006B2C]/40"
        aria-label="ReHome - Trang chủ"
      >
        {content}
      </Link>
    );
  }

  return content;
}
