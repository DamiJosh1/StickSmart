import React from 'react';

export interface CardProps {
  children: React.ReactNode;
  className?: string;
  padding?: 'none' | 'sm' | 'md';
}

const paddingClasses = {
  none: '',
  sm: 'p-4',
  md: 'p-5 md:p-6',
};

export function Card({ children, className = '', padding = 'md' }: CardProps) {
  return (
    <div
      className={`rounded-[10px] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)] ${paddingClasses[padding]} ${className}`}
    >
      {children}
    </div>
  );
}
