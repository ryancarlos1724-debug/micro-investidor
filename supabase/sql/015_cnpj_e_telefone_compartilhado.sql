-- 015: igreja com CNPJ e telefone compartilhado
--
-- Objetivo:
--  * O campo "cpf" do membro passa a aceitar CPF (11 números) OU CNPJ (14 números).
--  * O MESMO telefone pode estar em mais de um cadastro
--    (ex.: a igreja não tem telefone e usa o celular de uma pessoa,
--     e essa pessoa também é membro).
--  * CPF/CNPJ continua sem poder repetir (cada documento = um cadastro).
--
-- Pode rodar mais de uma vez sem problema.
-- Rode no Supabase: SQL Editor > New query > cole tudo > Run.

do $$
declare
  r record;
begin
  -- 1) Remove regras antigas que só aceitavam CPF com 11 números
  for r in
    select conname
    from pg_constraint
    where conrelid = 'public.membros'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%cpf%'
  loop
    execute format('alter table public.membros drop constraint %I', r.conname);
    raise notice 'Regra removida: %', r.conname;
  end loop;

  -- 2) Remove regras "telefone único" (constraint)
  for r in
    select conname
    from pg_constraint
    where conrelid = 'public.membros'::regclass
      and contype = 'u'
      and pg_get_constraintdef(oid) ilike '%telefone%'
  loop
    execute format('alter table public.membros drop constraint %I', r.conname);
    raise notice 'Telefone deixou de ser único: %', r.conname;
  end loop;

  -- 3) Remove índices únicos de telefone (se foram criados como índice)
  for r in
    select i.indexname
    from pg_indexes i
    where i.schemaname = 'public'
      and i.tablename = 'membros'
      and i.indexdef ilike 'create unique index%'
      and i.indexdef ilike '%telefone%'
  loop
    execute format('drop index public.%I', r.indexname);
    raise notice 'Índice único de telefone removido: %', r.indexname;
  end loop;
end $$;

-- 4) Nova regra: vazio, CPF (11 números) ou CNPJ (14 números)
alter table public.membros drop constraint if exists membros_cpf_ou_cnpj;
alter table public.membros
  add constraint membros_cpf_ou_cnpj
  check (cpf is null or cpf ~ '^([0-9]{11}|[0-9]{14})$')
  not valid; -- vale para cadastros novos e edições; não trava por causa de dados antigos

-- Conferência: lista as regras que ficaram na tabela de membros
select conname as regra, pg_get_constraintdef(oid) as definicao
from pg_constraint
where conrelid = 'public.membros'::regclass
order by conname;
