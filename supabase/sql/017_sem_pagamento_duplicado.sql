-- =====================================================================
-- 017 - Evita cobrança e pagamento em dobro
--   1) O mesmo CPF/CNPJ não pode estar em dois cadastros
--   2) Desfazer baixa manual não reabre a contribuição se um Pix também foi pago
--   3) Lista pagamentos em dobro para o alerta do Dashboard
--   Não apaga nem altera nenhum cadastro. Pode rodar mais de uma vez.
-- Rodar no Supabase: SQL Editor -> New query -> colar -> Run
-- =====================================================================

-- 1) Só cria a regra se não houver repetidos (o resultado no fim avisa)
do $$
begin
  if not exists (
    select 1 from public.membros
    where regexp_replace(coalesce(cpf, ''), '\D', '', 'g') <> ''
    group by regexp_replace(cpf, '\D', '', 'g')
    having count(*) > 1
  ) then
    create unique index if not exists membros_cpf_unico
      on public.membros (regexp_replace(cpf, '\D', '', 'g'))
      where regexp_replace(coalesce(cpf, ''), '\D', '', 'g') <> '';
  end if;
end $$;


-- 2) Desfazer baixa manual
create or replace function public.desfazer_baixa_manual(p_contribuicao_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pag_id uuid;
begin
  if not eh_admin() then
    raise exception 'Sem permissão.';
  end if;
  if char_length(trim(coalesce(p_motivo, ''))) < 3 then
    raise exception 'Informe o motivo para desfazer a baixa.';
  end if;

  update pagamentos
     set status = 'estornado'
   where contribuicao_id = p_contribuicao_id
     and provedor = 'manual'
     and status = 'pago'
  returning id into v_pag_id;

  if v_pag_id is null then
    raise exception 'Não há baixa manual para desfazer nesta contribuição.';
  end if;

  update contribuicoes
     set status = 'pendente'
   where id = p_contribuicao_id
     and status = 'pago'
     and not exists (
       select 1 from pagamentos
       where contribuicao_id = p_contribuicao_id and status = 'pago'
     );

  perform registrar_historico('pagamentos', v_pag_id, 'desfazer_baixa_manual',
    jsonb_build_object('contribuicao_id', p_contribuicao_id, 'motivo', trim(p_motivo)));
end;
$$;
revoke execute on function public.desfazer_baixa_manual(uuid, text) from public, anon;
grant execute on function public.desfazer_baixa_manual(uuid, text) to authenticated;


-- 3) Contribuições com mais de um pagamento, ou pagas depois de canceladas
create or replace function public.pagamentos_para_conferir()
returns table (
  contribuicao_id uuid, nome text, competencia date, situacao text,
  pagamentos bigint, total_pago numeric, valor numeric
)
language sql
stable
security definer
set search_path = public
as $$
  select c.id, m.nome, c.competencia, c.status, count(p.id), sum(p.valor), c.valor
  from pagamentos p
  join contribuicoes c on c.id = p.contribuicao_id
  join membros m on m.id = c.membro_id
  where eh_admin() and p.status = 'pago'
  group by c.id, m.nome, c.competencia, c.status, c.valor
  having count(p.id) > 1 or c.status = 'cancelado'
  order by c.competencia desc, m.nome;
$$;
revoke execute on function public.pagamentos_para_conferir() from public, anon;
grant execute on function public.pagamentos_para_conferir() to authenticated;


-- RESULTADO: "OK" ou a lista dos cadastros com CPF/CNPJ repetido.
-- Se aparecer alguém, corrija em Membros e rode este arquivo de novo.
with docs as (
  select nome, status, regexp_replace(cpf, '\D', '', 'g') as doc
  from public.membros
  where regexp_replace(coalesce(cpf, ''), '\D', '', 'g') <> ''
),
repetidos as (
  select nome, status, doc from docs
  where doc in (select doc from docs group by doc having count(*) > 1)
)
select 'CPF/CNPJ REPETIDO: a regra ainda NÃO foi criada' as resultado,
       nome, status, 'final ' || right(doc, 4) as documento
from repetidos
union all
select 'OK: CPF/CNPJ não pode mais repetir', null, null, null
where not exists (select 1 from repetidos)
order by documento, nome;
