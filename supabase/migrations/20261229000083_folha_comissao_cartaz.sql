-- Folha: vendedora com cartaz de premiação no mês (tabela premiacoes) ganha a comissão da meta mensal batida
-- (dez/2026: 3,5% sem meta; 4% / 4,5% / 5% a partir de R$ 90 / 105 / 120 mil). Mesma regra de lib/folha.ts (comissaoDoCartaz).
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.folha_previa(date)'::regprocedure);
  d := replace(d, 'n_diarias int;', 'n_diarias int; pct_cartaz numeric;');
  d := replace(d, '        pct := coalesce(r.comissao_percentual, 0);',
'        pct_cartaz := null;
        if r.comissao_percentual is not null then
          select coalesce((select (x->>''comissao'')::numeric from jsonb_array_elements(pr.regras->''mensal'') x
                            where realizado >= (x->>''meta'')::numeric order by (x->>''meta'')::numeric desc limit 1),
                          (pr.regras->>''comissao_sem_meta'')::numeric)
            into pct_cartaz from premiacoes pr
           where pr.mes = p_mes and jsonb_array_length(coalesce(pr.regras->''mensal'', ''[]''::jsonb)) > 0;
        end if;
        pct := coalesce(pct_cartaz, r.comissao_percentual, 0);');
  if position('pct := coalesce(pct_cartaz' in d) = 0 then raise exception 'folha_previa: trecho não encontrado'; end if;
  execute d;
end $do$;
