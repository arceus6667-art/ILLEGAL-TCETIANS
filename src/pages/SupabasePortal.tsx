import { createClient, type Session } from '@supabase/supabase-js';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { SupabaseWallet } from '../components/SupabaseWallet';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { IntroPreloader, shouldBypassIntro } from '../components/IntroPreloader';
import { isVerifiedStudentEmail, validateAllSocialLinks } from '../lib/validation';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const db = url && key ? createClient(url, key, { auth: { flowType: 'pkce' } }) : null;
type Profile = { display_name: string; theme: string; linkedin: string; instagram: string; facebook: string; reddit: string };
type Service = { id: string; title: string; price_coins: number | null };
type Order = { id: string; service_id: string; status: string; total_coins: number; partner_id: string | null; partner_share_paise: number };
type Enrollment = { user_id: string; branch: string; academic_year: number | null; status: string };
type Department = { code: string; name: string; category: string };
const blankProfile: Profile = { display_name: '', theme: 'system', linkedin: '', instagram: '', facebook: '', reddit: '' };
const tabs = ['Services','Orders','Wallet','Profile','Partner'] as const;

export default function SupabasePortal() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [access, setAccess] = useState('');
  const [intro, setIntro] = useState(() => !window.location.hash && !shouldBypassIntro(window.location.pathname, window.location.search));
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<(typeof tabs)[number]>(() => location.pathname === '/wallet' ? 'Wallet' : 'Services');
  const [profile, setProfile] = useState<Profile>(blankProfile);
  const [services, setServices] = useState<Service[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [partnerId, setPartnerId] = useState('');
  const [balance, setBalance] = useState(0);
  const [checkout, setCheckout] = useState<{ service: Service; key: string } | null>(null);
  const [subject, setSubject] = useState('');
  const finishIntro = useCallback(() => setIntro(false), []);
  const userId = session?.user.id;

  useEffect(() => {
    if (!db) return;
    const { data: { subscription } } = db.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      setReady(true);
    });
    return () => subscription.unsubscribe();
  }, []);

  const refresh = useCallback(async () => {
    if (!db || !userId) return;
    const role = await db.rpc('tcet_access');
    if (role.error) throw role.error;
    setAccess(role.data);
    if (role.data === 'admin') {
      const result = await db.from('tcet_enrollment').select('user_id,branch,academic_year,status').order('created_at', { ascending: false });
      if (result.error) throw result.error;
      setEnrollments(result.data);
    } else if (role.data === 'student') {
      const result = await db.from('tcet_departments').select('code,name,category').order('sort_order');
      if (result.error) throw result.error;
      setDepartments(result.data);
    } else if (role.data === 'approved') {
      const [catalog, self, partner, wallet, purchases] = await Promise.all([
        db.from('tcet_services').select('id,title,price_coins').order('sort_order'),
        db.from('tcet_profiles').select('display_name,theme,linkedin,instagram,facebook,reddit').eq('user_id', userId).maybeSingle(),
        db.from('tcet_partners').select('partner_id').eq('user_id', userId).maybeSingle(),
        db.from('tcet_wallets').select('balance_coins').eq('user_id', userId).maybeSingle(),
        db.from('tcet_orders').select('id,service_id,status,total_coins,partner_id,partner_share_paise').order('created_at',{ascending:false}),
      ]);
      const error = [catalog,self,partner,wallet,purchases].find((entry) => entry.error)?.error;
      if (error) throw error;
      setServices(catalog.data ?? []);
      setProfile(self.data ?? blankProfile);
      setPartnerId(partner.data?.partner_id ?? '');
      setBalance(wallet.data?.balance_coins ?? 0);
      setOrders(purchases.data ?? []);
    }
  }, [userId]);

  function showError(error: unknown) {
    setMessage(error && typeof error === 'object' && 'message' in error ? String(error.message) : 'The request could not be completed.');
  }

  useEffect(() => {
    setAccess('');
    setProfile(blankProfile);
    setPartnerId('');
    setOrders([]);
    setServices([]);
    setBalance(0);
    setEnrollments([]);
    setCheckout(null);
    void refresh().catch(showError);
  }, [refresh]);

  useEffect(() => {
    const root = document.documentElement;
    const theme = profile.theme === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : profile.theme;
    root.dataset.theme = theme;
    root.classList.toggle('dark', theme !== 'light');
  }, [profile.theme]);

  async function action(run: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    try { await run(); } catch (error) { showError(error); } finally { setBusy(false); }
  }

  function authenticate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db) return;
    const institutionEmail = email.trim().toLowerCase();
    if (!isVerifiedStudentEmail(institutionEmail, true)) return setMessage('Use your @tcetmumbai.in email.');
    const client = db;
    void action(async () => {
      const result = register
        ? await client.auth.signUp({email:institutionEmail,password,options:{emailRedirectTo:location.origin}})
        : await client.auth.signInWithPassword({email:institutionEmail,password});
      if (result.error) throw result.error;
      if (register && !result.data.session) setMessage('Check your TCET inbox for the verification link.');
    });
  }

  if (!db) return <main className="login-layout"><div className="login-panel"><h1 className="text-2xl font-bold">ILLEGAL TCETIANS</h1><p>Supabase connection is awaiting configuration.</p></div></main>;
  const client = db;
  const signOut = () => void action(async () => { const {error} = await client.auth.signOut(); if (error) throw error; });
  if (!session) return (
    <main className="login-layout">
      {ready && intro && <IntroPreloader onComplete={finishIntro} />}
      <div className="login-panel" inert={ready && intro}>
        <div className="login-brand"><span className="brand-mark brand-mark-large"><img src="/brand/mascot.webp" alt="" /></span>ILLEGAL<br/>TCETIANS</div>
        <div className="login-toggle"><button aria-pressed={!register} onClick={() => setRegister(false)}>Sign in</button><button aria-pressed={register} onClick={() => setRegister(true)}>Register</button></div>
        <form className="login-form" onSubmit={authenticate}>
          <label>TCET email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@tcetmumbai.in" /></label>
          <label>Password<input type="password" required minLength={6} autoComplete={register ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          <button className="primary-action" disabled={busy}>{register ? 'Create account' : 'Sign in'}</button>
        </form>
        <div className="login-divider">or</div>
        <GoogleSignInButton fullWidth loading={busy} onClick={() => void action(async () => {
          const {error} = await client.auth.signInWithOAuth({provider:'google',options:{redirectTo:location.origin,queryParams:{prompt:'select_account'}}});
          if (error) throw error;
        })} />
        <div className="login-note"><p>Independent DED SHANA service for TCET students</p><p>Only @tcetmumbai.in accounts can sign in as students.</p></div>
        {message && <p className="mt-4 text-sm" role="status">{message}</p>}
      </div>
    </main>
  );

  return (
    <main className="mx-auto min-h-dvh max-w-3xl space-y-4 px-4 py-6 pb-24">
      <header className="flex items-center justify-between gap-4"><h1 className="font-bold">ILLEGAL TCETIANS</h1><button className="portal-link" onClick={signOut}>Sign out</button></header>
      {message && <p className="portal-card text-sm" role="status">{message}</p>}
      {!access && <p>Checking access…</p>}
      {access === 'ineligible' && <p>Sign in with a verified TCET email. The admin account must use Google.</p>}
      {access === 'student' && <form className="portal-card space-y-3" onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void action(async () => {
          const {error} = await client.rpc('tcet_complete_onboarding', {
            p_year: Number(form.get('year')),
            p_department: form.get('department'),
          });
          if (error) throw error;
          await refresh();
        });
      }}>
        <h2 className="font-bold">Complete your student profile</h2>
        <label className="block">Year<select className="catalog-input" name="year" required defaultValue="">
          <option value="" disabled>Select your year</option>
          {[1, 2, 3, 4].map((year) => <option key={year} value={year}>Year {year}</option>)}
        </select></label>
        <label className="block">Department or programme<select className="catalog-input" name="department" required defaultValue="">
          <option value="" disabled>Select your department</option>
          {[...new Set(departments.map((department) => department.category))].map((category) => (
            <optgroup key={category} label={category}>
              {departments.filter((department) => department.category === category).map((department) =>
                <option key={department.code} value={department.code}>{department.name}</option>)}
            </optgroup>
          ))}
        </select></label>
        <button className="primary-action" disabled={busy || !departments.length}>Continue to services</button>
      </form>}
      {access === 'suspended' && <p className="portal-card">Your student access is suspended.</p>}
      {access === 'admin' && <section className="portal-card space-y-3"><h2 className="font-bold">Admin · Enrollment</h2>
        {enrollments.length === 0 && <p>No enrollment requests.</p>}
        {enrollments.map((item) => <div className="portal-line flex-wrap" key={item.user_id}>
          <p className="grow">{item.branch}{item.academic_year ? ` · Year ${item.academic_year}` : ''}</p>
          <select className="rounded border p-2" aria-label="Enrollment status" value={item.status} disabled={busy} onChange={(event) => {
            const status = event.target.value;
            void action(async () => {
              const {error} = await client.from('tcet_enrollment').update({status}).eq('user_id',item.user_id);
              if (error) throw error;
              await refresh();
            });
          }}>{['pending','approved','rejected','suspended'].map((status) => <option key={status}>{status}</option>)}</select>
        </div>)}
      </section>}
      {access === 'approved' && <>
        <nav aria-label="Portal navigation" className="grid grid-cols-5 gap-1 border-b pb-2">
          {tabs.map((name) => <button key={name} aria-pressed={tab===name} className="min-h-11 text-xs font-semibold aria-pressed:text-[var(--app-accent)]" onClick={() => {setTab(name);setCheckout(null);}}>{name==='Partner'&&!partnerId?'Join as a Partner':name}</button>)}
        </nav>
        <h2 className="text-2xl font-bold">{checkout ? 'Checkout' : tab}</h2>
        {tab==='Services' && (checkout ? <form className="portal-card space-y-3" onSubmit={(event) => {
          event.preventDefault();
          void action(async () => {
            const {error} = await client.rpc('tcet_place_standard',{p_service:checkout.service.id,p_detail:subject,p_key:checkout.key});
            if (error) throw error;
            setCheckout(null); setTab('Orders'); await refresh();
          });
        }}><p>{checkout.service.title} · {checkout.service.price_coins} coins</p><label>Subject<input className="catalog-input" required maxLength={500} value={subject} onChange={(event) => setSubject(event.target.value)}/></label><button className="primary-action" disabled={busy}>Place order</button></form>
        : <div className="catalog-list">{services.map((service) => <button key={service.id} className="catalog-row w-full text-left" onClick={() => {
          if (!['maths','egd'].includes(service.id)) return setMessage('Quote-based checkout is awaiting migration.');
          setCheckout({service,key:crypto.randomUUID()});setSubject('');
        }}><span className="grow">{service.title}</span><span>{service.price_coins === null ? 'Quote' : service.price_coins + ' coins'}</span></button>)}</div>)}
        {tab==='Orders' && <section className="portal-card">{orders.length ? orders.map((order) => <p className="portal-line" key={order.id}>{services.find((service) => service.id === order.service_id)?.title ?? order.service_id} · {order.status} · {order.total_coins} coins</p>) : <p>No orders yet.</p>}</section>}
        {tab==='Wallet' && <SupabaseWallet client={client} balance={balance} refresh={refresh} />}
        {tab==='Partner' && <section className="portal-card space-y-3">{partnerId ? <><p>Partner ID <strong>{partnerId}</strong></p><p>60% of each completed job’s service price</p><p>WhatsApp invite is awaiting setup.</p><button className="portal-link" onClick={() => setTab('Services')}>Switch to Student</button></> :
          <button className="primary-action" disabled={busy} onClick={() => void action(async () => {
            const {error} = await client.from('tcet_partners').insert({user_id:userId});
            if (error && error.code!=='23505') throw error;
            await refresh();
          })}>Join as a Partner</button>}</section>}
        {tab==='Profile' && <form className="portal-card space-y-3" onSubmit={(event) => {
          event.preventDefault();
          void action(async () => {
            const {linkedin,instagram,facebook,reddit} = profile;
            const check = validateAllSocialLinks({linkedin,instagram,facebook,reddit});
            if (!check.valid) throw Error(Object.values(check.errors)[0]);
            const values = { ...profile, ...check.normalized };
            const initial = await client.from('tcet_profiles').insert({ ...values, user_id:userId });
            if (initial.error?.code === '23505') {
              const revised = await client.from('tcet_profiles').update(values).eq('user_id',userId);
              if (revised.error) throw revised.error;
            } else if (initial.error) throw initial.error;
            setMessage('Profile saved.');
          });
        }}>
          <label>Display name<input className="catalog-input" value={profile.display_name} required minLength={2} maxLength={100} onChange={(e) => setProfile({...profile,display_name:e.target.value})}/></label>
          <label>Theme<select className="catalog-input" value={profile.theme} onChange={(e) => setProfile({...profile,theme:e.target.value})}>{['light','dark','midnight','system'].map((theme) => <option key={theme}>{theme}</option>)}</select></label>
          {(['linkedin','instagram','facebook','reddit'] as const).map((network) => <label className="block capitalize" key={network}>{network}<input className="catalog-input" type="url" maxLength={200} value={profile[network]} onChange={(e) => setProfile({...profile,[network]:e.target.value})}/></label>)}
          <button className="primary-action" disabled={busy}>Save profile</button>
        </form>}
      </>}
    </main>
  );
}
