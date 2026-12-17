-- ============================================================
-- 옹기종기 Supabase 데이터베이스 생성 SQL
-- Supabase Dashboard > SQL Editor에 붙여넣고 실행하세요.
-- ============================================================

create table if not exists public.rooms (
  id text primary key,
  token text not null,
  owner_id uuid not null,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Realtime 실시간 동기화 활성화
alter publication supabase_realtime add table public.rooms;

-- Row Level Security (RLS) 활성화
alter table public.rooms enable row level security;

-- 익명 인증(signInAnonymously) 사용자 정책
create policy "Allow authenticated read rooms"
  on public.rooms for select
  to authenticated
  using (true);

create policy "Allow authenticated insert rooms"
  on public.rooms for insert
  to authenticated
  with check (auth.uid() = owner_id);

create policy "Allow participants update rooms"
  on public.rooms for update
  to authenticated
  using (true)
  with check (true);

create policy "Allow owner delete rooms"
  on public.rooms for delete
  to authenticated
  using (auth.uid() = owner_id);
