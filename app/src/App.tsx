import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { StoreProvider, useStore } from './lib/store';
import { ToastProvider, useRoute, go } from './ui/kit';
import { AuthScreen } from './screens/Auth';
import { OnboardScreen } from './screens/Onboard';
import { HomeScreen } from './screens/Home';
import { TastingSheet } from './screens/Rate';
import { supabase } from './lib/supabase';
import { CoffeeDetail, ArchivedCoffees } from './screens/Coffees';
import { ExperimentDetail, RecipeDetail, RecipesScreen } from './screens/Recipes';
import { BrewScreen } from './screens/BrewPage';
import { somethingWaits } from './lib/homeTasks';
import * as I from './ui/icons';
import { arrivesStill, forgetSteps, installSwipeBack } from './lib/swipeBack';
import { JoinGroup } from './screens/Groups';
import { isLive } from './lib/outbox';
import { logWho } from './lib/machineLog';
import { warmBags } from './lib/freeBag';
import { NavCup, NavSack } from './ui/navIcons';
// tab-bar icons ignore the generic size/strokeWidth props: each has its own tuned size
type TabIc = (p: { size?: number; strokeWidth?: number }) => JSX.Element;
const TCup: TabIc = () => <NavCup />;
const TSack: TabIc = () => <NavSack />;
// house/gear glyphs have built-in margins: sized so all four tab icons read the same visual size
const THouse: TabIc = p => <I.House size={30} strokeWidth={(p.strokeWidth ?? 1.75) * 22 / 30} />;
let SettingsNow: typeof import('./screens/Settings').SettingsScreen | null = null;   // once its file is here it opens like any page, with no spinner frame
const getSettings = () => import('./screens/Settings').then(m => { SettingsNow = m.SettingsScreen; return { default: m.SettingsScreen }; });
const SettingsScreen = lazy(getSettings);

