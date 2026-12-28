// «رحلتها معك»: my cups of one coffee as a line of stars, oldest on the right, each with what it changed from the one before it.
import { STAR_WORD } from '../domain/taste';
import type { Step } from '../lib/loop';
import { arCount } from '../lib/ar';
import { go } from '../ui/kit';

const W = 330, H = 128, top = 22, gap = 17;
export function Journey({ steps, won }: { steps: Step[]; won?: string }) {
  if (steps.length < 3) return null;   // two cups are not a line yet
  const best = Math.max(...steps.map(s => s.stars)), w = steps.findIndex(s => s.brewId === won), at = w >= 0 ? w : steps.reduce((k, s, i) => s.stars === best ? i : k, 0);
  const x = (i: number) => W - 36 - i * (W - 72) / (steps.length - 1), y = (n: number) => top + (5 - n) * gap;
  return <div className="card jl">
    <div className="jl-h"><b>رحلتها معك</b><small>{arCount(steps.length, { one: 'كوب', two: 'كوبين', few: 'أكواب', many: 'كوب' })}</small></div>
    <div className="jl-b"><svg viewBox={`0 0 ${W} ${H}`} aria-hidden>
      <path d={`M${steps.map((s, i) => `${x(i)} ${y(s.stars)}`).join('L')}`} fill="none" stroke="#C9A861" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
      {steps.map((s, i) => <button key={s.brewId} type="button" className={`jl-p${i === at ? ' on' : ''}`} style={{ left: `${x(i) / W * 100}%`, top: `${y(s.stars) / H * 100}%` }} aria-label={`${s.stars} من 5، ${STAR_WORD[s.stars]}، ${s.word}`} onClick={() => go(`exp/${s.brewId}`)}><i className="num">{s.stars}</i><small>{s.word}</small></button>)}
    </div></div>;
}
