-- =====================================================================
-- TESTE: apaga SÓ os 500 membros falsos criados pelo criar_500_membros.sql
--   Só apaga quem tem [TESTE-500] nas observações E e-mail "@teste.example".
--   Os membros de verdade não são tocados.
-- =====================================================================
begin;

create temporary table alvo on commit drop as
select id, user_id from public.membros
where observacoes = '[TESTE-500]' and email like 'teste%@teste.example';

delete from public.pagamentos where contribuicao_id in
  (select c.id from public.contribuicoes c where c.membro_id in (select id from alvo));
delete from public.contribuicoes where membro_id in (select id from alvo);
delete from public.planos_contribuicao where membro_id in (select id from alvo);
delete from public.membros where id in (select id from alvo);

-- Logins criados para membros de teste (nunca apaga login de administrador)
delete from auth.users
where id in (select user_id from alvo where user_id is not null)
  and id not in (select user_id from public.administradores where user_id is not null);

commit;

-- Conferir: deve dar 0
select count(*) as membros_de_teste_restantes from public.membros where observacoes = '[TESTE-500]';