// capture invite links before auth: #/join/<token>
(() => {
  const m = location.hash.match(/^#\/join\/([A-Za-z0-9_-]{24,})/);
  if (m) { try { localStorage.setItem('xbl-pending-invite', m[1]); } catch { /* */ } history.replaceState(null, '', location.pathname + '#/home'); /* keeps the base path */ }
})();

/** One screen. The build-up animation only plays right after arriving, never when data refreshes later. */
/** one short fade when a page opens; nothing is toggled afterwards (a late attribute change restarted animations: the page «moved» a second after opening) */
let firstPage = true;   // the first page is already there under the opening screen as it dissolves
function Page({ children }: { children: React.ReactNode }) {
  const [first] = useState(() => { const v = firstPage || arrivesStill(); firstPage = false; return v; });
  return <div className={`page${first ? ' first' : ''}`}>{children}</div>;
}

const RATE_AFTER_MS = 15 * 60000;

/** Background duties of a launched app: auto-confirms my brews 15 min after they start, and opens the rating sheet from a push notification link (?rate=<brew>). The rating reminder itself lives on the home screen only. */
function RatePrompt({ deepId }: { deepId?: string | null }) {
  const d = useStore();
  const [, tick] = useState(0);
  const [open, setOpen] = useState<string | null>(deepId ?? null);
  useEffect(() => { const h = setInterval(() => tick(x => x + 1), 30000); return () => clearInterval(h); }, []);
  useEffect(() => { if (deepId) setOpen(deepId); }, [deepId]);
  // the reminder may be about a cup of another group of mine: that group opens first
  const known = !!deepId && d.brews.some(b => b.id === deepId), many = d.households.length > 1;
  useEffect(() => { if (!deepId || known || !many || !d.loaded) return; void supabase.from('brew_sessions').select('household_id').eq('id', deepId).maybeSingle().then(({ data }) => { if (data && data.household_id !== d.household?.id) void d.switchGroup(data.household_id as string); }); }, [deepId, known, many, d.loaded]);   // eslint-disable-line react-hooks/exhaustive-deps
  // A brew still «pending» 15 min after it started is confirmed automatically (stock deducted; a short stock is zeroed). Only my own brews.
  const tried = useRef(new Set<string>());
  useEffect(() => {
    const t = Date.now();
    for (const b of d.brews) {
      if (b.status !== 'pending' || isLive(b) || b.created_by !== d.uid || tried.current.has(b.id) || t - new Date(b.created_at).getTime() < RATE_AFTER_MS) continue;
      tried.current.add(b.id);
      void (async () => { try { const { error } = await supabase.rpc('confirm_brew', { p_session_id: b.id, p_allow_shortfall: true }); if (error) throw error; await d.reload(['brews']); } catch { setTimeout(() => tried.current.delete(b.id), 60000); /* tried again in a minute */ } })();
    }
  });
  const sheetBrew = open ? d.brews.find(b => b.id === open) : undefined;
  return (<>
    {sheetBrew && <TastingSheet brew={sheetBrew} onClose={() => { setOpen(null); if (deepId) go('home'); }} />}
  </>);
}

function Shell() {
  useEffect(installSwipeBack, []);
  const d = useStore();
  const [route] = useRoute();
  const [update, setUpdate] = useState(false), [run, setRun] = useState(0);   // run: «حضّر» pressed inside «حضّر» starts again from the shelf
  useEffect(() => { const on = () => setUpdate(true); window.addEventListener('xbl-update', on); return () => window.removeEventListener('xbl-update', on); }, []);

  const navRef = useRef<HTMLDivElement>(null);
  const [navPos, setNavPos] = useState<{ x: number; y: number } | null>(null);
  const [navAnim, setNavAnim] = useState(false);
  const placeNav = () => {
    if (navRef.current && !navRef.current.offsetWidth) return;   // hidden while a cup is being prepared
    const nav = navRef.current, b = nav?.querySelector<HTMLElement>('button[aria-current="page"]'), pill = b?.querySelector<HTMLElement>('.pill');
    setNavPos(b && pill ? { x: b.offsetLeft + b.offsetWidth / 2, y: b.offsetTop + pill.offsetTop } : null);
  };
  useLayoutEffect(placeNav, [route.join("/"), d.ready, d.loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const r = requestAnimationFrame(() => setNavAnim(true)); window.addEventListener('resize', placeNav); return () => { cancelAnimationFrame(r); window.removeEventListener('resize', placeNav); }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => logWho(d.uid ?? null, d.household?.id ?? null), [d.uid, d.household?.id]);
  useEffect(() => { document.documentElement.lang = 'ar'; document.documentElement.dir = 'rtl'; }, []);
  // smart opening: a launch on the home screen with nothing waiting (no rating, no unconfirmed brew) opens straight on «حضّر».
  // The choice is made BEFORE anything shows, from the data saved on the phone (no waiting for the network), so the home never flashes first.
  const [launch, setLaunch] = useState<'deciding' | 'redirect' | 'done'>(() => { const h = location.hash.replace(/^#\/?/, ''); return h === '' || h === 'home' ? 'deciding' : 'done'; });
  // the redirect has landed on «حضّر»: from now on every page (the home tab too) shows normally
  useEffect(() => { if (launch === 'redirect' && (route[0] ?? '').startsWith('brew')) setLaunch('done'); }, [launch, route]);
  useEffect(() => {
    if (launch !== 'deciding') return;
    if (d.ready && !d.session) { setLaunch('done'); return; }
    if (d.loadFailed || (d.loaded && !d.household)) { setLaunch('done'); return; }
    if (!(d.loaded || d.fromCache) || !d.household || !d.uid) return;   // the data saved on the phone is enough to decide: no waiting for the network
    if (!somethingWaits(d, d.uid)) { location.replace(`${location.pathname}${location.search}#/brew`); setLaunch('redirect'); } else setLaunch('done');
  });

  // the bags are made ready behind the opening screen (they are kept on the phone: a moment), so names never stand on the shelf without them; a slow phone or network never holds the opening for more than 0.9 s
  const live = d.coffees.filter(c => !c.archived_at), pics = live.flatMap(c => c.photo_paths ?? []).join('|'), can = !!d.household && (d.loaded || d.fromCache);
  const [warm, setWarm] = useState(false);
  useEffect(() => { if (!can) return; const t = setTimeout(() => setWarm(true), 900); void warmBags(live).catch(() => undefined).then(() => setWarm(true)); return () => clearTimeout(t); }, [can, pics]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (!d.ready) return <Splash />;
  if (d.session && (launch === 'deciding' || (launch === 'redirect' && !(route[0] ?? '').startsWith('brew')))) return <Splash />;
  if (!d.session) return <AuthScreen />;
  if (!d.household) {
    if (!d.loaded) return <Splash />;
    if (d.loadFailed) return <div className="app center stack" style={{ paddingTop: '28vh', gap: 12, textAlign: 'center' }}>
      <b style={{ fontSize: 20 }}>ما قدرنا نفتح بياناتكم</b>
      <span className="muted">شيّك على الإنترنت وجرّب مرة ثانية. وصفاتكم محفوظة.</span>
      <button className="btn primary" onClick={() => void d.reload()}>جرّب مرة ثانية</button>
    </div>;
    return <OnboardScreen />;
  }

  if (can && !warm) return <Splash />;

  const [head, ...rest] = route;
  const [page, query = ''] = head.split('?');
  const params = new URLSearchParams(rest.length ? rest[rest.length - 1].split('?')[1] ?? '' : query);
  const sub = rest[0]?.split('?')[0];
  const brewProps = { coffeeId: params.get('coffee') ?? undefined, initialMode: params.get('src') ?? params.get('mode') ?? undefined, initialGoal: params.get('goal') ?? undefined,
    initialDose: params.get('dose') ? Number(params.get('dose')) : undefined, initialBrew: params.get('brew') ?? undefined, initialStrength: params.get('str') ? Number(params.get('str')) : undefined,
    recipeId: params.get('recipe') ?? undefined, rebrewId: params.get('rebrew') ?? params.get('next') ?? undefined, next: params.has('next'), withId: params.get('with') ?? undefined, addFirst: params.get('add') === '1', autoConfirm: params.get('go') === '1', initialWay: (params.get('way') as 'lab' | null) ?? undefined };
  let screen: JSX.Element; let tab = page;
  switch (page) {
    case 'coffees': screen = params.has('arch') ? <ArchivedCoffees /> : <Moved to="recipes" />; tab = 'recipes'; break;   // the living coffees stand on «حضّر» only
    case 'coffee': screen = <CoffeeDetail id={sub!} />; tab = 'recipes'; break;
    case 'recipes': screen = sub === 'new' ? <BrewScreen key={query + (rest[0] ?? '')} saveOnly {...brewProps} /> : <RecipesScreen key={query} exp={params.get('tab') === 'exp'} />; break;
    // old «recipe/…?brew=1» links: brewing always happens on «حضّر»
    case 'recipe': if (params.get('brew') === '1') { screen = <BrewScreen key={query + (rest[0] ?? '')} recipeId={sub} />; tab = 'brew'; break; }
      screen = <RecipeDetail key={query + (rest[0] ?? '')} id={sub!} improve={params.get('improve') === '1'} />; tab = 'recipes'; break;
    case 'exp': screen = <ExperimentDetail key={rest[0] ?? ''} id={sub!} />; tab = 'recipes'; break;
    case 'lab': case 'brew': screen = <BrewScreen key={`${query}${rest[0] ?? ''}|${run}`} {...brewProps} />; tab = 'brew'; break;
    case 'settings': screen = SettingsNow ? <SettingsNow key={sub ?? ''} section={sub} /> : <Suspense fallback={<div className="center muted" style={{ padding: 40 }}><span className="spinner" /></div>}><SettingsScreen key={sub ?? ''} section={sub} /></Suspense>; tab = 'settings'; break;
    default: screen = <HomeScreen />; tab = 'home';
  }

  return (<>
    <SplashOut />
    <main className="app">
      {update && <div className="banner info" style={{ alignItems: 'center' }}><span className="grow">نسخة جديدة من التطبيق جاهزة.</span><button className="btn sm primary" onClick={() => (window as unknown as { xblApplyUpdate: () => void }).xblApplyUpdate()}>تحديث</button></div>}
      {!d.online && <div className="banner offline"><I.Alert size={18} /><span>ما فيه إنترنت. تشوف آخر نسخة محفوظة، والتعديل ما ينحفظ الحين.</span></div>}
      <JoinGroup />
      <RatePrompt deepId={params.get('rate')} />
      <Page key={`${d.household.id}|${head}/${rest[0] ?? ''}`}>{screen}</Page>
    </main>
    <nav className="nav" aria-label="التنقل الرئيسي"><div className={`nav-in ${navAnim ? 'anim' : ''}`} ref={navRef}>
      {navPos && <i className="nav-ind" aria-hidden style={{ ['--nx' as string]: `${navPos.x}px`, ['--ny' as string]: `${navPos.y}px` }} />}
      {/* «حضّر» in the middle (most used) holds the shelf; «قهوتنا» is our recipes and our cups; settings open from the avatar on the home screen */}
      {([['home', THouse, 'الرئيسية'], ['brew', TCup, 'حضّر'], ['recipes', TSack, 'قهوتنا']] as const).map(([k, Ic, l]) =>
        k === 'brew'
          ? <button key={k} className="snap" aria-label={l} aria-current={tab === k ? 'page' : undefined} onClick={() => { if (location.hash === '#/brew') { forgetSteps(); history.replaceState({ ...history.state, s: undefined }, ''); setRun(x => x + 1); window.scrollTo(0, 0); } else go(k); }}><span className="fab"><Ic size={28} strokeWidth={2} /></span><em>{l}</em></button>
          : <button key={k} aria-label={l} aria-current={tab === k ? 'page' : undefined} onClick={() => { if (location.hash === `#/${k}`) window.scrollTo({ top: 0, behavior: 'smooth' }); else go(k); }}><span className="pill"><Ic size={22} strokeWidth={tab === k ? 2.1 : 1.75} /></span><em>{l}</em></button>)}
    </div></nav>
  </>);
}

/** an address from before that has a new home */
function Moved({ to }: { to: string }) { useEffect(() => go(to, true), [to]); return null; }

/** The same screen as the one in index.html (logo, same place, same size): from the first pixel until the first page there is ONE opening screen, never a logo followed by a bare spinner. */
function Splash() {
  // the logo only appears if the opening takes longer than ~0.6 s (a quick opening shows no logo at all, just the cream colour, then the page); the delay is counted from the real start of the page so the logo never restarts
  const st = { animationDelay: `${(0.6 - performance.now() / 1000).toFixed(3)}s` };
  // still waiting after ~4 s: say so, instead of a logo that looks stuck
  const [slow, setSlow] = useState(false);
  useEffect(() => { const t = setTimeout(() => setSlow(true), Math.max(400, 4000 - performance.now())); return () => clearTimeout(t); }, []);
  return <div id="splash"><img style={st} src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="" width="92" height="92" /><b style={st}>xBloom Lab</b>{slow && <small className="sp-slow" role="status">{navigator.onLine ? 'الإنترنت بطيء، لحظات…' : 'ما فيه إنترنت'}</small>}</div>;
}

/** The opening screen does not vanish: once, at launch, it dissolves over the first page while that page rises underneath (no cream gap between the two). */
let openingDissolve = true;
function SplashOut() {
  const [on, setOn] = useState(() => { const v = openingDissolve && performance.now() > 900; openingDissolve = false; return v; });
  useEffect(() => { if (!on) return; const t = setTimeout(() => setOn(false), 900); return () => clearTimeout(t); }, [on]);
  return on ? <div id="splash" className="splash-out" aria-hidden onAnimationEnd={e => { if (e.target === e.currentTarget) setOn(false); }}><img src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="" width="92" height="92" /><b>xBloom Lab</b></div> : null;
}

export default function App() {
  // warm the Settings chunk once the app is idle so opening it never shows a spinner
  useEffect(() => { const t = window.setTimeout(() => { void getSettings(); }, 1500); return () => window.clearTimeout(t); }, []);
  return <ToastProvider><StoreProvider><Shell /></StoreProvider></ToastProvider>;
}
