import React, { useId } from 'react';

const Input = React.forwardRef(function Input(
  {
    label,
    error,
    helperText,
    id,
    type = 'text',
    className = '',
    required = false,
    ...props
  },
  ref
) {
  const generatedId = useId();
  const inputId = id || generatedId;
  const feedbackId = `${inputId}-feedback`;

  return (
    <div className="w-full mb-3">
      {label && (
        <label htmlFor={inputId} className="block text-xs font-semibold text-[#1F2A37] mb-1.5">
          {label} {required && <span className="text-[#D92D20]" aria-hidden="true">*</span>}
        </label>
      )}
      <input
        ref={ref}
        id={inputId}
        type={type}
        required={required}
        aria-invalid={Boolean(error)}
        aria-describedby={error || helperText ? feedbackId : undefined}
        className={`w-full min-h-[44px] sm:min-h-[40px] px-3.5 py-2.5 text-base sm:text-sm bg-white border rounded-xl focus:outline-none focus:ring-2 transition-all ${
          error
            ? 'border-[#D92D20] bg-[#FFF5F5] focus:ring-[#D92D20]/20 text-[#D92D20]'
            : 'border-[#76857D] hover:border-[#006B2C] focus:border-[#006B2C] focus:ring-[#006B2C]/15 text-[#1F2A37]'
        } ${className}`}
        {...props}
      />
      {error ? (
        <p id={feedbackId} role="alert" className="mt-1.5 text-xs text-[#D92D20] flex items-center gap-1 font-medium">
          <span className="material-symbols-outlined text-sm" aria-hidden="true">error</span>
          <span>{error}</span>
        </p>
      ) : helperText ? (
        <p id={feedbackId} className="mt-1 text-xs text-[#5B6776]">{helperText}</p>
      ) : null}
    </div>
  );
});

export default Input;
