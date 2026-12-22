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
export const Sun = mk(<><circle cx="12" cy="12" r="4.2" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></>);
export const Moon = mk(<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />);
export const Close = mk(<path d="M6 6l12 12M18 6 6 18" />);
export const Back = mk(<path d="M9 5l7 7-7 7" />); // RTL: "back" points right
export const Chevron = mk(<path d="M15 6l-6 6 6 6" />); // RTL: "forward/open" points left
export const Search = mk(<><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></>);
export const Star = ({ filled, ...p }: P & { filled?: boolean }) => <svg {...base(p.size ?? 22, p)} fill={filled ? 'currentColor' : 'none'}><path d="m12 3.6 2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.6 9.7l5.8-.8z" /></svg>;
/** a pin: «معتمدتي» */
export const Pin = ({ filled, ...p }: P & { filled?: boolean }) => { const Ic = filled ? PinF : PinO; return <Ic {...p} />; };
const PIN = 'M9 3.8h6l-.7 6.2 3 3.2v1.3H6.7v-1.3l3-3.2z', PinO = mk(<><path d={PIN} /><path d="M12 14.5V20.5" /></>), PinF = mk(<><path d={PIN} fill="currentColor" /><path d="M12 14.5V20.5" /></>);
export const Cup = mk(<><path d="M4.5 9h12v5.5a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5z" /><path d="M16.5 10.5h1.3a2.3 2.3 0 0 1 0 4.6h-1.6" /><path d="M9 3.5c-.6.8.6 1.5 0 2.5M12.5 3.5c-.6.8.6 1.5 0 2.5" /></>);
const FlameBase = mk(<g transform="translate(12 12) scale(1.3) translate(-12 -10.75)"><path vectorEffect="non-scaling-stroke" d="M12 3c.5 3-1.8 4.6-3 6.4-1.1 1.6-1.6 3-1.6 4.4A4.6 4.6 0 0 0 12 18.5a4.6 4.6 0 0 0 4.6-4.7c0-2.2-1.1-3.4-1.9-4.5-.2 1.2-.8 2-1.7 2.4.4-2.9-.2-5.9-1-8.7z" /></g>);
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
export const Bell = mk(<><path d="M6 17h12l-1.5-2v-4.5a4.5 4.5 0 0 0-9 0V15z" /><path d="M10 19.5a2 2 0 0 0 4 0" /></>);
export const Seal = mk(<><path d="M12 3l2.4 1.8 3-.2.9 2.9 2.5 1.7-1 2.8 1 2.8-2.5 1.7-.9 2.9-3-.2L12 21l-2.4-1.8-3 .2-.9-2.9-2.5-1.7 1-2.8-1-2.8 2.5-1.7.9-2.9 3 .2z" /><path d="M9 12l2 2 4-4" /></>);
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

// ── xBloom Lab's own set for the main navigation (same grid and stroke as the rest) ──
/** Home: rounded roof, arched door. */
export const House = mk(<><path d="M3.8 11.2 12 4.5l8.2 6.7" /><path d="M6 9.6v9.4a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V9.6" /><path d="M10 20v-3.6a2 2 0 0 1 4 0V20" /></>);
/** Coffee bag with a folded top and a bean on the front. */
export const BeanBag = mk(<>
  <path d="M6.6 8h10.8l.9 11.6a1.3 1.3 0 0 1-1.3 1.4H7a1.3 1.3 0 0 1-1.3-1.4z" />
  <path d="M7.4 8 8.3 3.6h7.4L16.6 8" /><path d="M9.6 5.8h4.8" />
  <ellipse cx="12" cy="14.4" rx="2.1" ry="3" transform="rotate(28 12 14.4)" /><path d="M10.9 16.6c.9-.7 1-1.5 1.3-2.3.3-.8.9-1.4 1.9-2.1" />
</>);
/** Scan the bag: viewfinder corners around a bean. */
export const ScanBean = mk(<>
  <path d="M4 8.2V5.6A1.6 1.6 0 0 1 5.6 4h2.6M15.8 4h2.6A1.6 1.6 0 0 1 20 5.6v2.6M20 15.8v2.6a1.6 1.6 0 0 1-1.6 1.6h-2.6M8.2 20H5.6A1.6 1.6 0 0 1 4 18.4v-2.6" />
  <ellipse cx="12" cy="12" rx="3" ry="4.3" transform="rotate(32 12 12)" /><path d="M10.2 15.1c1.2-.9 1.4-2 1.8-3.1.4-1.1 1.2-1.9 2.6-2.9" />
</>);
/** Recipe card: a drop and the lines of a recipe. */
export const RecipeCard = mk(<>
  <rect x="5" y="3.5" width="14" height="17" rx="2.4" />
  <path d="M12 7c1.5 1.9 2.4 3.1 2.4 4.3a2.4 2.4 0 0 1-4.8 0c0-1.2.9-2.4 2.4-4.3z" /><path d="M9 16.3h6" />
</>);
/** Pour-over dripper over a cup (the xBloom brew). */
/** «وصفاتنا»: the app's own mark as a line icon — a lab flask with a coffee bean and bubbles (our recipes are the lab's results). */
export const Lab = mk(<>
  <path d="M9.3 3h5.4" /><path d="M10.2 3v5.4L4.9 17.6a1.7 1.7 0 0 0 1.5 2.6h11.2a1.7 1.7 0 0 0 1.5-2.6L13.8 8.4V3" />
  <ellipse cx="12" cy="15.6" rx="2.7" ry="1.9" transform="rotate(-32 12 15.6)" /><path d="M10.6 16.6c.9-.4 1.9-1.6 2.6-2.5" />
  <circle cx="11.4" cy="10.6" r=".7" fill="currentColor" stroke="none" /><circle cx="12.8" cy="8.9" r=".5" fill="currentColor" stroke="none" />
</>);

