-- Saldo de cada conta financeira do Conta Azul, gravado pelo robô de hora em hora.
-- No Fluxo, cada banco pode usar este saldo (bancos_conta_azul em fluxo_config) ou o digitado.

create table if not exists public.contaazul_saldos (
  conta_id      text primary key,
  nome          text not null,
  tipo          text,
  saldo         numeric(14,2) not null default 0,
  atualizado_em timestamptz not null default now()
);
alter table public.contaazul_saldos enable row level security;
drop policy if exists ver on public.contaazul_saldos;
create policy ver on public.contaazul_saldos for select to authenticated using (public.tem_permissao('financeiro', 'ver'));

-- Nomes dos bancos do Fluxo (ex.: "Inter") que passam a vir do Conta Azul.
alter table public.fluxo_config add column if not exists bancos_conta_azul jsonb not null default '[]'::jsonb;
