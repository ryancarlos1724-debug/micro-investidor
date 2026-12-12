-- =====================================================================
-- 013 - Cobrança manual em TODO dia depois do vencimento
--   * "3 dias antes" e "no dia": continuam indo uma vez só
--   * "depois do vencimento": pode ir uma vez POR DIA, enquanto não pagar
--   * O envio automático (quando a Meta liberar) continua só no 3º dia;
--     os outros dias são cobrança manual pelo botão "Enviar pelo WhatsApp".
-- Rodar uma vez no Supabase (depois do 012): SQL Editor -> New query -> Run
-- =====================================================================

-- 1) Regras de "não repetir"
drop index if exists public.avisos_whatsapp_um_por_tipo;

-- antes / dia: uma vez só por contribuição
create unique index if not exists avisos_whatsapp_um_por_tipo
  on public.avisos_whatsapp (contribuicao_id, tipo)
  where status in ('enviado', 'manual') and tipo in ('antes', 'dia');

-- depois: uma vez por dia por contribuição
create unique index if not exists avisos_whatsapp_depois_um_por_dia
  on public.avisos_whatsapp (contribuicao_id, dia_referencia)
  where status in ('enviado', 'manual') and tipo = 'depois';


-- 2) Lista automática (3 antes, no dia, 3 depois) com a regra nova do "depois"
create or replace function public.avisos_do_dia(p_dia date default null)
returns table (
  contribuicao_id uuid, membro_id uuid, nome text, telefone text,
  valor numeric, vencimento date, competencia date, tipo text
)
language sql
stable
security definer
set search_path = public
as $$
  with dia as (select coalesce(p_dia, hoje_brasil()) as d)
  select c.id, m.id, m.nome, m.telefone, c.valor, c.vencimento, c.competencia,
         case
           when c.vencimento = dia.d + 3 then 'antes'
           when c.vencimento = dia.d     then 'dia'
           else 'depois'
         end
  from contribuicoes c
  join membros m on m.id = c.membro_id
  cross join dia
  where (auth.uid() is null or eh_admin())          -- servidor ou administrador
    and m.status = 'ativo'
    and c.status in ('pendente', 'atrasado')
    and c.vencimento in (dia.d + 3, dia.d, dia.d - 3)
    and not exists (
      select 1 from avisos_whatsapp a
      where a.contribuicao_id = c.id
        and a.status in ('enviado', 'manual')
        and (
          (c.vencimento = dia.d + 3 and a.tipo = 'antes')
          or (c.vencimento = dia.d and a.tipo = 'dia')
          or (c.vencimento = dia.d - 3 and a.tipo = 'depois' and a.dia_referencia = dia.d)
        )
    )
  order by m.nome;
$$;
revoke execute on function public.avisos_do_dia(date) from public, anon;
grant execute on function public.avisos_do_dia(date) to authenticated, service_role;


-- 3) Atrasados para cobrança manual num dia (fora do 3º dia, que já está na lista acima)
create or replace function public.atrasados_para_cobrar(p_dia date default null)
returns table (
  contribuicao_id uuid, membro_id uuid, nome text, telefone text,
  valor numeric, vencimento date, competencia date, dias_atraso integer
)
language sql
stable
security definer
set search_path = public
as $$
  with dia as (select coalesce(p_dia, hoje_brasil()) as d)
  select c.id, m.id, m.nome, m.telefone, c.valor, c.vencimento, c.competencia,
         (dia.d - c.vencimento)::integer
  from contribuicoes c
  join membros m on m.id = c.membro_id
  cross join dia
  where eh_admin()
    and m.status = 'ativo'
    and c.status in ('pendente', 'atrasado')
    and c.vencimento < dia.d
    and c.vencimento <> dia.d - 3
    and not exists (
      select 1 from avisos_whatsapp a
      where a.contribuicao_id = c.id
        and a.tipo = 'depois'
        and a.dia_referencia = dia.d
        and a.status in ('enviado', 'manual')
    )
  order by c.vencimento, m.nome;
$$;
revoke execute on function public.atrasados_para_cobrar(date) from public, anon;
grant execute on function public.atrasados_para_cobrar(date) to authenticated;