/** «حضّر» everywhere: an abstract pour-over machine (body, arm, dripper, cup on the base). */
export const Dripper = mk(<>
  <rect x="15" y="2.25" width="6" height="19.5" rx="2.25" /><path d="M15 5.25H6.4a1.5 1.5 0 0 0-1.5 1.5v.4" /><path d="M3.75 8.6h6.75l-1.95 3.75h-2.85z" />
  <path d="M5.6 15.4h4.5V18a1.5 1.5 0 0 1-1.5 1.5H7.1A1.5 1.5 0 0 1 5.6 18z" /><path d="M2.6 21.75h18.4" /><circle cx="18" cy="7.5" r=".9" fill="currentColor" stroke="none" />
</>);

/** Hot cup illustration (mode switch). Colours come from the theme. */
export function HotArt({ size = 56, on = false, animate = false }: { size?: number; on?: boolean; animate?: boolean }) {
  return <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden focusable={false}>
    <g className="steam-wrap" fill="none" stroke={on ? 'var(--hot)' : 'var(--text-3, #9a8f83)'} strokeWidth="2.6" strokeLinecap="round" opacity={on ? 1 : .55}>
      <path d="M24 6c-2.6 3 2.6 5.2 0 8.6" className={on && animate ? 'steam s1' : ''} /><path d="M32 4c-2.6 3 2.6 5.6 0 9.4" className={on && animate ? 'steam s2' : ''} /><path d="M40 6c-2.6 3 2.6 5.2 0 8.6" className={on && animate ? 'steam s3' : ''} />
    </g>
    <path d="M14 22h36v16a14 14 0 0 1-14 14h-8a14 14 0 0 1-14-14z" fill={on ? 'var(--hot-bg)' : 'var(--surface)'} stroke={on ? 'var(--hot)' : 'var(--text-2)'} strokeWidth="2.6" strokeLinejoin="round" />
    <path d="M17 27h30v10a11 11 0 0 1-11 11h-8a11 11 0 0 1-11-11z" fill={on ? '#6b3f26' : '#b9a99a'} opacity={on ? .92 : .5} />
    <path d="M50 27h3.5a6 6 0 0 1 0 12H49" fill="none" stroke={on ? 'var(--hot)' : 'var(--text-2)'} strokeWidth="2.6" strokeLinecap="round" />
    <path d="M10 56h44" stroke={on ? 'var(--hot)' : 'var(--text-2)'} strokeWidth="2.6" strokeLinecap="round" opacity=".5" />
  </svg>;
}
/** Iced glass illustration: coffee over ice cubes. */
export function IcedArt({ size = 56, on = false }: { size?: number; on?: boolean }) {
  const ice = on ? 'var(--cold)' : 'var(--text-2)';
  return <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden focusable={false}>
    <path d="M16 8h32l-3.6 46.4a3 3 0 0 1-3 2.6H22.6a3 3 0 0 1-3-2.6z" fill={on ? 'var(--cold-bg)' : 'var(--surface)'} stroke={ice} strokeWidth="2.6" strokeLinejoin="round" />
    <path d="M18.4 24h27.2l-2.5 30H20.9z" fill={on ? '#6b3f26' : '#b9a99a'} opacity={on ? .9 : .5} />
    <g className={on ? 'ice-cubes on' : 'ice-cubes'} fill={on ? '#eaf3fa' : '#efe9e1'} stroke={ice} strokeWidth="2" strokeLinejoin="round" opacity={on ? 1 : .7}>
      <rect x="22" y="17" width="11" height="11" rx="2.4" transform="rotate(-12 27.5 22.5)" />
      <rect x="32" y="25" width="10" height="10" rx="2.2" transform="rotate(14 37 30)" />
      <rect x="24" y="33" width="9" height="9" rx="2" transform="rotate(-6 28.5 37.5)" />
    </g>
    <path d="M38 4l-4 16" stroke={ice} strokeWidth="2.6" strokeLinecap="round" />
  </svg>;
}

