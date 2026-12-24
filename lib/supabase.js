import { createClient } from "@supabase/supabase-js";

let cachedClient = null;

export function getSupabase() {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!url || !key) {
    throw new Error("尚未設定 Supabase 伺服器環境變數。");
  }

  if (!cachedClient) {
    cachedClient = createClient(url, key, {
      auth: { autoRefreshToken: false, persistSession: false }
    });
  }

  return cachedClient;
}
