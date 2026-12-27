// «المجموعات»: the group on screen, moving between groups, a new one, and joining one from a link while signed in.
import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useStore } from '../lib/store';
import { peopleLine } from '../lib/group';
import { machine } from '../machine/store';
import { Field, Sheet, copyText, go, shareOrCopy, useAction, useToast } from '../ui/kit';
import * as I from '../ui/icons';
import { clearInvite, readInvite } from './Onboard';

export const inviteLink = (token: string) => `${location.origin}${import.meta.env.BASE_URL}#/join/${token}`;
export const inviteText = (group: string) => `انضم لمجموعة «${group}» في xBloom Lab. الرابط لشخص واحد، وينتهي بعد 3 أيام`;

/** the button next to my name on the home screen + its sheet */
export function GroupSwitch() {
  const d = useStore(), toast = useToast(), { busy, run } = useAction();
  const [open, setOpen] = useState(false), [form, setForm] = useState(false), [name, setName] = useState(''), [made, setMade] = useState<{ id: string; name: string; url: string } | null>(null), [going, setGoing] = useState<string | null>(null);
  const first = d.households[0]?.id;
  const icon = (id: string) => !first || id === first ? <I.House size={20} /> : <I.Users size={20} />;
  const names = (id: string) => d.allMembers.filter(m => m.household_id === id && m.user_id !== d.uid).map(m => d.profileOf(m.user_id)?.display_name).filter(Boolean) as string[];
  const close = () => { if (made) { void pick(made.id); return; } setOpen(false); setTimeout(() => { setForm(false); setMade(null); setName(''); }, 300); };
  const pick = async (id: string) => {
    if (id === d.household?.id) { close(); return; }
    if (machine.busy()) { toast('الجهاز يحضّر الحين. بدّل بعد ما يخلص.', 'err'); return; }
    setGoing(id); const ok = await d.switchGroup(id); setGoing(null);
    if (ok) { setOpen(false); go('home', true); } else toast('ما قدرنا نفتحها. شيّك على الإنترنت.', 'err');
  };
  const create = () => run(async () => {
    const n = name.trim();
    const { data: id, error } = await supabase.rpc('create_group', { p_name: n }); if (error) throw error;
    const { data: tok, error: e2 } = await supabase.rpc('create_invite', { p_hours: 72, p_household: id });
    await d.reload();   // the page changes to the new group when this sheet closes (it would take the link away with it)
    setForm(false); setMade({ id: id as string, name: n, url: e2 ? '' : inviteLink(tok as string) });
  });
  const send = async () => { if (!made) return; if (await shareOrCopy({ title: 'xBloom Lab', text: inviteText(made.name), url: made.url }) === 'copied') toast('نسخنا رابط الدعوة'); };
  return <>
    <button type="button" className="gsw" aria-haspopup="dialog" aria-label={`المجموعة: ${d.household?.name}. تبديل`} onClick={() => setOpen(true)}>{d.household && icon(d.household.id)}<span>{d.household?.name}</span><I.Chevron size={14} /></button>
    <Sheet open={open} onClose={close} title={made ? made.name : 'المجموعات'} dirty={form && !!name.trim() && !busy}>
      {made ? <div className="stack">
        <p style={{ margin: 0 }}>المجموعة جاهزة. {made.url ? 'أرسل الرابط لصديقك عشان ينضم.' : 'أرسل الدعوة من الإعدادات.'}</p>
        {made.url && <><button className="btn primary big block" onClick={() => void send()}><I.Share size={18} />أرسل الدعوة</button>
          <button className="btn block" onClick={async () => { await copyText(made.url); toast('نسخناه'); }}><I.Copy size={18} />انسخ الرابط</button>
          <small className="muted">الرابط لشخص واحد، وينتهي بعد 3 أيام. تقدر ترسل غيره من الإعدادات.</small></>}
        <button className="btn ghost block" disabled={!!going} onClick={close}>{going ? <span className="spinner" /> : `افتح «${made.name}»`}</button>
      </div> : <>
        <div className="gl">{d.households.map(h => <button key={h.id} type="button" aria-current={h.id === d.household?.id ? 'true' : undefined} disabled={!!going} onClick={() => void pick(h.id)}>
          <span className="gl-i">{icon(h.id)}</span><span className="grow"><b dir="auto">{h.name}</b><small>{peopleLine(names(h.id))}</small></span>
          {going === h.id ? <span className="spinner" /> : h.id === d.household?.id && <I.Check size={20} />}</button>)}
          {!form && <button type="button" onClick={() => setForm(true)}><span className="gl-i"><I.Plus size={20} /></span><b className="grow">مجموعة جديدة</b></button>}
        </div>
        {form && <div className="stack gl-f">
          <Field label="اسم المجموعة"><input autoFocus value={name} maxLength={30} placeholder="مثلًا: الربع" enterKeyHint="done" onChange={e => setName(e.target.value)} /></Field>
          <button className="btn primary big block" disabled={busy || !name.trim()} onClick={() => void create()}>{busy ? <span className="spinner" /> : 'سوّها وجهّز الدعوة'}</button>
          <small className="muted">لها محاصيلها ووصفاتها وتجاربها. اللي في مجموعاتك الثانية ما يشوفونها.</small>
        </div>}
      </>}
    </Sheet>
  </>;
}

/** an invitation opened by someone who is already in the app */
export function JoinGroup() {
  const d = useStore(), { busy, run } = useAction();
  const [tok, setTok] = useState(readInvite), [name, setName] = useState<string | null>(null);
  useEffect(() => { if (tok) void supabase.rpc('invite_name', { p_token: tok }).then(({ data }) => setName((data as string) ?? null)); }, [tok]);
  const drop = () => { clearInvite(); setTok(null); };
  const join = () => run(async () => {
    const { data, error } = await supabase.rpc('accept_invite', { p_token: tok, p_display_name: null });
    if (error) { drop(); throw error; }
    drop(); await d.switchGroup(data as string); go('home', true);
  }, 'انضميت للمجموعة');
  return <Sheet open={!!tok} onClose={drop} title="دعوة لمجموعة" footer={<div className="row"><button className="btn ghost" disabled={busy} onClick={drop}>مو الحين</button><button className="btn primary grow" disabled={busy} onClick={() => void join()}>{busy ? <span className="spinner" /> : 'انضم'}</button></div>}>
    <p style={{ margin: 0 }}>{name ? <>دعوة للانضمام لمجموعة <b dir="auto">«{name}»</b>.</> : 'وصلتك دعوة لمجموعة.'} مجموعاتك الحالية تبقى مثل ما هي، وتبدّل بينها من الرئيسية.</p>
  </Sheet>;
}
