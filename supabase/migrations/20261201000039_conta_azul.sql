-- Integração com a API do Conta Azul: o robô puxa contas a pagar e a receber (em aberto, pagas e vencimentos).
-- As chaves do app (CONTAAZUL_CLIENT_ID / CONTAAZUL_CLIENT_SECRET) ficam nos segredos das Edge Functions.

-- Conexão (tokens). Só o service role lê e grava: nenhuma policy para usuários.
create table if not exists public.contaazul_conexao (
  id              int primary key default 1 check (id = 1),
  access_token    text,
  refresh_token   text,
  expira_em       timestamptz,
  conectado_em    timestamptz,
  conectado_por   uuid,
  estado          text,           -- "state" do OAuth em andamento
  estado_por      uuid,
  estado_em       timestamptz,
  pago_ate        date            -- até que dia as datas de pagamento já foram buscadas
);
alter table public.contaazul_conexao enable row level security;

-- Histórico das sincronizações (para mostrar "atualizado às …").
create table if not exists public.contaazul_sincronizacoes (
  id      bigint generated always as identity primary key,
  inicio  timestamptz not null default now(),
  fim     timestamptz,
  ok      boolean,
  origem  text,
  erro    text,
  resumo  jsonb
);
alter table public.contaazul_sincronizacoes enable row level security;
drop policy if exists ver on public.contaazul_sincronizacoes;
create policy ver on public.contaazul_sincronizacoes for select to authenticated using (public.tem_permissao('financeiro', 'ver'));

-- Status para a tela (sem expor token).
create or replace function public.contaazul_status()
returns table (conectado boolean, conectado_em timestamptz)
language sql stable security definer set search_path = public as $$
  select coalesce(c.refresh_token is not null, false), c.conectado_em
  from (select 1) x left join public.contaazul_conexao c on c.id = 1
  where public.tem_permissao('financeiro', 'ver');
$$;
revoke all on function public.contaazul_status() from public, anon;
grant execute on function public.contaazul_status() to authenticated;

-- Contas a pagar: id da parcela no Conta Azul e de onde veio a linha.
alter table public.contas_pagar add column if not exists ca_id text;
alter table public.contas_pagar add column if not exists origem text not null default 'planilha';
create index if not exists contas_pagar_ca_id on public.contas_pagar (ca_id);

-- Contas a receber (vindas do Conta Azul).
create table if not exists public.contas_receber (
  id           bigint generated always as identity primary key,
  ca_id        text,
  cliente      text not null default '',
  descricao    text not null default '',
  categoria    text,
  conta        text,
  competencia  date,
  vencimento   date not null,
  situacao     text,
  valor        numeric(12,2) not null default 0,
  valor_pago   numeric(12,2) not null default 0,
  em_aberto    numeric(12,2) not null default 0,
  pago_em      date,
  atualizado_em timestamptz not null default now()
);
create index if not exists contas_receber_venc on public.contas_receber (vencimento);
create index if not exists contas_receber_ca_id on public.contas_receber (ca_id);
alter table public.contas_receber enable row level security;
drop policy if exists ver on public.contas_receber;
create policy ver on public.contas_receber for select to authenticated using (public.tem_permissao('financeiro', 'ver'));

-- O robô roda sem usuário: o Fluxo do mês fica sem "atualizado_por".
create or replace function public.contas_pagar_para_fluxo(p_de date, p_ate date)
returns void language sql security invoker set search_path = public as $$
  insert into public.fluxo_meses (mes, contas_pagas, contas_a_pagar, atualizado_por, atualizado_em)
  select date_trunc('month', vencimento)::date, round(sum(valor_pago), 2), round(sum(em_aberto), 2), auth.uid(), now()
  from public.contas_pagar
  where vencimento between date_trunc('month', p_de)::date and (date_trunc('month', p_ate) + interval '1 month - 1 day')::date
  group by 1
  on conflict (mes) do update set contas_pagas = excluded.contas_pagas, contas_a_pagar = excluded.contas_a_pagar,
    atualizado_por = coalesce(excluded.atualizado_por, public.fluxo_meses.atualizado_por), atualizado_em = now();
$$;

-- Chave de cada conta (para casar com o que veio da planilha e com o "Já tenho a nota").
create or replace function public.chaves_contas_pagar(p_contas jsonb)
returns text[] language sql immutable set search_path = public as $$
  select coalesce(array_agg(public.chave_conta_pagar(c->>'fornecedor', c->>'descricao', (c->>'vencimento')::date, (c->>'valor')::numeric) order by n), '{}')
  from jsonb_array_elements(p_contas) with ordinality as x(c, n);
$$;

-- O robô grava tudo do período numa transação só. Só o service role chama.
create or replace function public.contaazul_gravar(p_de date, p_ate date, p_pagar jsonb, p_receber jsonb, p_pago_ate date)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.contas_pagar where vencimento between p_de and p_ate;
  insert into public.contas_pagar (ca_id, origem, chave, fornecedor, descricao, categoria, conta, forma, competencia, vencimento, previsto,
    situacao, valor, valor_pago, em_aberto, pago_em, nota_fiscal, observacao, importado_em, importado_por)
  select c->>'ca_id', 'conta_azul', c->>'chave', coalesce(c->>'fornecedor',''), coalesce(c->>'descricao',''), c->>'categoria', c->>'conta', c->>'forma',
    (c->>'competencia')::date, (c->>'vencimento')::date, (c->>'previsto')::date, c->>'situacao',
    coalesce((c->>'valor')::numeric,0), coalesce((c->>'valor_pago')::numeric,0), coalesce((c->>'em_aberto')::numeric,0),
    (c->>'pago_em')::date, c->>'nota_fiscal', c->>'observacao', now(), null
  from jsonb_array_elements(p_pagar) c;

  delete from public.contas_receber where vencimento between p_de and p_ate;
  insert into public.contas_receber (ca_id, cliente, descricao, categoria, conta, competencia, vencimento, situacao, valor, valor_pago, em_aberto, pago_em)
  select c->>'ca_id', coalesce(c->>'cliente',''), coalesce(c->>'descricao',''), c->>'categoria', c->>'conta', (c->>'competencia')::date,
    (c->>'vencimento')::date, c->>'situacao', coalesce((c->>'valor')::numeric,0), coalesce((c->>'valor_pago')::numeric,0),
    coalesce((c->>'em_aberto')::numeric,0), (c->>'pago_em')::date
  from jsonb_array_elements(p_receber) c;

  update public.contaazul_conexao set pago_ate = p_pago_ate where id = 1;
  perform public.contas_pagar_para_fluxo(p_de, least(p_ate, (current_date + interval '1 year')::date));
end $$;
revoke all on function public.contaazul_gravar(date, date, jsonb, jsonb, date) from public, anon, authenticated;

-- Agenda: de hora em hora, das 8h às 21h (Brasília), 30 min depois do HeraDash.
-- (Na hora de aplicar, copiei o cabeçalho de autorização do agendamento do HeraDash.)
-- select cron.schedule('contaazul-sincronizar-horario', '35 11-23,0 * * *', $$ select net.http_post(
--   url := 'https://vonxmispmtiuhjaeytvk.supabase.co/functions/v1/contaazul-sincronizar',
--   headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer <chave anon do projeto>'),
--   body := '{"origem":"cron"}'::jsonb, timeout_milliseconds := 300000); $$);
