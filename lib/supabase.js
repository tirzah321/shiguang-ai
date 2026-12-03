import { createClient } from "@supabase/supabase-js";

export function getSupabase() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("尚未設定 Supabase 伺服器環境變數。");
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
}