/** Placeholder for a coffee without a photo: a drawn bag, coloured per coffee so the shelf doesn't look the same everywhere. */
const BAG_COLORS = [['#b9643f', '#f3d9c9'], ['#6f8a5b', '#dde8d2'], ['#c4923a', '#f4e4c1'], ['#7d5a86', '#e7dbea'], ['#4f6f86', '#d6e3ec'], ['#a85563', '#f1d9dd']] as const;
export function BagArt({ seed = '', size = 40 }: { seed?: string; size?: number }) {
  let h = 0; for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const [c, bg] = BAG_COLORS[h % BAG_COLORS.length];
  return <svg width={size} height={size * 1.15} viewBox="0 0 40 46" aria-hidden focusable={false}>
    <ellipse cx="20" cy="43.5" rx="13" ry="2" fill="#000" opacity=".08" />
    <path d="M8.5 8.5h23l1.8 31.6a2 2 0 0 1-2 2.1H8.7a2 2 0 0 1-2-2.1z" fill={c} />
    <path d="M9.6 3.5h20.8l1.1 5H8.5z" fill={c} opacity=".75" />
    <path d="M8.5 8.5h23" stroke="#000" strokeOpacity=".12" strokeWidth="1" />
    <rect x="12" y="18" width="16" height="15" rx="2.5" fill={bg} />
    <ellipse cx="20" cy="25.5" rx="3.2" ry="4.6" transform="rotate(30 20 25.5)" fill={c} />
    <path d="M18.3 28.6c1.4-1 1.6-2.2 2-3.4.4-1.2 1.1-2.1 2.4-3" stroke={bg} strokeWidth="1.1" fill="none" strokeLinecap="round" />
    <circle cx="27" cy="13" r="1.6" fill={bg} opacity=".85" />
  </svg>;
}

/** The xBloom machine (for its connection status), so it never looks like a web link. */
export const Machine = mk(<>
  <rect x="5" y="3.5" width="14" height="17" rx="2.4" /><path d="M5 8.5h14" /><path d="M9.5 11.5h5l-1 3h-3z" />
  <path d="M8.5 17.2h7" /><circle cx="16.3" cy="6" r=".6" fill="currentColor" />
</>);
/** An outside assistant's reply (ChatGPT, Claude…), distinct from the in-app smart lab sparkle. */
export const Chat = mk(<>
  <path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5H11l-4.2 3.2V16.5H5A1.5 1.5 0 0 1 3.5 15V7A1.5 1.5 0 0 1 5 5.5z" />
  <path d="M8 10h8M8 13h5" />
</>);
/** Adjust a recipe (from a rating). */
export const Tune = mk(<><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>);

export const Play = ({ size, ...rest }: P) => <svg {...base(size, { ...rest, fill: 'currentColor', stroke: 'none' })}><path d="M8 5.6v12.8a1 1 0 0 0 1.5.86l10.3-6.4a1 1 0 0 0 0-1.72L9.5 4.74A1 1 0 0 0 8 5.6Z" /></svg>;
export const Swap = mk(<><path d="M7 4 3.5 7.5 7 11" /><path d="M3.5 7.5H18a2.5 2.5 0 0 1 2.5 2.5" /><path d="M17 13l3.5 3.5L17 20" /><path d="M20.5 16.5H6A2.5 2.5 0 0 1 3.5 14" /></>);

export const Flame = (p: P) => <span className="i-flame" style={{ display: 'inline-flex' }}><FlameBase {...p} /></span>;

export const Help = mk(<><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17v.01" /></>);
export const Out = mk(<><path d="M14 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4" /><path d="M10 8l-4 4 4 4M6 12h9" /></>);
export const User = mk(<><circle cx="12" cy="8" r="4" /><path d="M4.500 20c1.300-3.700 4.200-5.300 7.500-5.300s6.200 1.600 7.500 5.300" /></>);
export const Lock = mk(<><rect x="5" y="11" width="14" height="9" rx="2.500" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>);
