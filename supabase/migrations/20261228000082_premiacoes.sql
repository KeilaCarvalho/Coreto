-- Premiações das vendedoras e da gerente, mês a mês (regras do cartaz que a Keila manda todo mês).
-- A rotina de segunda-feira chama premiacoes_relatorio(hoje) e avisa quem bateu a meta semanal
-- (prêmio pago na terça) e como está o mês. Vendas por vendedora: HeraDash (hera_dias.vendedoras).

create table if not exists public.premiacoes (
  mes           date primary key check (mes = date_trunc('month', mes)::date),
  regras        jsonb not null,
  atualizado_em timestamptz not null default now()
);
alter table public.premiacoes enable row level security;
drop policy if exists ver on public.premiacoes;
create policy ver on public.premiacoes for select to authenticated
  using (public.tem_permissao('comercial', 'aprovar') or public.tem_permissao('financeiro', 'ver'));

-- Dezembro/2026 (cartaz "DEZEMBRO-2026" e mensagem da Keila de 28/12/2026).
insert into public.premiacoes (mes, regras) values ('2026-12-01', $j${
  "participantes": [
    {"chave": "MILLENA",   "nome": "Millena"},
    {"chave": "KATIANE",   "nome": "Katia"},
    {"chave": "ROSEMEIRE", "nome": "Rose"},
    {"chave": "ANDREIA",   "nome": "Andréia", "freelancer": true}
  ],
  "mensal": [
    {"meta": 90000,  "comissao": 0.04,  "premio": "R$ 600 em mercadoria"},
    {"meta": 105000, "comissao": 0.045, "premio": "R$ 800 em mercadoria"},
    {"meta": 120000, "comissao": 0.05,  "premio": "R$ 1.000 em mercadoria"}
  ],
  "comissao_sem_meta": 0.035,
  "semanal": {
    "premios": [100, 140, 180],
    "pagamento": "toda terça-feira, em dinheiro",
    "condicao": "só vale se a vendedora bater a meta semanal individual; com 2 atrasos na semana o prêmio é cancelado",
    "semanas": [
      {"n": 1, "ini": "2026-12-01", "fim": "2026-12-05", "metas": [22500, 26250, 30000]},
      {"n": 2, "ini": "2026-12-07", "fim": "2026-12-12", "metas": [22500, 26250, 30000]},
      {"n": 3, "ini": "2026-12-14", "fim": "2026-12-19", "metas": [22500, 26250, 30000]},
      {"n": 4, "ini": "2026-12-21", "fim": "2026-12-26", "metas": [22500, 26250, 30000]},
      {"n": 5, "ini": "2026-12-28", "fim": "2026-12-31", "metas": [11250, 13125, 15000], "ultima": true}
    ]
  },
  "gerente": {
    "nome": "Jessica",
    "base": "soma das vendas das vendedoras fixas e da freelancer Andréia",
    "metas": [
      {"total": 320000, "fixa": 90000,  "freelancer": 50000, "premio": "R$ 500 em dinheiro + R$ 800 em mercadoria"},
      {"total": 380000, "fixa": 105000, "freelancer": 65000, "premio": "R$ 1.000 em dinheiro + R$ 1.200 em mercadoria"},
      {"total": 440000, "fixa": 120000, "freelancer": 80000, "premio": "R$ 1.500 em dinheiro + R$ 1.600 em mercadoria + um voucher de jantar (a combinar)"}
    ]
  }
}$j$::jsonb)
on conflict (mes) do update set regras = excluded.regras, atualizado_em = now();

-- Venda de uma participante num período (nome do HeraDash começa com a chave, ex.: "ROSEMEIRE AUGUS").
create or replace function public.premiacao_vendas(p_chave text, p_ini date, p_fim date)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum((e->>'y')::numeric), 0)
    from hera_dias d, jsonb_array_elements(coalesce(d.vendedoras, '[]'::jsonb)) e
   where d.data between p_ini and p_fim
     and split_part(trim(nome_busca(e->>'x')), ' ', 1) = p_chave
$$;

