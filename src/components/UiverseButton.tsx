/*
 * From Uiverse.io by barisdogansutcu - https://uiverse.io/barisdogansutcu/black-duck-67
 * MIT License, Copyright (c) barisdogansutcu (Barış Doğan Sütçü)
 */
import React from 'react';

export interface UiverseButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  size?: 'md' | 'sm';
  onDark?: boolean;
  fullWidth?: boolean;
}

export function UiverseButton({
  size = 'md',
  onDark = false,
  fullWidth = false,
  className = '',
  type = 'button',
  children,
  ...rest
}: UiverseButtonProps) {
  const classes = [
    'tv-uiverse-btn',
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
