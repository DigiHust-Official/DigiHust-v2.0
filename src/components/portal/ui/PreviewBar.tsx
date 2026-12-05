import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Eye } from 'lucide-react';
import { useApp } from '../../../context/AppContext';
import { PREVIEW_ROLE_OPTIONS } from '../../../lib/previewAccounts';
import { canAccessPortalRoute } from '../../../lib/permissions';

export const PreviewBar: React.FC = () => {
  const { isPreviewMode, currentTier, enterPreviewRole, exitPreviewMode } = useApp();
  const location = useLocation();
  const navigate = useNavigate();

  if (!isPreviewMode) {
    return null;
  }

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 border text-xs"
      style={{
        backgroundColor: 'var(--portal-surface)',
        borderColor: 'var(--portal-border)',
        borderRadius: 'var(--portal-radius-md)',
        color: 'var(--portal-text-secondary)',
      }}
    >
      <div className="flex items-center gap-2 font-medium">
        <Eye className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--portal-accent)' }} />
        <span>Preview mode (read-only backend)</span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {PREVIEW_ROLE_OPTIONS.map((opt) => {
          const isCurrent = currentTier === opt.tier;
          return (
            <button
              key={opt.tier}
              type="button"
              onClick={() => {
                enterPreviewRole(opt.tier);
                if (!canAccessPortalRoute(opt.tier, location.pathname, opt.user)) {
                  navigate('/portal/dashboard');
                }
              }}
              className="px-2.5 py-1 text-xs font-medium border transition-colors cursor-pointer"
              style={{
                borderRadius: 'var(--portal-radius-sm)',
                backgroundColor: isCurrent ? 'var(--portal-accent)' : 'var(--portal-surface)',
                color: isCurrent ? 'var(--portal-accent-contrast)' : 'var(--portal-text-secondary)',
                borderColor: isCurrent ? 'var(--portal-accent)' : 'var(--portal-border)',
              }}
            >
              {opt.shortLabel}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => {
            exitPreviewMode();
            navigate('/portal/login');
          }}
          className="ml-1 px-2.5 py-1 text-xs font-medium border transition-colors cursor-pointer"
          style={{
            borderRadius: 'var(--portal-radius-sm)',
            backgroundColor: 'var(--portal-surface)',
            color: 'var(--portal-status-danger)',
            borderColor: 'var(--portal-border)',
          }}
        >
          Exit Preview
        </button>
      </div>
    </div>
  );
};
