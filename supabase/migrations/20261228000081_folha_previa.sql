-- Prévia da folha de um mês, com a mesma conta da tela Pessoas → Folha (lib/folha.ts, calcularFolha).
-- Usada pela rotina do dia 1º, que manda o resumo para a Keila conferir. Só lê: não grava nada.
-- Se mudar a conta em lib/folha.ts, mude aqui também.

create or replace function public.folha_norm(t text) returns text language sql immutable as $$
  select regexp_replace(upper(translate(coalesce(t, ''),
    'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ', 'aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC')), '[^A-Z0-9]', '', 'g') $$;

create or replace function public.folha_casar(p_equipe jsonb, p_so_vendas boolean)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r record; e record; passo int; nomes text[];
  usados int[] := '{}';
  achado jsonb := '{}'::jsonb;
begin
  -- Mesma regra de casarEquipe (lib/folha.ts): primeiro nome igual, depois começo do nome.
  for passo in 1..2 loop
    for r in
      select fr.pessoa_id, fr.nome_no_fluxo, p.nome, p.nome_vendas
        from folha_regras fr join pessoas p on p.id = fr.pessoa_id
       where fr.comissao_percentual is not null
         and (case when p_so_vendas then coalesce(fr.tipo_comissao, 'vendas') = 'vendas' else fr.ativo end)
       order by p.nome
    loop
      continue when achado ? r.pessoa_id::text;
      nomes := array(select folha_norm(x) from unnest(array[r.nome_no_fluxo, r.nome_vendas, r.nome]) x where x is not null and length(folha_norm(x)) >= 3);
      for e in select ord, folha_norm(el->>'nome') k, coalesce((el->>'valor')::numeric, 0) v
                 from jsonb_array_elements(p_equipe) with ordinality t(el, ord) order by ord loop
        continue when e.ord = any (usados) or e.k = '';
        if (passo = 1 and e.k = any (nomes))
           or (passo = 2 and length(e.k) >= 4 and exists (select 1 from unnest(nomes) c where c like e.k || '%' or e.k like c || '%')) then
          usados := usados || e.ord::int;
          achado := achado || jsonb_build_object(r.pessoa_id::text, e.v);
          exit;
        end if;
      end loop;
    end loop;
  end loop;
  return jsonb_build_object('achado', achado, 'usados', to_jsonb(usados));
end $$;
revoke all on function public.folha_casar(jsonb, boolean) from public, anon, authenticated;

