// Supabase configuration - read from meta tags
const SUPABASE_URL = document.querySelector('meta[name="supabase-url"]')?.content;

const SUPABASE_ANON_KEY = document.querySelector('meta[name="supabase-anon-key"]')?.content;

// Remove tokens left by the former localStorage-backed client before the
// session-scoped client starts. Users sign in again once after this upgrade.
try {
  localStorage.removeItem('otitech_access_token');
  localStorage.removeItem('otitech_refresh_token');
  for (const key of Object.keys(localStorage)) {
    if (/^sb-[a-z0-9-]+-auth-token$/i.test(key)) localStorage.removeItem(key);
  }
} catch {
  // Storage may be disabled by the browser; the session client still uses sessionStorage.
}

const createClient = globalThis.supabase?.createClient;
export const supabase = SUPABASE_URL && SUPABASE_ANON_KEY && createClient ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    storage: window.sessionStorage,
    detectSessionInUrl: true,
  },
}) : null;

export const getPublicUrl = (bucket, path) => {
  if (!supabase) return null;
  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return data.publicUrl;
}

// Auth helpers
export const signIn = async (email, password) => {
  if (!supabase) throw new Error('Supabase authentication is not configured on this page.');
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });
  return { data, error };
};

export const signUp = async (email, password, metadata = {}) => {
  if (!supabase) throw new Error('Supabase authentication is not configured on this page.');
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: metadata,
      emailRedirectTo: `${window.location.origin}/admin/`,
    },
  });
  return { data, error };
};

export const signOut = async () => {
  if (!supabase) return { error: null };
  const { error } = await supabase.auth.signOut();
  return { error };
};

export const getCurrentUser = async () => {
  if (!supabase) return { user: null, error: new Error('Supabase authentication is not configured.') };
  const { data: { user }, error } = await supabase.auth.getUser();
  return { user, error };
};

export const getSession = async () => {
  if (!supabase) return { data: { session: null }, error: null };
  const { data: { session }, error } = await supabase.auth.getSession();
  return { session, error };
}

// Real-time subscription helpers
export const subscribeToPropertyChanges = (callback) => {
  return supabase
    .channel('property-changes')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'properties' },
      callback
    )
    .subscribe();
};

export const subscribeToEnquiryChanges = (callback) => {
  return supabase
    .channel('enquiry-changes')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'enquiries' },
      callback
    )
    .subscribe();
};

export default supabase;
