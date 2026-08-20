create extension if not exists pgcrypto;

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  mp_payment_id text unique,
  external_reference text unique,
  tool_id text not null,
  amount numeric(10,2) not null check (amount >= 0),
  payer_email text not null,
  user_prompt text,
  status text not null default 'pending' check (status in ('pending','paid','completed','failed','refunded')),
  task_token uuid unique,
  result text,
  paid_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.orders enable row level security;

-- O navegador NÃO acessa essa tabela diretamente.
-- O Worker usa a service_role secret no servidor.
revoke all on table public.orders from anon, authenticated;
