// Our own drawn avatars (no letters): each person picks one in settings; until then the household owner
// gets the hot cup and the partner the iced glass. Drawn on a 32px grid, colours from the theme.
import type { ReactNode } from 'react';

export const AVATARS = ['hot', 'iced', 'dripper', 'bean', 'cherry', 'kettle'] as const;
export type AvatarKey = typeof AVATARS[number];
export const AVATAR_AR: Record<AvatarKey, string> = { hot: 'كوب حار', iced: 'كأس بارد', dripper: 'قمع التقطير', bean: 'حبة بن', cherry: 'كرز القهوة', kettle: 'إبريق' };

const S = { fill: 'none', strokeWidth: 1.9, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
const ART: Record<AvatarKey, { bg: string; fg: string; draw: ReactNode }> = {
  hot: { bg: 'var(--hot-bg)', fg: 'var(--hot)', draw: <>
    <path d="M13 7.5c-1 1.2 1 2 0 3.3M17 7c-1 1.2 1 2.2 0 3.6" {...S} />
    <path d="M9 13h13v4.5a5 5 0 0 1-5 5h-3a5 5 0 0 1-5-5z" fill="#fff" fillOpacity=".55" strokeWidth={1.9} strokeLinejoin="round" />
    <path d="M10.6 15h9.8v2.5a3.5 3.5 0 0 1-3.5 3.5h-2.8a3.5 3.5 0 0 1-3.5-3.5z" fill="#6b3f26" stroke="none" />
    <path d="M22 14.5h1.2a2.4 2.4 0 0 1 0 4.8H22" {...S} /><path d="M8 25h16" {...S} opacity=".55" /></> },
  iced: { bg: 'var(--cold-bg)', fg: 'var(--cold)', draw: <>
    <path d="M10 7.5h12l-1.5 17a1.5 1.5 0 0 1-1.5 1.4h-6a1.5 1.5 0 0 1-1.5-1.4z" fill="#fff" fillOpacity=".55" strokeWidth={1.9} strokeLinejoin="round" />
    <path d="M11.2 14h9.6l-1 11h-7.6z" fill="#6b3f26" stroke="none" opacity=".9" />
    <rect x="12.4" y="10.8" width="4" height="4" rx="1" fill="#eaf3fa" strokeWidth={1.4} transform="rotate(-12 14.4 12.8)" />
    <rect x="16.2" y="14.6" width="3.6" height="3.6" rx="1" fill="#eaf3fa" strokeWidth={1.4} transform="rotate(14 18 16.4)" />
    <path d="M18.5 5.5l-1.6 6" {...S} /></> },
  dripper: { bg: 'var(--primary-soft)', fg: 'var(--primary)', draw: <>
    <path d="M8 8.5h16" {...S} /><path d="M9.6 8.5l4.8 7.5h3.2l4.8-7.5z" fill="#fff" fillOpacity=".6" strokeWidth={1.9} strokeLinejoin="round" />
    <path d="M14 10.8l1 2.4M18 10.8l-1 2.4" {...S} strokeWidth={1.5} />
    <path d="M11 19h10l-.8 4.3a1.6 1.6 0 0 1-1.6 1.3h-5.2a1.6 1.6 0 0 1-1.6-1.3z" fill="#6b3f26" fillOpacity=".85" strokeWidth={1.9} strokeLinejoin="round" /></> },
  bean: { bg: 'var(--gold-bg)', fg: '#6b3f26', draw: <>
    <ellipse cx="16" cy="16" rx="6.4" ry="9" transform="rotate(34 16 16)" fill="#8a5a3b" strokeWidth={1.9} />
    <path d="M11.6 21.2c2.2-1.4 2.5-3.6 3.5-5.5 1-1.9 3-3.2 5.6-4.9" {...S} stroke="#f5ebd4" /></> },
  cherry: { bg: '#f8e3e1', fg: '#a33b35', draw: <>
    <path d="M16 7.5c0 4-3 6-4.5 9M16 7.5c1 4 3.5 5.5 5 8.5" {...S} stroke="#5d7a3e" />
    <path d="M16 7.5c2.5-1.8 5-1.6 6.5-.6-1.4 1.6-4 2-6.5.6z" fill="#7a9a52" stroke="#5d7a3e" strokeWidth={1.2} />
    <circle cx="11.5" cy="20" r="4.3" fill="#c8463e" strokeWidth={1.6} /><circle cx="20.6" cy="19.4" r="4.3" fill="#d9574d" strokeWidth={1.6} />
    <circle cx="10.2" cy="18.6" r="1" fill="#fff" stroke="none" opacity=".7" /><circle cx="19.3" cy="18" r="1" fill="#fff" stroke="none" opacity=".7" /></> },
  kettle: { bg: '#e7e4df', fg: '#4a4440', draw: <>
    <path d="M10 14h11l1.4 8.6a2 2 0 0 1-2 2.4h-9.8a2 2 0 0 1-2-2.4z" fill="#fff" fillOpacity=".65" strokeWidth={1.9} strokeLinejoin="round" />
    <path d="M11 14c.5-2.1 2.3-3.2 4.5-3.2s4 1.1 4.5 3.2" {...S} /><circle cx="15.5" cy="9.6" r="1.1" fill="#4a4440" stroke="none" />
    <path d="M9.3 22.2C6.6 21.4 5.6 18 5.3 13.3" {...S} /><path d="M5.3 13.3l-1.2-.9" {...S} />
    <path d="M21.4 15h.9c2.2 0 3.2 1.6 3.2 3.7s-1 3.4-3 3.6" {...S} /></> },
};

export const isAvatarKey = (k: unknown): k is AvatarKey => typeof k === 'string' && (AVATARS as readonly string[]).includes(k);

export function AvatarArt({ k, size = 24, label }: { k: AvatarKey; size?: number; label?: string }) {
  const a = ART[k];
  return <svg width={size} height={size} viewBox="0 0 32 32" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} focusable={false} className="avatar-art">
    <circle cx="16" cy="16" r="16" fill={a.bg} />
    <g stroke={a.fg}>{a.draw}</g>
  </svg>;
}
