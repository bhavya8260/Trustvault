/*
 * From Uiverse.io by barisdogansutcu - https://uiverse.io/barisdogansutcu/black-duck-67
 * MIT License, Copyright (c) barisdogansutcu (Barış Doğan Sütçü)
 */
import React from 'react';

export interface UiverseButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  size?: 'md' | 'sm';
  variant?: 'secondary' | 'primary' | 'danger' | 'vanta-primary' | 'vanta-secondary';
  onDark?: boolean;
  fullWidth?: boolean;
}

export function UiverseButton({
  size = 'md',
  variant = 'secondary',
  onDark = false,
  fullWidth = false,
  className = '',
  type = 'button',
  children,
  ...rest
}: UiverseButtonProps) {
  const classes = [
    'tv-uiverse-btn',
    variant === 'primary' ? 'tv-uiverse-btn--primary' : '',
    variant === 'danger' ? 'tv-uiverse-btn--danger' : '',
    variant === 'vanta-primary' ? 'tv-uiverse-btn--vanta-primary' : '',
    variant === 'vanta-secondary' ? 'tv-uiverse-btn--vanta-secondary' : '',
    size === 'sm' ? 'tv-uiverse-btn--sm' : '',
    onDark ? 'tv-uiverse-btn--on-dark' : '',
    fullWidth ? 'w-full' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button type={type} className={classes} {...rest}>
      {children}
    </button>
  );
}
