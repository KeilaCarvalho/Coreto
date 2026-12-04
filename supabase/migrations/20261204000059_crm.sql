-- CRM: a cliente é da vendedora que a atendeu por último (aniversário, pós-venda, reativação vão para ela);
-- a comissão continua de quem vendeu. Lista "Hoje" por vendedora, lançamentos (campanhas) e resumo da carteira.

alter table public.clientes add column if not exists vendedora_desde date;
alter table public.cliente_contatos add column if not exists motivo text;
alter table public.cliente_contatos add column if not exists campanha_id bigint;

-- Nome do relatório/HeraDash -> pessoa da equipe (nome de vendas, nome, apelido ou primeiro nome único).
create or replace function public.vendedora_por_nome(p text)
returns uuid language sql stable security definer set search_path = public as $$
  with n as (select public.normalizar_nome(p) k, split_part(public.normalizar_nome(p), ' ', 1) pri)
  select coalesce(
    (select v.id from public.pessoas v, n where v.e_vendedora and v.arquivado_em is null
       and n.k in (public.normalizar_nome(v.nome_vendas), public.normalizar_nome(v.nome), public.normalizar_nome(v.apelido)) limit 1),
    (select v.id from public.pessoas v, n where v.e_vendedora and v.arquivado_em is null
       and split_part(public.normalizar_nome(v.nome), ' ', 1) = n.pri
       and (select count(*) from public.pessoas w where w.e_vendedora and w.arquivado_em is null and split_part(public.normalizar_nome(w.nome), ' ', 1) = n.pri) = 1))
$$;

-- Passa a cliente para quem atendeu, se a venda for a mais recente que já se conhece.
create or replace function public.carteira_atendeu(p_cliente uuid, p_vendedora uuid, p_data date)
returns void language sql security definer set search_path = public as $$
  update public.clientes set vendedora_id = p_vendedora, vendedora_desde = p_data, atualizado_em = now()
   where id = p_cliente and p_vendedora is not null and p_data is not null
     and (vendedora_desde is null or p_data >= vendedora_desde)
     and vendedora_id is distinct from p_vendedora;
$$;

create or replace function public.cliente_compras_carteira()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select distinct on (cliente_id) cliente_id, vendedora_nome, data from novos
            where cliente_id is not null and nullif(trim(vendedora_nome), '') is not null order by cliente_id, data desc loop
    perform public.carteira_atendeu(r.cliente_id, public.vendedora_por_nome(r.vendedora_nome), r.data);
  end loop;
  return null;
end $$;
drop trigger if exists cliente_compras_carteira_ins on public.cliente_compras;
drop trigger if exists cliente_compras_carteira_upd on public.cliente_compras;
create trigger cliente_compras_carteira_ins after insert on public.cliente_compras
  referencing new table as novos for each statement execute function public.cliente_compras_carteira();
create trigger cliente_compras_carteira_upd after update on public.cliente_compras
  referencing new table as novos for each statement execute function public.cliente_compras_carteira();

-- Venda no Caixa do sistema
create or replace function public.vendas_carteira()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.cliente_id is not null and new.vendedora_id is not null and coalesce(new.situacao, '') <> 'cancelada' then
    perform public.carteira_atendeu(new.cliente_id, new.vendedora_id, (new.feita_em at time zone 'America/Sao_Paulo')::date);
  end if;
  return null;
end $$;
drop trigger if exists vendas_carteira on public.vendas;
create trigger vendas_carteira after insert on public.vendas for each row execute function public.vendas_carteira();

-- Histórico já conhecido
select public.carteira_atendeu(x.cliente_id, public.vendedora_por_nome(x.vendedora_nome), x.data)
  from (select distinct on (cliente_id) cliente_id, vendedora_nome, data from public.cliente_compras
         where cliente_id is not null and nullif(trim(vendedora_nome), '') is not null order by cliente_id, data desc) x;

-- Lançamentos (campanhas): mensagem para clientes que compraram nos últimos N meses.
create table if not exists public.crm_campanhas (
  id          bigint generated always as identity primary key,
  nome        text not null check (length(trim(nome)) between 2 and 80),
  mensagem    text not null check (length(mensagem) between 5 and 1000),
  meses       int not null default 12 check (meses between 1 and 60),
  valor_min   numeric(12,2) not null default 0,
  ativa       boolean not null default true,
  criada_em   timestamptz not null default now(),
  criada_por  uuid default public.pessoa_atual_id()
);
alter table public.crm_campanhas enable row level security;
grant select, insert, update on public.crm_campanhas to authenticated;
drop policy if exists ver on public.crm_campanhas;
drop policy if exists mexer on public.crm_campanhas;
create policy ver on public.crm_campanhas for select to authenticated using (public.tem_permissao('comercial', 'ver'));
create policy mexer on public.crm_campanhas for all to authenticated using (public.tem_permissao('comercial', 'aprovar')) with check (public.tem_permissao('comercial', 'aprovar'));

-- Lista do dia (respeita a carteira: cada vendedora só recebe as dela)
create or replace function public.crm_hoje(p_vendedora text default '')
returns table(id uuid, nome text, telefone text, cidade text, nascimento date, ultima_compra date, total_gasto numeric, qtd_compras int,
              etapa text, proximo_contato date, vendedora text, motivo text, detalhe text)
