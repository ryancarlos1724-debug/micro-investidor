-- =====================================================================
-- TESTE: cria 500 membros FALSOS com 6 meses de contribuições (3.000)
--   * Todos ficam marcados com [TESTE-500] nas observações
--   * Telefones com DDD 00 e e-mails ".example": não existem, ninguém recebe nada
--   * Enquanto existirem, os totais do Dashboard incluem estes membros
--   Para apagar: rode o arquivo remover_500_membros.sql
-- =====================================================================
do $$
begin
  if exists (select 1 from public.membros where observacoes = '[TESTE-500]') then
    raise exception 'Os membros de teste já existem. Rode antes o remover_500_membros.sql.';
  end if;
end $$;

begin;

insert into public.membros (nome, telefone, email, cpf, data_inicio, observacoes, status)
select 'Teste ' || lpad(n::text, 3, '0') || ' ' ||
         (array['Ana','Bruno','Carla','Daniel','Elisa','Fabio','Gabi','Heitor','Iris','Joao'])[1 + n % 10] || ' ' ||
         (array['Silva','Souza','Costa','Lima','Rocha','Alves','Dias'])[1 + n % 7],
       '009' || lpad(n::text, 8, '0'),
       'teste' || lpad(n::text, 3, '0') || '@teste.example',
       '999' || lpad(n::text, 8, '0'),
       (date_trunc('month', public.hoje_brasil()) - interval '5 months')::date,
       '[TESTE-500]',
       'ativo'
from generate_series(1, 500) n;

insert into public.planos_contribuicao (membro_id, valor, dia_vencimento, vigencia_inicio)
select id, 50 + (right(cpf, 3)::int % 10) * 10, 1 + right(cpf, 3)::int % 28, data_inicio
from public.membros where observacoes = '[TESTE-500]';

-- Meses anteriores: metade paga, metade atrasada. Mês atual: 1 em cada 5 paga.
insert into public.contribuicoes (membro_id, plano_id, competencia, valor, vencimento, status)
select m.id, p.id, mes::date, p.valor, mes::date + (p.dia_vencimento - 1),
       case
         when mes::date = date_trunc('month', public.hoje_brasil())::date
           then case when right(m.cpf, 3)::int % 5 = 0 then 'pago' else 'pendente' end
         when (right(m.cpf, 3)::int + extract(month from mes)::int) % 2 = 0 then 'pago'
         else 'pendente'
       end
from public.membros m
join public.planos_contribuicao p on p.membro_id = m.id
cross join generate_series(
  date_trunc('month', public.hoje_brasil()) - interval '5 months',
  date_trunc('month', public.hoje_brasil()),
  interval '1 month') mes
where m.observacoes = '[TESTE-500]';

insert into public.pagamentos (contribuicao_id, provedor, valor, status, pago_em)
select c.id, 'manual', c.valor, 'pago', least(c.vencimento::timestamptz, now())
from public.contribuicoes c
join public.membros m on m.id = c.membro_id
where m.observacoes = '[TESTE-500]' and c.status = 'pago';

commit;

-- Conferir: 500 membros e 3000 contribuições
select count(distinct m.id) as membros, count(c.id) as contribuicoes,
       count(*) filter (where c.status = 'pendente' and c.vencimento < public.hoje_brasil()) as atrasadas
from public.membros m join public.contribuicoes c on c.membro_id = m.id
where m.observacoes = '[TESTE-500]';
