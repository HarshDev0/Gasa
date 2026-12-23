import { useEffect, useState } from 'react';
import { Link, Navigate, Outlet, Route, Routes, useOutletContext } from 'react-router-dom';
import App from './App';
import { InterestPicker } from './components/InterestPicker';
import { supabase } from './supabase';

const button = 'w-full rounded-full bg-black text-white font-semibold py-3 disabled:opacity-50';
const field = 'mt-1 w-full rounded-xl border-2 border-black px-3 py-2';

function Card({ children }) {
  return (
    <main className="min-h-dvh grid place-items-center bg-[#E4E4E4] p-5 font-sans">
      <section className="w-full max-w-sm rounded-3xl border-2 border-black bg-white p-7 shadow-xl space-y-5">
        <h1 className="font-pixel text-5xl tracking-widest">GASA</h1>
        {children}
      </section>
    </main>
  );
}

function Credentials({ register = false }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const email = form.get('email').trim();
    const password = form.get('password');
    setBusy(true);
    setError('');
    try {
      const result = register
        ? await supabase.auth.signUp({
            email, password,
            options: {
              data: { username: form.get('username').trim() },
              emailRedirectTo: window.location.origin + '/',
            },
          })
        : await supabase.auth.signInWithPassword({ email, password });
      if (result.error) {
        if (result.error.code === 'signup_disabled') {
          setError('Registration is closed. Existing members can log in.');
        } else setError(register
          ? 'Could not register. Try another username or check your email and password.'
          : 'Could not sign in. Check your details and confirm your email.');
      } else if (register && !result.data.session) setSent(true);
    } catch {
      setError('Could not connect. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="text-xl font-bold">{register ? 'Create account' : 'Log in'}</h2>
      {sent ? <p role="status">Check your inbox for a confirmation link. Already registered? Log in below.</p> : (
        <form onSubmit={submit} className="space-y-4">
          <label className="block">Email
            <input className={field} type="email" name="email" autoComplete="email" required />
          </label>
          {register && <label className="block">Username
            <input className={field} name="username" required autoComplete="username"
              pattern="[A-Za-z0-9_]{3,24}" maxLength={24} aria-describedby="username-help" />
            <small id="username-help">3 to 24 letters (A-Z), numbers or underscores.</small>
          </label>}
          <label className="block">Password{register && ' (at least 8 characters)'}
            <input className={field} type="password" name="password" required
              minLength={register ? 8 : undefined} autoComplete={register ? 'new-password' : 'current-password'} />
          </label>
          {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
          <button className={button} disabled={busy}>
            {busy ? 'Please wait…' : register ? 'Create account' : 'Log in'}
          </button>
        </form>
      )}
      <Link className="inline-block underline" to={register ? '/login' : '/register'}>
        {register ? 'Back to login' : 'Create an account'}
      </Link>
    </Card>
  );
}

function Logout() {
  const [error, setError] = useState(false);
  async function logout() {
    try {
      const result = await supabase.auth.signOut({ scope: 'local' });
      setError(Boolean(result.error));
    } catch {
      setError(true);
    }
  }
  return <>
    <button className={button} onClick={logout}>Log out</button>
    {error && <p role="alert">Logout failed. Please retry.</p>}
  </>;
}

function Member({ user }) {
  const [profile, setProfile] = useState(undefined);
  useEffect(() => {
    let active = true;
    async function check() {
      try {
        const { data, error } = await supabase.from('profiles').select('*').eq('id', user.id).single();
        if (active) setProfile(!error && data?.id === user.id ? data : null);
      } catch {
        if (active) setProfile(null);
      }
    }
    check();
    return () => { active = false; };
  }, [user.id]);

  if (profile === undefined) return <Card>Checking membership…</Card>;
  if (!profile) return <Card>
    <p role="alert">Could not verify your profile. Reload to retry or contact the app owner.</p>
    <Logout />
  </Card>;
  return <><App profile={profile} onboarding={<Preferences profile={profile} setProfile={setProfile} onboarding />} /><Outlet context={{ profile, setProfile }} /></>;
}

export function Preferences({ profile, setProfile, onboarding = false }) {
  const [message, setMessage] = useState('');
  const [interests, setInterests] = useState(profile.interests || []);
  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (interests.length > 20) return setMessage('Choose up to 20 interests.');
    setMessage('Saving…');
    const values = { interests, onboarded: true };
    if (!onboarding) Object.assign(values, { username: form.get('username'), avatar: form.get('avatar') });
    const { data, error } = await supabase.from('profiles').update(values).eq('id', profile.id).select().single();
    if (error) return setMessage(error.code === '23505' ? 'Username already in use.' : 'Could not save profile. Check the library migration.');
    setProfile(data);
    setMessage('Saved');
  }
  return <form onSubmit={submit} className="space-y-3 text-sm">
    {!onboarding && <>
      <label className="block">Username<input required name="username" className={field} pattern="[A-Za-z0-9_]{3,24}" defaultValue={profile.username} /></label>
      <label className="block">Avatar (emoji or initials)<input name="avatar" maxLength={12} className={field} defaultValue={profile.avatar || ''} /></label>
    </>}
    <InterestPicker values={interests} onChange={setInterests} />
    <button className={button}>{onboarding ? 'Continue' : 'Save profile'}</button>
    <p role="status">{message}</p>
  </form>;
}

function Account({ email }) {
  const { profile, setProfile } = useOutletContext();
  return (
  <aside aria-label="Account" className="fixed z-[60] right-4 top-16 w-80 max-h-[85dvh] overflow-auto max-w-[90vw] space-y-4 rounded-2xl border-2 border-black bg-white p-5 shadow-xl">
    <Link className="underline" replace to="/">Close</Link>
    <h2 className="font-bold break-words">{profile.avatar} @{profile.username}</h2>
    <p className="break-words">{email}</p>
    <Preferences profile={profile} setProfile={setProfile} />
    <Logout />
  </aside>
  );
}

export default function AuthRoutes() {
  const [session, setSession] = useState(undefined);
  useEffect(() => {
    if (!supabase) return;
    // INITIAL_SESSION fires after restoring storage and handling confirmation links.
    const { data } = supabase.auth.onAuthStateChange((_, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  if (!supabase) return <Card>Set the Supabase URL and publishable key in frontend/.env.local, then restart Vite.</Card>;
  if (session === undefined) return <Card>Restoring session…</Card>;
  return (
    <Routes>
      <Route path="/login" element={session ? <Navigate to="/" replace /> : <Credentials key="login" />} />
      <Route path="/register" element={session ? <Navigate to="/" replace /> : <Credentials key="register" register />} />
      <Route element={session
        ? <Member key={session.user.id} user={session.user} />
        : <Navigate to="/login" replace />}>
        <Route index element={null} />
        <Route path="account" element={<Account email={session?.user.email} />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
