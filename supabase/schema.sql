-- 1. 常用查詢與雙向媒合索引
create index if not exists idx_lost_found_items_kind_status_created
  on public.lost_found_items (kind, status, created_at desc);

-- 2. analysis JSONB 索引（加速類別/標籤檢索）
create index if not exists idx_lost_found_items_analysis_gin
  on public.lost_found_items using gin (analysis);

-- 3. 自動維護 updated_at（非破壞性擴充）
alter table public.lost_found_items
  add column if not exists updated_at timestamptz not null default now();

create or replace function public.set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists trg_lost_found_items_updated_at on public.lost_found_items;
create trigger trg_lost_found_items_updated_at
  before update on public.lost_found_items
  for each row execute function public.set_updated_at();
