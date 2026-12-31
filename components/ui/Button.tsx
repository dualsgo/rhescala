import React from 'react';
import { Icon } from '../Icon';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'success' | 'ghost';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  leftIcon?: string;
  rightIcon?: string;
  loading?: boolean;
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white border border-transparent shadow-sm',
  secondary:
    'bg-[var(--color-surface)] hover:bg-[var(--color-surface-subtle)] text-[var(--color-text)] border border-[var(--color-border)]',
  danger:
    'bg-[var(--color-error)] hover:brightness-95 text-white border border-transparent shadow-sm',
  success:
    'bg-[var(--color-success)] hover:brightness-95 text-white border border-transparent shadow-sm',
  ghost:
    'bg-transparent hover:bg-[var(--color-surface-subtle)] text-[var(--color-muted)] hover:text-[var(--color-text)] border border-transparent',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-[32px] px-2.5 py-1.5 text-[11px] gap-1.5 rounded-[var(--radius-md)]',
  md: 'min-h-[38px] px-4 py-2 text-xs gap-2 rounded-[var(--radius-md)]',
  lg: 'min-h-[44px] px-5 py-2.5 text-xs gap-2 rounded-[var(--radius-lg)]',
  icon: 'w-9 h-9 p-0 rounded-full',
};

const ICON_SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'text-sm',
  md: 'text-sm',
  lg: 'text-base',
  icon: 'text-lg',
};

/**
 * Primitivo de botão padronizado do Rhescala (DESIGN_GUIDELINES.md).
 * Consome os tokens CSS semânticos de light/dark mode definidos em index.html.
 */
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'secondary',
      size = 'md',
      leftIcon,
      rightIcon,
      loading = false,
      fullWidth = false,
      disabled,
      type = 'button',
      className = '',
      children,
      ...rest
    },
    ref
  ) => {
    const isDisabled = Boolean(disabled || loading);

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-busy={loading || undefined}
        data-ui-button={variant}
        className={[
          'inline-flex items-center justify-center font-black uppercase tracking-wider select-none whitespace-nowrap cursor-pointer',
          'transition-[background-color,border-color,color,transform,opacity] duration-[var(--dur-fast)] ease-out active:scale-[0.98]',
          'disabled:opacity-50 disabled:pointer-events-none',
          VARIANT_CLASSES[variant],
          SIZE_CLASSES[size],
          fullWidth ? 'w-full' : '',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        {...rest}
      >
        {loading ? (
          <span
            aria-hidden="true"
            className="w-3.5 h-3.5 rounded-full border-2 border-current border-t-transparent animate-spin shrink-0"
          />
        ) : (
          leftIcon && <Icon name={leftIcon} className={`${ICON_SIZE_CLASSES[size]} shrink-0`} />
        )}
        {children}
        {!loading && rightIcon && (
          <Icon name={rightIcon} className={`${ICON_SIZE_CLASSES[size]} shrink-0`} />
        )}
      </button>
    );
  }
);

Button.displayName = 'Button';
