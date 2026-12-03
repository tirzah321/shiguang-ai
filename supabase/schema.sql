-- 拾光 AI 資料表
-- 請在 Supabase Dashboard > SQL Editor 執行。
create extension if not exists pgcrypto;

create table if not exists public.lost_found_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('lost','found')),
  title text not null,
  description text default '',
  location text not null,
  event_time timestamptz,
  analysis jsonb not null default '{}'::jsonb,
  hidden_detail text default '',
  status text not null default '待媒合'
    check (status in ('待媒合','待認領確認','已歸還')),
  created_at timestamptz not null default now()
);

-- 此範例只透過 Next.js 伺服器端 service role 存取資料表。
-- 不要把 service role key 放進瀏覽器或公開程式碼。
alter table public.lost_found_items enable row level security;
