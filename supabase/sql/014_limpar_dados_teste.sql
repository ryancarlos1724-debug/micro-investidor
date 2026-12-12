-- =====================================================================
-- 014 - LIMPAR DADOS DE TESTE (deixar o sistema "novo")
--
-- APAGA DE VEZ (não tem como desfazer):
--   membros, logins dos membros (Área do Investidor), planos, contribuições,
--   pagamentos/Pix, avisos de WhatsApp, pedidos de saída, atividades,
--   eventos do Asaas e histórico administrativo.
--
-- MANTÉM:
--   administradores e os logins deles, configurações internas
--   (agendamentos e senha interna dos avisos).
--
-- Como rodar no Supabase (SQL Editor -> New query):
--   1) Rode só a PARTE 1 e confira os números.
--   2) Se estiver tudo certo, rode a PARTE 2.
-- =====================================================================


-- ---------------------- PARTE 1: CONFERIR (não apaga nada) ----------------------
select 'membros' as tabela, count(*) from public.membros
union all select 'logins de membros', count(*) from public.membros where user_id is not null
union all select 'planos', count(*) from public.planos_contribuicao
union all select 'contribuições', count(*) from public.contribuicoes
union all select 'pagamentos', count(*) from public.pagamentos
union all select 'avisos WhatsApp', count(*) from public.avisos_whatsapp
union all select 'pedidos de saída', count(*) from public.solicitacoes_saida
union all select 'atividades', count(*) from public.atividades_membro
union all select 'eventos Asaas', count(*) from public.eventos_webhook
union all select 'histórico administrativo', count(*) from public.historico_administrativo
union all select 'administradores (FICAM)', count(*) from public.administradores;


-- ---------------------- PARTE 2: APAGAR (rode só depois de conferir) ----------------------
begin;

-- Logins dos membros (nunca apaga login de administrador)
delete from auth.users u
where u.id in (select m.user_id from public.membros m where m.user_id is not null)
  and u.id not in (select a.user_id from public.administradores a where a.user_id is not null);

-- Dados de teste. Se alguma outra tabela depender destas, dá erro e NADA é apagado.
truncate table
  public.avisos_whatsapp,
  public.atividades_membro,
  public.solicitacoes_saida,
  public.eventos_webhook,
  public.pagamentos,
  public.contribuicoes,
  public.planos_contribuicao,
  public.historico_administrativo,
  public.membros;

commit;

-- Conferir: tudo deve estar 0, menos administradores
select 'membros' as tabela, count(*) from public.membros
union all select 'contribuições', count(*) from public.contribuicoes
union all select 'pagamentos', count(*) from public.pagamentos
union all select 'avisos WhatsApp', count(*) from public.avisos_whatsapp
union all select 'administradores (FICAM)', count(*) from public.administradores;
