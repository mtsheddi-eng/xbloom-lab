import { useEffect, useState } from 'react';
import { StoreProvider, useStore } from './lib/store';
import { ToastProvider, useRoute, go } from './ui/kit';
import { AuthScreen } from './screens/Auth';
import { OnboardScreen } from './screens/Onboard';
import { HomeScreen } from './screens/Home';
import { CoffeeDetail, CoffeesScreen } from './screens/Coffees';
import { AddRecipeScreen, RecipeDetail, RecipesScreen } from './screens/Recipes';
import * as I from './ui/icons';
import { SettingsScreen } from './screens/Settings';

// capture invite links before auth: #/join/<token>
(() => {
  const m = location.hash.match(/^#\/join\/([A-Za-z0-9_-]{24,})/);
  if (m) { try { localStorage.setItem('xbl-pending-invite', m[1]); } catch { /* */ } history.replaceState(null, '', location.pathname + '#/home'); /* keeps the base path */ }
})();

function Shell() {
  const d = useStore();
  const [route] = useRoute();
  const [update, setUpdate] = useState(false);
  useEffect(() => { const on = () => setUpdate(true); window.addEventListener('xbl-update', on); return () => window.removeEventListener('xbl-update', on); }, []);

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
    case 'recipe': screen = <RecipeDetail key={query + (rest[0] ?? '')} id={sub!} autoBrew={params.get('brew') === '1'} />; tab = 'recipes'; break;
    case 'lab': case 'brew': screen = <AddRecipeScreen key={query + (rest[0] ?? '')} {...brewProps} />; tab = 'brew'; break;
    case 'settings': screen = <SettingsScreen />; tab = 'home'; break;
    default: screen = <HomeScreen />; tab = 'home';
  }

  return (<>
    <main className="app">
      {update && <div className="banner info" style={{ alignItems: 'center' }}><span className="grow">نسخة جديدة من التطبيق جاهزة.</span><button className="btn sm primary" onClick={() => (window as unknown as { xblApplyUpdate: () => void }).xblApplyUpdate()}>تحديث</button></div>}
      {!d.online && <div className="banner offline"><I.Alert size={18} /><span>غير متصل — تعرض آخر بيانات محفوظة. أي تعديل لن يُحفظ حتى يعود الاتصال.</span></div>}
      {d.online && d.fromCache && <div className="banner info"><span className="spinner" /> جارٍ التحديث…</div>}
      {screen}
    </main>
    <nav className="nav" aria-label="التنقل الرئيسي"><div className="nav-in">
      {([['home', I.Home, 'الرئيسية'], ['coffees', I.Bean, 'محاصيلنا'], ['recipes', I.Book, 'وصفاتنا'], ['brew', I.Cup, 'حضّر']] as const).map(([k, Ic, l]) =>
        <button key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => go(k)}><span className="pill"><Ic size={22} strokeWidth={tab === k ? 2.1 : 1.75} /></span>{l}</button>)}
    </div></nav>
  </>);
}

export default function App() {
  return <ToastProvider><StoreProvider><Shell /></StoreProvider></ToastProvider>;
}
