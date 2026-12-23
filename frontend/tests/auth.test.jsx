import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act, create } from 'react-test-renderer';
import { MemoryRouter } from 'react-router-dom';
import AuthRoutes from '../src/AuthRoutes';
import { apiFetch } from '../src/api';
import { supabase } from '../src/supabase';

vi.mock('../src/App', () => ({ default: () => <main>Music</main> }));
vi.mock('../src/supabase', () => ({
  supabase: {
    auth: {
      onAuthStateChange: vi.fn(), signOut: vi.fn(), signUp: vi.fn(),
      signInWithPassword: vi.fn(), getSession: vi.fn(),
    },
    from: vi.fn(),
  },
}));

const session = { user: { id: 'u1', email: 'user@example.org' }, access_token: 'test-token' };
let tree, emit;
const unsubscribe = vi.fn();
const single = vi.fn();
const start = async path => {
  await act(async () => {
    tree = create(<MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AuthRoutes />
    </MemoryRouter>);
  });
};
const screen = () => JSON.stringify(tree.toJSON());

beforeEach(() => {
  vi.clearAllMocks();
  supabase.auth.onAuthStateChange.mockImplementation(callback => {
    emit = callback;
    return { data: { subscription: { unsubscribe } } };
  });
  supabase.from.mockReturnValue({ select: () => ({ eq: () => ({ single }) }) });
  single.mockResolvedValue({ data: { id: 'u1', username: 'listener' } });
});
afterEach(() => {
  if (tree) act(() => tree.unmount());
  tree = null;
  vi.unstubAllGlobals();
});

test('restores a session before showing protected routes and logs out', async () => {
  await start('/account');
  expect(screen()).not.toContain('Music');
  await act(async () => emit('INITIAL_SESSION', session));
  expect(screen()).toContain('Music');
  expect(screen()).toContain(session.user.email);
  expect(screen()).toContain('listener');
  supabase.auth.signOut.mockImplementation(async () => {
    emit('SIGNED_OUT', null);
    return { error: null };
  });
  await act(async () => tree.root.findAllByType('button').find(b => b.children.includes('Log out')).props.onClick());
  expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  expect(screen()).not.toContain('Music');
  expect(screen()).toContain('Log in');
  act(() => tree.unmount());
  expect(unsubscribe).toHaveBeenCalledOnce();
  tree = null;
});

test('denies sessions without an accessible profile', async () => {
  single.mockResolvedValue({ data: null, error: {} });
  await start('/');
  await act(async () => emit('INITIAL_SESSION', session));
  expect(screen()).toContain('Could not verify');
  expect(screen()).not.toContain('Music');
});

test.each(['/account', '/register'])('submits the correct auth form at %s', async path => {
  const values = { email: session.user.email, password: 'test-only', username: 'example' };
  vi.stubGlobal('FormData', class { get(name) { return values[name]; } });
  vi.stubGlobal('window', { location: { origin: 'http://localhost:5173' } });
  await start(path);
  await act(async () => emit('INITIAL_SESSION', null));
  expect(screen()).not.toContain('Music');
  supabase.auth.signUp.mockResolvedValue({ data: { session: null } });
  supabase.auth.signInWithPassword.mockResolvedValue({ data: { session } });
  await act(async () => tree.root.findByType('form').props.onSubmit({ preventDefault() {} }));
  const credentials = { email: values.email, password: values.password };
  if (path === '/register') {
    expect(supabase.auth.signUp).toHaveBeenCalledWith({
      ...credentials, options: { data: { username: values.username }, emailRedirectTo: 'http://localhost:5173/' },
    });
    expect(screen()).toContain('Check your inbox');
  } else {
    expect(supabase.auth.signInWithPassword).toHaveBeenCalledWith(credentials);
    await act(async () => emit('SIGNED_IN', session));
    expect(screen()).toContain('Music');
  }
});

test('music requests require an active access token', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
  supabase.auth.getSession.mockResolvedValueOnce({ data: { session: null } });
  await expect(apiFetch('/api/categories')).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
  supabase.auth.getSession.mockResolvedValue({ data: { session } });
  await apiFetch('/api/categories');
  expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/api\/categories$/),
    { headers: { Authorization: 'Bearer test-token' } });
});

test('explains when Supabase has closed signup', async () => {
  vi.stubGlobal('FormData', class { get() { return 'example'; } });
  vi.stubGlobal('window', { location: { origin: 'http://localhost:5173' } });
  await start('/register');
  await act(async () => emit('INITIAL_SESSION', null));
  supabase.auth.signUp.mockResolvedValue({ error: { code: 'signup_disabled' } });
  await act(async () => tree.root.findByType('form').props.onSubmit({ preventDefault() {} }));
  expect(screen()).toContain('Registration is closed');
  expect(screen()).not.toContain('Music');
});
