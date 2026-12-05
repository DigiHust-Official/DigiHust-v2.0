import React from 'react';

interface IdCellProps {
  value?: string | null;
  fallback?: string;
  className?: string;
}

export const IdCell: React.FC<IdCellProps> = ({
  value,
  fallback = '—',
  className = '',
}) => {
  return (
    <span
      className={`font-mono text-xs tabular-nums select-all ${className}`}
      style={{ color: 'var(--portal-text-secondary)' }}
    >
      {value && value.trim() ? value : fallback}
    </span>
  );
};
