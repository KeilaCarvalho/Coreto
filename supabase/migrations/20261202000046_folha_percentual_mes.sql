-- Percentual de comissão ajustado só para um mês (em branco: vale o da regra).
alter table public.folha_pessoas add column if not exists percentual numeric(6,4) check (percentual is null or (percentual >= 0 and percentual <= 0.3));
