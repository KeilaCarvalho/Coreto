-- Gramatura (g/m²) dos tecidos, para aparecer na precificação junto com o fornecedor (09/12).
alter table public.insumos add column if not exists gramatura int check (gramatura is null or gramatura > 0);

-- Gramaturas informadas nas notas da Excim/Focus
update public.insumos set gramatura = 155 where lower(nome) = 'puro linho mykonos';
update public.insumos set gramatura = 185 where lower(nome) = 'rayon';
update public.insumos set gramatura = 60 where lower(nome) = 'ramie casablanca';
