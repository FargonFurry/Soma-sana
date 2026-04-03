/**
 * Initializes the Supabase client from the UMD bundle (window.supabase.createClient).
 * Replaces the library namespace on window.supabase with the client instance for use across the app.
 */
(function initSupabaseClient() {
  if (typeof APP_CONFIG === 'undefined') {
    console.error('StudyHub: load config.js before supabase-client.js');
    return;
  }
  const lib = window.supabase;
  if (!lib || typeof lib.createClient !== 'function') {
    console.error(
      'StudyHub: @supabase/supabase-js failed to load (expected window.supabase.createClient)'
    );
    return;
  }
  window.supabase = lib.createClient(APP_CONFIG.supabaseUrl, APP_CONFIG.supabaseAnonKey);
})();
