import React from 'react';

export const PRESET_AVATARS = [
  'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=250',
  'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&q=80&w=250',
  'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&q=80&w=250',
  'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&q=80&w=250',
  'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&q=80&w=250',
  'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&q=80&w=250',
  'https://images.unsplash.com/photo-1580489944761-15a19d654956?auto=format&fit=crop&q=80&w=250',
  'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&q=80&w=250',
  'https://api.dicebear.com/7.x/bottts/svg?seed=DigiTech',
  'https://api.dicebear.com/7.x/bottts/svg?seed=DigiHustler',
  'https://api.dicebear.com/7.x/avataaars/svg?seed=Haris',
  'https://api.dicebear.com/7.x/avataaars/svg?seed=Alex',
];

export const SHORT_INFO_MAX = 90;

/** Empty is allowed (field is optional); otherwise must parse as an https:// URL. */
export const isValidPortfolioUrl = (value: string): boolean => {
  const v = value.trim();
  if (!v) return true;
  try {
    return new URL(v).protocol === 'https:';
  } catch {
    return false;
  }
};

/**
 * Portal navigation now lives inside PortalLayout (fixed left sidebar + top bar).
 * Kept as a null component so existing imports from layout/Navbar.tsx stay untouched.
 */
export const PortalNavbar: React.FC = () => null;
