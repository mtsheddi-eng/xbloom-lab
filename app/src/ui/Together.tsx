// «شربناه سوا»: who drank this cup with me. Each of them is asked for their own rating. Only the one who made the cup says it.
import { useState } from 'react';
import { shareBrew } from '../lib/outbox';
import { arError } from '../lib/errors';
import { useStore } from '../lib/store';
import { useToast } from './kit';
import * as I from './icons';

export function Together({ id, live }: { id: string; live?: boolean }) {
  const d = useStore(), toast = useToast(), b = d.brews.find(x => x.id === id);
  const [mine, setMine] = useState<string[] | null>(null);   // what I just tapped, before the server answers
  const on = mine ?? b?.shared_with ?? [];
  if (!d.others.length || !d.uid || (b && b.created_by !== d.uid)) return null;
  const tap = async (u: string) => {
    const next = on.includes(u) ? on.filter(x => x !== u) : [...on, u]; setMine(next);
    try { if (await shareBrew(d.uid!, id, next) === 'saved') { await d.reload(['brews']); setMine(m => m === next ? null : m); } if (!live && !on.includes(u)) toast(`يطلع التقييم عند ${d.profileOf(u)?.display_name ?? ''} بعد شوي`); }
    catch (e) { setMine(null); toast(arError(e), 'err'); }
  };
  const one = d.others.length === 1;
  return <div className={`tg${live ? ' c' : ''}`}>
    {!one && <span className="rt-q">مين شربه معك؟</span>}
    <div className="tg-l">{d.others.map(p => <button key={p.id} type="button" className="chip" aria-pressed={on.includes(p.id)} onClick={() => void tap(p.id)}>{on.includes(p.id) ? <I.Check size={16} /> : one ? <I.Users size={17} /> : null}{one ? <span>شربناه سوا، أنا و<bdi>{p.display_name}</bdi></span> : <bdi>{p.display_name}</bdi>}</button>)}</div>
  </div>;
}
