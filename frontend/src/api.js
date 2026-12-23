import { supabase } from './supabase';

const API = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

export async function apiFetch(path, options = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Sign in required');
  const response = await fetch(API + path, {
    ...options,
    headers: { Authorization: 'Bearer ' + session.access_token },
  });
  if (response.status === 429) throw new Error('YouTube quota or access limit reached. Try again later.');
  if (!response.ok) throw new Error('Music request failed (' + response.status + ')');
  return response;
}