language sql stable set search_path = public as $$
  with h as (select (now() at time zone 'America/Sao_Paulo')::date d),
  c as (
    select c.*, (select coalesce(nullif(p.apelido, ''), p.nome) from public.pessoas p where p.id = c.vendedora_id) vend,
           (select max(k.contatado_em) from public.cliente_contatos k where k.cliente_id = c.id) ult_contato
      from public.clientes c
     where c.arquivado_em is null
       and (coalesce(p_vendedora, '') = '' or (p_vendedora = 'sem' and c.vendedora_id is null)
            or (p_vendedora ~ '^[0-9a-f-]{36}$' and c.vendedora_id = p_vendedora::uuid))
  ),
  itens as (
    select c.*, 'retorno' motivo, case when c.proximo_contato < h.d then 'atrasado desde ' || to_char(c.proximo_contato, 'DD/MM') else 'marcado para hoje' end detalhe, 1 ordem
      from c, h where c.proximo_contato <= h.d
    union all
    select c.*, 'aniversario', 'faz aniversário hoje', 2 from c, h
     where to_char(c.nascimento, 'MM-DD') = to_char(h.d, 'MM-DD') and c.ultima_compra >= h.d - 365 and coalesce(c.ult_contato, '1900-01-01') < h.d
    union all
    select c.*, 'pos_venda', 'comprou em ' || to_char(c.ultima_compra, 'DD/MM'), 3 from c, h
     where c.ultima_compra between h.d - 10 and h.d - 7 and coalesce(c.ult_contato, '1900-01-01') < c.ultima_compra
    union all
    select * from (
      select c.*, 'reativar', 'sem comprar há ' || (h.d - c.ultima_compra) || ' dias', 4 from c, h
       where c.ultima_compra < h.d - 90 and c.ultima_compra >= h.d - 540 and coalesce(c.ult_contato, '1900-01-01') < h.d - 30
       order by c.total_gasto desc limit 8) r
  )
  select distinct on (i.id) i.id, i.nome, i.telefone, i.cidade, i.nascimento, i.ultima_compra, i.total_gasto, i.qtd_compras, i.etapa, i.proximo_contato,
         i.vend, i.motivo, i.detalhe
    from itens i order by i.id, i.ordem;
$$;
revoke all on function public.crm_hoje(text) from public, anon;
grant execute on function public.crm_hoje(text) to authenticated;

-- Clientes de um lançamento que ainda não receberam a mensagem
create or replace function public.crm_campanha_clientes(p_campanha bigint, p_vendedora text default '')
returns table(id uuid, nome text, telefone text, ultima_compra date, total_gasto numeric, vendedora text)
language sql stable set search_path = public as $$
  select c.id, c.nome, c.telefone, c.ultima_compra, c.total_gasto,
         (select coalesce(nullif(p.apelido, ''), p.nome) from public.pessoas p where p.id = c.vendedora_id)
    from public.clientes c, public.crm_campanhas k
   where k.id = p_campanha and c.arquivado_em is null and c.telefone is not null
     and c.ultima_compra >= ((now() at time zone 'America/Sao_Paulo')::date - make_interval(months => k.meses))
     and c.total_gasto >= k.valor_min
     and (coalesce(p_vendedora, '') = '' or (p_vendedora = 'sem' and c.vendedora_id is null)
          or (p_vendedora ~ '^[0-9a-f-]{36}$' and c.vendedora_id = p_vendedora::uuid))
     and not exists (select 1 from public.cliente_contatos x where x.cliente_id = c.id and x.campanha_id = k.id)
   order by c.total_gasto desc
   limit 300;
$$;
revoke all on function public.crm_campanha_clientes(bigint, text) from public, anon;
grant execute on function public.crm_campanha_clientes(bigint, text) to authenticated;

-- Carteira e funil por vendedora
create or replace function public.crm_resumo()
returns table(vendedora_id uuid, vendedora text, clientes int, compraram_ano int, total_ano numeric, contatos_mes int, atrasados int,
              nao_contatada int, em_contato int, respondeu int, comprou int, sem_retorno int)
language sql stable set search_path = public as $$
  with h as (select (now() at time zone 'America/Sao_Paulo')::date d)
  select c.vendedora_id, coalesce((select coalesce(nullif(p.apelido, ''), p.nome) from public.pessoas p where p.id = c.vendedora_id), 'Sem vendedora'),
         count(*)::int,
         count(*) filter (where c.ultima_compra >= h.d - 365)::int,
         coalesce((select sum(x.valor) from public.cliente_compras x join public.clientes y on y.id = x.cliente_id
                    where y.vendedora_id is not distinct from c.vendedora_id and y.arquivado_em is null and x.data >= date_trunc('year', h.d)), 0),
         (select count(*) from public.cliente_contatos k join public.clientes y on y.id = k.cliente_id
           where y.vendedora_id is not distinct from c.vendedora_id and k.contatado_em >= date_trunc('month', h.d))::int,
         count(*) filter (where c.proximo_contato < h.d)::int,
         count(*) filter (where c.etapa = 'nao_contatada')::int,
         count(*) filter (where c.etapa in ('primeiro_contato', 'segundo_contato', 'aguardando_retorno'))::int,
         count(*) filter (where c.etapa = 'respondeu')::int,
         count(*) filter (where c.etapa = 'venda_realizada')::int,
         count(*) filter (where c.etapa = 'sem_retorno')::int
    from public.clientes c, h
   where c.arquivado_em is null
   group by c.vendedora_id, h.d
   order by 3 desc;
$$;
revoke all on function public.crm_resumo() from public, anon;
grant execute on function public.crm_resumo() to authenticated;
