import React from 'react';
import { Icon } from '../Icon';

export type BadgeVariant = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'info';
export type BadgeSize = 'sm' | 'md';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  size?: BadgeSize;
  pill?: boolean;
  dot?: boolean;
  icon?: string;
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  neutral:
    'bg-[var(--color-surface-subtle)] text-[var(--color-text)] border-[var(--color-border)]',
  primary:
    'bg-[color-mix(in_srgb,var(--color-primary)_14%,transparent)] text-[var(--color-primary)] border-[color-mix(in_srgb,var(--color-primary)_30%,transparent)]',
  success:
    'bg-[color-mix(in_srgb,var(--color-success)_14%,transparent)] text-[var(--color-success)] border-[color-mix(in_srgb,var(--color-success)_30%,transparent)]',
  warning:
    'bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] text-[var(--color-warning)] border-[color-mix(in_srgb,var(--color-warning)_32%,transparent)]',
  danger:
    'bg-[color-mix(in_srgb,var(--color-error)_14%,transparent)] text-[var(--color-error)] border-[color-mix(in_srgb,var(--color-error)_30%,transparent)]',
  info:
    'bg-[color-mix(in_srgb,var(--color-secondary)_14%,transparent)] text-[var(--color-secondary)] border-[color-mix(in_srgb,var(--color-secondary)_30%,transparent)]',
};

const SIZE_CLASSES: Record<BadgeSize, string> = {
  sm: 'px-2 py-0.5 text-[10px] gap-1',
  md: 'px-2.5 py-1 text-[11px] gap-1.5',
};

/**
 * Primitivo de selo/indicador padronizado do Rhescala (DESIGN_GUIDELINES.md).
 * Consome os tokens CSS semânticos de light/dark mode definidos em index.html.
 */
export const Badge: React.FC<BadgeProps> = ({
  variant = 'neutral',
  size = 'sm',
  pill = false,
  dot = false,
  icon,
  className = '',
  children,
  ...rest
}) => {
  return (
    <span
      data-ui-badge={variant}
      className={[
        'inline-flex items-center font-black uppercase tracking-wider border whitespace-nowrap tabular-nums leading-none',
        pill ? 'rounded-full' : 'rounded-[var(--radius-sm)]',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {dot && (
        <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-current shrink-0" />
      )}
      {icon && <Icon name={icon} className="text-xs shrink-0" />}
      {children}
    </span>
  );
};
