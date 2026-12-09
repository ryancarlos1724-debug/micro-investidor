-- =====================================================================
-- 006 - Geração automática das contribuições (todo dia, 06:00 de Brasília)
--   A função não duplica, então rodar todo dia é seguro: ela só cria
--   o que ainda falta (ex.: membro cadastrado no meio do mês).
--   A partir do dia 20, já gera também as do mês seguinte.
-- Rodar uma vez no Supabase: SQL Editor -> New query -> colar -> Run
-- =====================================================================

create extension if not exists pg_cron;

-- Remove o agendamento antigo, se existir (permite rodar este arquivo de novo)
select cron.unschedule(jobid)
from cron.job
where jobname = 'gerar-contribuicoes-diario';

select cron.schedule(
  'gerar-contribuicoes-diario',
  '0 9 * * *',  -- 09:00 UTC = 06:00 em Brasília
  $$
    select public.gerar_contribuicoes(public.hoje_brasil());
    select public.gerar_contribuicoes((public.hoje_brasil() + interval '1 month')::date)
    where extract(day from public.hoje_brasil()) >= 20;
  $$
);

-- Conferir: deve aparecer 1 linha com o agendamento
select jobname, schedule, active from cron.job;
