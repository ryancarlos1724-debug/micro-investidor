-- =====================================================================
-- 012 - Plano B dos avisos: envio MANUAL pelo WhatsApp do administrador
--   Enquanto a conta oficial da Meta não está liberada, o ADM clica em
--   "Enviar pelo WhatsApp", o WhatsApp abre com a mensagem pronta e o
--   sistema registra o aviso como "manual" (não aparece de novo depois).
-- Rodar uma vez no Supabase: SQL Editor -> New query -> colar -> Run
-- =====================================================================

-- 1) Novo status "manual"
alter table public.avisos_whatsapp drop constraint if exists avisos_whatsapp_status_check;
alter table public.avisos_whatsapp
  add constraint avisos_whatsapp_status_check
  check (status in ('enviado', 'erro', 'teste', 'simulado', 'manual'));

-- 2) Aviso enviado (pela Meta ou manual) conta uma vez só
drop index if exists public.avisos_whatsapp_um_por_tipo;
create unique index avisos_whatsapp_um_por_tipo
  on public.avisos_whatsapp (contribuicao_id, tipo)
  where status in ('enviado', 'manual');

-- 3) Quem deve receber aviso: ignora também os já enviados manualmente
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
        and a.tipo = case
                       when c.vencimento = dia.d + 3 then 'antes'
                       when c.vencimento = dia.d     then 'dia'
                       else 'depois'
                     end
    )
  order by m.nome;
$$;
revoke execute on function public.avisos_do_dia(date) from public, anon;
grant execute on function public.avisos_do_dia(date) to authenticated, service_role;

-- 4) Registrar um aviso enviado manualmente (só administrador)
create or replace function public.registrar_aviso_manual(
  p_contribuicao_id uuid,
  p_tipo text,
  p_dia date,
  p_telefone text,
  p_mensagem text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_membro uuid;
begin
  if not eh_admin() then
    raise exception 'Sem permissão.';
  end if;
  if p_tipo not in ('antes', 'dia', 'depois') then
    raise exception 'Tipo de aviso inválido.';
  end if;

  select membro_id into v_membro from contribuicoes where id = p_contribuicao_id;
  if v_membro is null then
    raise exception 'Contribuição não encontrada.';
  end if;

  insert into avisos_whatsapp
    (contribuicao_id, membro_id, tipo, dia_referencia, telefone, mensagem, status, disparado_por)
  values
    (p_contribuicao_id, v_membro, p_tipo, p_dia, p_telefone, p_mensagem, 'manual', 'administrador')
  on conflict do nothing;   -- já registrado: não duplica
end;
$$;
revoke execute on function public.registrar_aviso_manual(uuid, text, date, text, text) from public, anon;
grant execute on function public.registrar_aviso_manual(uuid, text, date, text, text) to authenticated;
