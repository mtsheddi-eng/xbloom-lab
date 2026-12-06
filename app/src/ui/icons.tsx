// One consistent icon set: 24px grid, 1.75 stroke, round caps. Inherits currentColor.
import type { ReactNode, SVGProps } from 'react';

type P = SVGProps<SVGSVGElement> & { size?: number };
const base = (size = 22, rest: SVGProps<SVGSVGElement>) => ({
  width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75,
  strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true, focusable: false, ...rest,
});
const mk = (paths: ReactNode) => ({ size, ...rest }: P) => <svg {...base(size, rest)}>{paths}</svg>;

/** Coffee bean: oval body + the S-shaped centre cut. */
export const Bean = mk(<>
  <ellipse cx="12" cy="12" rx="6.6" ry="9.2" transform="rotate(38 12 12)" />
  <path d="M7.4 17.1c2.1-1.3 2.4-3.4 3.4-5.2 1-1.8 2.9-3 5.8-4.9" />
</>);
export const Home = mk(<><path d="M4 10.5 12 4l8 6.5" /><path d="M6 9.2V19a1 1 0 0 0 1 1h3.5v-5.5h3V20H17a1 1 0 0 0 1-1V9.2" /></>);
export const Book = mk(<><path d="M5 4.8A1.8 1.8 0 0 1 6.8 3H19v15H6.8A1.8 1.8 0 0 0 5 19.8z" /><path d="M5 19.8A1.8 1.8 0 0 0 6.8 21H19v-3" /><path d="M9 7h6M9 10.5h4" /></>);
export const Flask = mk(<><path d="M9.5 3h5M10.5 3v5.6L5.2 18a2 2 0 0 0 1.8 3h10a2 2 0 0 0 1.8-3l-5.3-9.4V3" /><path d="M7.6 14.5h8.8" /></>);
export const Gear = mk(<><circle cx="12" cy="12" r="3" /><path d="M19.4 13.5a7.6 7.6 0 0 0 0-3l2-1.6-2-3.4-2.4 1a7.7 7.7 0 0 0-2.6-1.5L14 2.5h-4l-.4 2.5A7.7 7.7 0 0 0 7 6.5l-2.4-1-2 3.4 2 1.6a7.6 7.6 0 0 0 0 3l-2 1.6 2 3.4 2.4-1a7.7 7.7 0 0 0 2.6 1.5l.4 2.5h4l.4-2.5a7.7 7.7 0 0 0 2.6-1.5l2.4 1 2-3.4z" /></>);
export const Plus = mk(<path d="M12 5v14M5 12h14" />);
export const Minus = mk(<path d="M5 12h14" />);
export const Close = mk(<path d="M6 6l12 12M18 6 6 18" />);
export const Back = mk(<path d="M9 5l7 7-7 7" />); // RTL: "back" points right
export const Chevron = mk(<path d="M15 6l-6 6 6 6" />); // RTL: "forward/open" points left
export const Search = mk(<><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></>);
export const Star = ({ filled, ...p }: P & { filled?: boolean }) => <svg {...base(p.size ?? 22, p)} fill={filled ? 'currentColor' : 'none'}><path d="m12 3.6 2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.6 9.7l5.8-.8z" /></svg>;
export const Cup = mk(<><path d="M4.5 9h12v5.5a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5z" /><path d="M16.5 10.5h1.3a2.3 2.3 0 0 1 0 4.6h-1.6" /><path d="M9 3.5c-.6.8.6 1.5 0 2.5M12.5 3.5c-.6.8.6 1.5 0 2.5" /></>);
export const Flame = mk(<path d="M12 3c.5 3-1.8 4.6-3 6.4-1.1 1.6-1.6 3-1.6 4.4A4.6 4.6 0 0 0 12 18.5a4.6 4.6 0 0 0 4.6-4.7c0-2.2-1.1-3.4-1.9-4.5-.2 1.2-.8 2-1.7 2.4.4-2.9-.2-5.9-1-8.7z" />);
export const Snow = mk(<><path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9" /><path d="m9.5 4.5 2.5 2 2.5-2M9.5 19.5l2.5-2 2.5 2" /></>);
export const Ice = mk(<><rect x="4.5" y="4.5" width="9" height="9" rx="2" /><rect x="11" y="11" width="8.5" height="8.5" rx="2" /><path d="M7.5 8h3" /></>);
export const LinkI = mk(<><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></>);
export const Clipboard = mk(<><rect x="6" y="4.5" width="12" height="16" rx="2" /><path d="M9.5 3h5v3h-5z" /></>);
export const Copy = mk(<><rect x="8.5" y="8.5" width="11" height="11" rx="2" /><path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" /></>);
export const Share = mk(<><path d="M12 15V4M8 7.5 12 3.5l4 4" /><path d="M7 11H6a1.5 1.5 0 0 0-1.5 1.5v6A1.5 1.5 0 0 0 6 20h12a1.5 1.5 0 0 0 1.5-1.5v-6A1.5 1.5 0 0 0 18 11h-1" /></>);
export const Camera = mk(<><path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2.2l1.5-2h5.6l1.5 2h2.2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z" /><circle cx="12" cy="12.8" r="3.3" /></>);
export const Pencil = mk(<><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z" /><path d="m13.5 6.5 4 4" /></>);
export const Archive = mk(<><rect x="3.5" y="4" width="17" height="4.5" rx="1" /><path d="M5 8.5V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8.5M10 12.5h4" /></>);
export const Check = mk(<path d="m5 12.5 4.5 4.5L19 7.5" />);
export const Alert = mk(<><path d="M12 4 2.8 19.5h18.4z" /><path d="M12 10v4.2M12 17h.01" /></>);
export const Info = mk(<><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5M12 8h.01" /></>);
export const Branch = mk(<><circle cx="6.5" cy="5.5" r="2" /><circle cx="6.5" cy="18.5" r="2" /><circle cx="17.5" cy="8.5" r="2" /><path d="M6.5 7.5v9M17.5 10.5c0 4-5 3-9.5 6" /></>);
export const Scale = mk(<><path d="M5 20h14" /><path d="M12 4v16M6.5 8l-3 6.5a3 3 0 0 0 6 0zM17.5 8l-3 6.5a3 3 0 0 0 6 0zM6.5 8h11" /></>);
export const Tag = mk(<><path d="M3.5 12.3V4.5a1 1 0 0 1 1-1h7.8l8.2 8.2a1 1 0 0 1 0 1.4l-6.9 6.9a1 1 0 0 1-1.4 0z" /><circle cx="8" cy="8" r="1.3" /></>);
export const Sparkle = mk(<><path d="M12 3.5c.6 4.2 2.3 5.9 6.5 6.5-4.2.6-5.9 2.3-6.5 6.5-.6-4.2-2.3-5.9-6.5-6.5 4.2-.6 5.9-2.3 6.5-6.5z" /><path d="M18.5 16v4M16.5 18h4" /></>);
export const Note = mk(<><path d="M5 4h10l4 4v12H5z" /><path d="M15 4v4h4M8.5 12h7M8.5 15.5h5" /></>);
export const Clock = mk(<><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>);
export const Image = mk(<><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="m4 17 5-4.5 4 3.5 3-2.5 4 3.5" /></>);
export const Wand = mk(<><path d="m4 20 11-11M14 4v2M19 9h-2M17.5 5.5 16 7M9 4l.5 1.5L11 6l-1.5.5L9 8l-.5-1.5L7 6l1.5-.5z" /></>);
export const Users = mk(<><circle cx="9" cy="8.5" r="3.2" /><path d="M3.5 19a5.5 5.5 0 0 1 11 0" /><path d="M15.5 5.5a3.2 3.2 0 0 1 0 6.1M17 13.6A5.5 5.5 0 0 1 20.5 19" /></>);
export const Trash = mk(<><path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1L17.5 7" /></>);
export const More = mk(<><circle cx="5.5" cy="12" r="1.3" fill="currentColor" /><circle cx="12" cy="12" r="1.3" fill="currentColor" /><circle cx="18.5" cy="12" r="1.3" fill="currentColor" /></>);
export const Undo = mk(<><path d="M9 14 4.5 9.5 9 5" /><path d="M4.5 9.5H14a5.5 5.5 0 0 1 0 11h-3" /></>);
export const Drop = mk(<path d="M12 3.5c3.5 4.4 5.8 7.6 5.8 10.6a5.8 5.8 0 0 1-11.6 0c0-3 2.3-6.2 5.8-10.6z" />);

/** Filled illustrative bean for placeholders (warm, not flat grey). */
export function BeanArt({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden focusable={false}>
      <g transform="rotate(38 24 24)">
        <ellipse cx="24" cy="24" rx="12.5" ry="17.5" fill="var(--bean)" />
        <ellipse cx="20.5" cy="18" rx="4" ry="7" fill="#fff" opacity=".08" />
      </g>
      <path d="M15.6 33.4c4-2.5 4.7-6.6 6.6-10.1 1.9-3.4 5.5-5.8 11-9.4" fill="none" stroke="var(--bean-cut)" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}
