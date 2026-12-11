-- =====================================================================
-- 011 - Avisos automáticos de vencimento pelo WhatsApp
--   * 3 dias ANTES do vencimento: lembrete
--   * NO DIA do vencimento: aviso
--   * 3 dias DEPOIS do vencimento (se não pagou): cobrança gentil
--   Todo dia às 09:00 (Brasília) o banco chama a função "avisos-whatsapp",
--   que envia as mensagens. Cada aviso é enviado UMA vez só.
-- Rodar uma vez no Supabase: SQL Editor -> New query -> colar -> Run
-- =====================================================================

-- 1) Registro de cada aviso (enviado, com erro, de teste ou simulado)
create table if not exists public.avisos_whatsapp (
  id uuid primary key default gen_random_uuid(),
  contribuicao_id uuid not null references public.contribuicoes(id) on delete cascade,
  membro_id uuid not null references public.membros(id) on delete cascade,
  tipo text not null check (tipo in ('antes', 'dia', 'depois')),
  dia_referencia date not null,
  telefone text,
  mensagem text,
  status text not null check (status in ('enviado', 'erro', 'teste', 'simulado')),
  erro text,
  id_mensagem text,
  disparado_por text not null default 'agendamento' check (disparado_por in ('agendamento', 'administrador')),
  created_at timestamptz not null default now()
);

-- Nunca envia o mesmo aviso de verdade duas vezes
create unique index if not exists avisos_whatsapp_um_por_tipo
  on public.avisos_whatsapp (contribuicao_id, tipo)
  where status = 'enviado';

create index if not exists avisos_whatsapp_data_idx
  on public.avisos_whatsapp (created_at desc);

alter table public.avisos_whatsapp enable row level security;

drop policy if exists "admins leem avisos" on public.avisos_whatsapp;
create policy "admins leem avisos"
  on public.avisos_whatsapp
  for select
  to authenticated
  using (public.eh_admin());
-- (gravação só pelo servidor)


-- 2) Quem deve receber aviso num dia (padrão: hoje em Brasília)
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
        and a.status = 'enviado'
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


-- 3) Senha interna do agendamento (gerada aqui, ninguém precisa copiar)
create table if not exists public.configuracao_interna (
  chave text primary key,
  valor text not null
);
alter table public.configuracao_interna enable row level security;
-- sem nenhuma regra: só o servidor e o próprio banco leem

insert into public.configuracao_interna (chave, valor)
values ('avisos_token', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (chave) do nothing;


-- 4) Agendamento diário: 12:00 UTC = 09:00 em Brasília
create extension if not exists pg_net;
create extension if not exists pg_cron;

select cron.unschedule(jobid)
from cron.job
where jobname = 'avisos-whatsapp-diario';

select cron.schedule(
  'avisos-whatsapp-diario',
  '0 12 * * *',
  $$
    select net.http_post(
      url := 'https://jbjklnjqxutvcnpbxsxl.supabase.co/functions/v1/avisos-whatsapp',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-avisos-token', (select valor from public.configuracao_interna where chave = 'avisos_token')
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 60000
    );
  $$
);

-- Conferir: deve aparecer 'avisos-whatsapp-diario' na lista
select jobname, schedule, active from cron.job order by jobname;
