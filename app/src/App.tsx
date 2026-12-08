import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { StoreProvider, useStore } from './lib/store';
import { ToastProvider, useRoute, go } from './ui/kit';
import { AuthScreen } from './screens/Auth';
import { OnboardScreen } from './screens/Onboard';
import { HomeScreen } from './screens/Home';
import { TastingSheet } from './screens/Brew';
import { hiddenRatings, hideRating } from './lib/rateHide';
import { supabase } from './lib/supabase';
import { CoffeeDetail, CoffeeForm, CoffeesScreen } from './screens/Coffees';
import { AddRecipeScreen, RecipeDetail, RecipesScreen } from './screens/Recipes';
import * as I from './ui/icons';
const SettingsScreen = lazy(() => import('./screens/Settings').then(m => ({ default: m.SettingsScreen })));

// capture invite links before auth: #/join/<token>
(() => {
  const m = location.hash.match(/^#\/join\/([A-Za-z0-9_-]{24,})/);
  if (m) { try { localStorage.setItem('xbl-pending-invite', m[1]); } catch { /* */ } history.replaceState(null, '', location.pathname + '#/home'); /* keeps the base path */ }
})();

/** One screen. The build-up animation only plays right after arriving, never when data refreshes later. */
function Page({ children }: { children: React.ReactNode }) {
  const [entering, setEntering] = useState(true);
  useEffect(() => { const h = setTimeout(() => setEntering(false), 1300); return () => clearTimeout(h); }, []);
  return <div className="page" data-enter={entering || undefined}>{children}</div>;
}

const RATE_AFTER_MS = 15 * 60000, RATE_UNTIL_MS = 12 * 3600000;

/** 15 min after a brew: «قيّم قهوتك» on any screen (once per brew; × hides it). Also opens from a push notification link (?rate=<brew>). */
function RatePrompt({ deepId, onHome }: { deepId?: string | null; onHome?: boolean }) {
  const d = useStore();
  const [, tick] = useState(0);
  const [open, setOpen] = useState<string | null>(deepId ?? null);
  useEffect(() => { const h = setInterval(() => tick(x => x + 1), 30000); return () => clearInterval(h); }, []);
  useEffect(() => { if (deepId) setOpen(deepId); }, [deepId]);
  // A brew still «pending» 15 min after it started is confirmed automatically (stock deducted; a short stock is zeroed). Only my own brews.
  const tried = useRef(new Set<string>());
  useEffect(() => {
    const t = Date.now();
    for (const b of d.brews) {
      if (b.status !== 'pending' || b.created_by !== d.uid || tried.current.has(b.id) || t - new Date(b.created_at).getTime() < RATE_AFTER_MS) continue;
      tried.current.add(b.id);
      void (async () => { try { const { error } = await supabase.rpc('confirm_brew', { p_session_id: b.id, p_allow_shortfall: true }); if (!error) await d.reload(['brews', 'lots']); } catch { /* retried on next launch */ } })();
    }
  });
  const gone = hiddenRatings();
  const now = Date.now();
  const due = d.brews.find(b => b.created_by === d.uid && b.status === 'brewed' && !gone.includes(b.id)
    && now - new Date(b.created_at).getTime() >= RATE_AFTER_MS && now - new Date(b.created_at).getTime() < RATE_UNTIL_MS
    && !d.tastings.some(t => t.brew_session_id === b.id && t.user_id === d.uid));
  const sheetBrew = open ? d.brews.find(b => b.id === open) : undefined;
  const hide = (id: string) => { hideRating(id); tick(x => x + 1); };
  const title = (b: { recipe_id: string }) => d.recipes.find(r => r.id === b.recipe_id)?.title;
  return (<>
    {due && !sheetBrew && !onHome && <div className="banner info rate-prompt" role="status" style={{ alignItems: 'center' }}>
      <I.Note size={18} /><button className="grow link-btn" style={{ textAlign: 'start', minHeight: 0 }} onClick={() => setOpen(due.id)}>قيّم «{title(due)}» ونعدّلها لك</button>
      <button className="row-x" aria-label="إخفاء" onClick={() => hide(due.id)}><I.Close size={16} /></button></div>}
    {sheetBrew && <TastingSheet brew={sheetBrew} onClose={() => { setOpen(null); if (deepId) go('home'); }} />}
  </>);
}

function Shell() {
  const d = useStore();
  const [route] = useRoute();
  const [update, setUpdate] = useState(false);
  const [bag, setBag] = useState<File[] | null>(null); // centre camera: snap the bag → coffee saved → suggested recipe
  useEffect(() => { const on = () => setUpdate(true); window.addEventListener('xbl-update', on); return () => window.removeEventListener('xbl-update', on); }, []);

  const navRef = useRef<HTMLDivElement>(null);
  const [navPos, setNavPos] = useState<{ x: number; y: number } | null>(null);
  const [navAnim, setNavAnim] = useState(false);
  const placeNav = () => {
    const nav = navRef.current, b = nav?.querySelector<HTMLElement>('button[aria-current="page"]'), pill = b?.querySelector<HTMLElement>('.pill');
    setNavPos(b && pill ? { x: b.offsetLeft + b.offsetWidth / 2, y: b.offsetTop + pill.offsetTop } : null);
  };
  useLayoutEffect(placeNav, [route.join("/"), d.ready, d.loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const r = requestAnimationFrame(() => setNavAnim(true)); window.addEventListener('resize', placeNav); return () => { cancelAnimationFrame(r); window.removeEventListener('resize', placeNav); }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { document.documentElement.lang = 'ar'; document.documentElement.dir = 'rtl'; }, []);

  if (!d.ready) return <div className="app center muted" style={{ paddingTop: '40vh' }}><span className="spinner" /></div>;
  if (!d.session) return <AuthScreen />;
  if (!d.household) {
    if (!d.loaded) return <div className="app center muted" style={{ paddingTop: '40vh' }}><span className="spinner" /></div>;
    return <OnboardScreen />;
  }

  const [head, ...rest] = route;
  const [page, query = ''] = head.split('?');
  const params = new URLSearchParams(rest.length ? rest[rest.length - 1].split('?')[1] ?? '' : query);
  const sub = rest[0]?.split('?')[0];
  const brewProps = { coffeeId: params.get('coffee') ?? undefined, initialMode: params.get('src') ?? params.get('mode') ?? undefined, initialGoal: params.get('goal') ?? undefined,
    initialDose: params.get('dose') ? Number(params.get('dose')) : undefined, initialBrew: params.get('brew') ?? undefined, initialStrength: params.get('str') ? Number(params.get('str')) : undefined };
  let screen: JSX.Element; let tab = page;
  switch (page) {
    case 'coffees': screen = <CoffeesScreen key={query} autoAdd={params.get('add') === '1'} />; break;
    case 'coffee': screen = <CoffeeDetail id={sub!} />; tab = 'coffees'; break;
    case 'recipes': screen = sub === 'new' ? <AddRecipeScreen key={query + (rest[0] ?? '')} saveOnly {...brewProps} /> : <RecipesScreen />; break;
    case 'recipe': screen = <RecipeDetail key={query + (rest[0] ?? '')} id={sub!} autoBrew={params.get('brew') === '1'} improve={params.get('improve') === '1'} />; tab = 'recipes'; break;
    case 'lab': case 'brew': screen = <AddRecipeScreen key={query + (rest[0] ?? '')} {...brewProps} />; tab = 'brew'; break;
    case 'settings': screen = <Suspense fallback={<div className="center muted" style={{ padding: 40 }}><span className="spinner" /></div>}><SettingsScreen /></Suspense>; tab = 'home'; break;
    default: screen = <HomeScreen />; tab = 'home';
  }

  return (<>
    <main className="app">
      {update && <div className="banner info" style={{ alignItems: 'center' }}><span className="grow">نسخة جديدة من التطبيق جاهزة.</span><button className="btn sm primary" onClick={() => (window as unknown as { xblApplyUpdate: () => void }).xblApplyUpdate()}>تحديث</button></div>}
      {!d.online && <div className="banner offline"><I.Alert size={18} /><span>غير متصل — تعرض آخر بيانات محفوظة. أي تعديل لن يُحفظ حتى يعود الاتصال.</span></div>}
      {d.online && d.fromCache && <div className="banner info"><span className="spinner" /> جارٍ التحديث…</div>}
      <RatePrompt deepId={params.get('rate')} onHome={tab === 'home' && head !== 'settings'} />
      <Page key={`${head}/${rest[0] ?? ''}`}>{screen}</Page>
    </main>
    <nav className="nav" aria-label="التنقل الرئيسي"><div className={`nav-in ${navAnim ? 'anim' : ''}`} ref={navRef}>
      {navPos && <i className="nav-ind" aria-hidden style={{ ['--nx' as string]: `${navPos.x}px`, ['--ny' as string]: `${navPos.y}px` }} />}
      {([['home', I.House, 'الرئيسية'], ['coffees', I.BeanBag, 'محاصيلنا'], ['snap', I.ScanBean, 'صوّر'], ['recipes', I.RecipeCard, 'وصفاتنا'], ['brew', I.Dripper, 'حضّر']] as const).map(([k, Ic, l]) =>
        k === 'snap'
          ? <label key={k} className="snap" aria-label="صوّر كيس البن"><span className="fab"><Ic size={26} strokeWidth={2} /></span><span>{l}</span>
              <input type="file" accept="image/*" onChange={e => { const f = [...(e.target.files ?? [])].filter(x => x.type.startsWith('image/')); e.target.value = ''; if (f.length) setBag(f); }} /></label>
          : <button key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => go(k)}><span className="pill"><Ic size={22} strokeWidth={tab === k ? 2.1 : 1.75} /></span>{l}</button>)}
    </div></nav>
    <CoffeeForm open={!!bag} onClose={() => setBag(null)} initialPhotos={bag ?? undefined} saveLabel="احفظ واقترح وصفة"
      onCreated={id => { setBag(null); go(`brew?coffee=${id}&src=ref`); }} />
  </>);
}

export default function App() {
  return <ToastProvider><StoreProvider><Shell /></StoreProvider></ToastProvider>;
}