create or replace function public.premiacoes_relatorio(p_hoje date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  ini date := p_hoje - 8;   -- semanas que terminaram desde a segunda passada (inclui a última semana curta do mês)
  fim date := p_hoje - 1;
  m date;
  cfg jsonb;
  semanas jsonb := '[]'::jsonb;
  meses jsonb := '[]'::jsonb;
  s jsonb; p jsonb; t jsonb;
  linhas jsonb; venda numeric; nivel int; i int;
  soma numeric; fim_mes date; ate date; dias_tot int; dias_ate int;
begin
  for m in select distinct date_trunc('month', g)::date from generate_series(ini, fim, interval '1 day') g order by 1 loop
    select regras into cfg from premiacoes where mes = m;
    fim_mes := (m + interval '1 month - 1 day')::date;
    if cfg is null then
      meses := meses || jsonb_build_object('mes', m, 'sem_regras', true);
      continue;
    end if;

    -- Semanas que terminaram na janela.
    for s in select x from jsonb_array_elements(cfg->'semanal'->'semanas') x
              where (x->>'fim')::date between ini and fim order by (x->>'fim')::date loop
      linhas := '[]'::jsonb;
      for p in select x from jsonb_array_elements(cfg->'participantes') x loop
        venda := premiacao_vendas(p->>'chave', (s->>'ini')::date, (s->>'fim')::date);
        nivel := 0;
        for i in 0..jsonb_array_length(s->'metas') - 1 loop
          if venda >= (s->'metas'->>i)::numeric then nivel := i + 1; end if;
        end loop;
        linhas := linhas || jsonb_build_object('nome', p->>'nome', 'vendas', venda, 'meta_batida', nivel,
          'premio', case when nivel > 0 then (cfg->'semanal'->'premios'->>(nivel - 1))::numeric else 0 end,
          'falta_proxima', case when nivel < jsonb_array_length(s->'metas') then (s->'metas'->>nivel)::numeric - venda end);
      end loop;
      semanas := semanas || jsonb_build_object('mes', m, 'semana', s->'n', 'ini', s->'ini', 'fim', s->'fim', 'metas', s->'metas',
        'ultima', coalesce((s->>'ultima')::boolean, false), 'pessoas', linhas);
    end loop;

    -- Mês: até ontem (ou o mês inteiro, se já acabou).
    ate := least(fim, fim_mes);
    dias_tot := dias_loja(m, fim_mes);
    dias_ate := dias_loja(m, ate);
    linhas := '[]'::jsonb; soma := 0;
    for p in select x from jsonb_array_elements(cfg->'participantes') x loop
      venda := premiacao_vendas(p->>'chave', m, ate);
      soma := soma + venda;
      nivel := 0;
      for i in 0..jsonb_array_length(cfg->'mensal') - 1 loop
        if venda >= (cfg->'mensal'->i->>'meta')::numeric then nivel := i + 1; end if;
      end loop;
      linhas := linhas || jsonb_build_object('nome', p->>'nome', 'freelancer', coalesce((p->>'freelancer')::boolean, false),
        'vendas', venda, 'meta_batida', nivel,
        'premio', case when nivel > 0 then cfg->'mensal'->(nivel - 1)->>'premio' end,
        'comissao', case when nivel > 0 then (cfg->'mensal'->(nivel - 1)->>'comissao')::numeric else (cfg->>'comissao_sem_meta')::numeric end,
        'falta_proxima', case when nivel < jsonb_array_length(cfg->'mensal') then (cfg->'mensal'->nivel->>'meta')::numeric - venda end);
    end loop;

    nivel := 0;
    for i in 0..jsonb_array_length(cfg->'gerente'->'metas') - 1 loop
      if soma >= (cfg->'gerente'->'metas'->i->>'total')::numeric then nivel := i + 1; end if;
    end loop;

    meses := meses || jsonb_build_object(
      'mes', m, 'encerrado', fim_mes < p_hoje, 'vendas_ate', ate, 'dias_loja', dias_tot, 'dias_passados', dias_ate,
      'pessoas', linhas,
      'gerente', jsonb_build_object('nome', cfg->'gerente'->>'nome', 'base', cfg->'gerente'->>'base', 'vendas', soma,
         'meta_batida', nivel,
         'premio', case when nivel > 0 then cfg->'gerente'->'metas'->(nivel - 1)->>'premio' end,
         'falta_proxima', case when nivel < jsonb_array_length(cfg->'gerente'->'metas') then (cfg->'gerente'->'metas'->nivel->>'total')::numeric - soma end,
         'total_loja_heradash', (select coalesce(sum(faturamento), 0) from hera_dias where data between m and ate)),
      'condicao_semanal', cfg->'semanal'->>'condicao', 'pagamento_semanal', cfg->'semanal'->>'pagamento');
  end loop;

  return jsonb_build_object('hoje', p_hoje, 'semanas', semanas, 'meses', meses);
end $$;
revoke all on function public.premiacao_vendas(text, date, date) from public, anon, authenticated;
revoke all on function public.premiacoes_relatorio(date) from public, anon, authenticated;