create or replace function public.folha_previa(p_mes date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  f record;
  r record;
  equipe jsonb;
  usados int[];
  achado jsonb;
  vendas_loja numeric;
  fim_mes date := (p_mes + interval '1 month - 1 day')::date;
  linhas jsonb := '[]'::jsonb;
  sobra jsonb;
  -- por pessoa
  tipo text; aj_realizado numeric; aj_dias int; aj_pct numeric; realizado numeric; pct numeric; comissao numeric; fixo numeric; itens_c numeric; soma_c numeric;
  dias_calc int; dias int; vt numeric; desc_vt numeric; ajuda numeric; bonus numeric; itens_v numeric; soma_v numeric; n_diarias int;
begin
  select * into f from folhas where mes = p_mes;
  if not found then return jsonb_build_object('mes', p_mes, 'erro', 'Folha do mês ainda não existe (abre sozinha ao entrar na tela Folha).'); end if;

  select coalesce(vendedoras, '[]'::jsonb) into equipe from fluxo_meses where mes = p_mes;
  equipe := coalesce(equipe, '[]'::jsonb);

  select coalesce(sum((metricas->>'VALOR_TOTAL')::numeric), 0) into vendas_loja from hera_meses where mes = p_mes;
  if vendas_loja = 0 then
    select coalesce(sum(faturamento), 0) into vendas_loja from hera_dias where data between p_mes and fim_mes;
  end if;

  -- Casa as vendedoras com a "Equipe" do fluxo (comissão) e acha quem não está ligado a ninguém (ex.: Nuvemshop).
  achado := folha_casar(equipe, true)->'achado';
  usados := array(select jsonb_array_elements_text(folha_casar(equipe, false)->'usados')::int);
  select coalesce(jsonb_agg(jsonb_build_object('nome', el->>'nome', 'valor', (el->>'valor')::numeric)), '[]'::jsonb) into sobra
    from jsonb_array_elements(equipe) with ordinality t(el, ord)
   where not (ord = any (usados)) and coalesce((el->>'valor')::numeric, 0) <> 0;

  for r in
    select fr.*, p.nome from folha_regras fr join pessoas p on p.id = fr.pessoa_id where fr.ativo order by p.nome
  loop
    tipo := coalesce(r.tipo_comissao, 'vendas');
    aj_realizado := null; aj_dias := null; aj_pct := null;
    select fp.realizado, fp.dias_vt, fp.percentual into aj_realizado, aj_dias, aj_pct from folha_pessoas fp where fp.mes = p_mes and fp.pessoa_id = r.pessoa_id;
    select count(*), coalesce(sum(valor), 0) into n_diarias, comissao from folha_diarias where pessoa_id = r.pessoa_id and data between p_mes and fim_mes;

    if tipo = 'diaria' then
      realizado := n_diarias; pct := 0; comissao := round(comissao, 2);
    else
      realizado := coalesce(aj_realizado,
                            case when tipo = 'loja' then vendas_loja else (achado->>r.pessoa_id::text)::numeric end, 0);
      if tipo = 'loja' then
        select coalesce((m->>'percentual')::numeric, r.comissao_percentual, 0) into pct
          from (select null) x left join lateral (
            select m from jsonb_array_elements(coalesce(r.metas, '[]'::jsonb)) m
             where realizado >= (m->>'a_partir')::numeric order by (m->>'a_partir')::numeric desc limit 1) y on true;
      else
        pct := coalesce(r.comissao_percentual, 0);
      end if;
      pct := coalesce(aj_pct, pct);
      comissao := case when tipo = 'loja' or r.comissao_percentual is not null then round(realizado * pct, 2) else 0 end;
    end if;

    fixo := coalesce(r.fixo_mensal, 0);
    select coalesce(sum(valor), 0) into itens_c from folha_itens where mes = p_mes and pessoa_id = r.pessoa_id and parte = 'comissao';
    soma_c := round(comissao + fixo + itens_c, 2);

    dias_calc := 0;
    if r.recebe_vt then
      select count(*) into dias_calc from generate_series(f.vt_inicio, f.vt_fim, interval '1 day') g(d)
       where extract(dow from d) <> 0 and (extract(dow from d) <> 6 or r.vt_conta_sabado)
         and not (d::date = any (coalesce(f.feriados, '{}'::date[])));
    end if;
    dias := coalesce(aj_dias, dias_calc);
    vt := case when r.recebe_vt then round(dias * r.vt_tarifa, 2) else 0 end;
    desc_vt := case when r.recebe_vt and r.vt_desconta
                    then round(least(vt, case when r.salario_base is not null then r.salario_base * 0.06 else coalesce(r.vt_desconto_valor, 0) end), 2)
                    else 0 end;
    ajuda := coalesce(r.ajuda_custo, 0);
    bonus := coalesce(r.bonus_fixo, 0);
    select coalesce(sum(valor), 0) into itens_v from folha_itens where mes = p_mes and pessoa_id = r.pessoa_id and parte = 'vt';
    soma_v := round(vt - desc_vt + ajuda + bonus + itens_v, 2);

    linhas := linhas || jsonb_build_object(
      'nome', r.nome, 'tipo', tipo, 'realizado', realizado, 'realizado_ajustado', aj_realizado is not null,
      'percentual', pct, 'comissao', comissao, 'fixo', fixo, 'lancamentos_comissao', itens_c, 'total_comissao', soma_c,
      'dias_vt', dias, 'vt', vt, 'desconto_vt', desc_vt, 'ajuda_custo', ajuda, 'bonus', bonus, 'lancamentos_vt', itens_v, 'total_vt', soma_v,
      'total', round(soma_c + soma_v, 2));
  end loop;

  return jsonb_build_object(
    'mes', p_mes, 'periodo_vt', jsonb_build_array(f.vt_inicio, f.vt_fim), 'feriados', to_jsonb(f.feriados), 'fechada_em', f.fechada_em,
    'vendas_loja', round(vendas_loja, 2), 'pessoas', linhas, 'vendas_sem_vendedora', sobra,
    'total_comissoes', (select coalesce(sum((l->>'total_comissao')::numeric), 0) from jsonb_array_elements(linhas) l),
    'total_vt', (select coalesce(sum((l->>'total_vt')::numeric), 0) from jsonb_array_elements(linhas) l),
    'total', (select coalesce(sum((l->>'total')::numeric), 0) from jsonb_array_elements(linhas) l),
    'retiradas_abertas', (select count(*) from retirada_parcelas where situacao = 'aberta' and vencimento <= (p_mes + interval '2 months - 1 day')::date));
end $$;
revoke all on function public.folha_previa(date) from public, anon, authenticated;
