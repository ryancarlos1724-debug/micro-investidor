-- =====================================================================
-- 002 - Regras dos planos e funções de cadastro/alteração de membros
-- Rodar uma vez no Supabase: SQL Editor -> New query -> colar -> Run
-- =====================================================================

-- 1) Regras de segurança dos planos: vencimento entre 1 e 28, valor > 0
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'planos_dia_vencimento_1_28') then
    alter table public.planos_contribuicao
      add constraint planos_dia_vencimento_1_28 check (dia_vencimento between 1 and 28);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'planos_valor_positivo') then
    alter table public.planos_contribuicao
      add constraint planos_valor_positivo check (valor > 0);
  end if;
end $$;


-- 2) Cadastrar membro + primeiro plano de contribuição (tudo ou nada)
create or replace function public.cadastrar_membro(
  p_nome text,
  p_telefone text,
  p_email text,
  p_cpf text,
  p_data_inicio date,
  p_observacoes text,
  p_valor numeric,
  p_dia_vencimento int
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_membro_id uuid;
  v_inicio date := coalesce(p_data_inicio, current_date);
begin
  if coalesce(trim(p_nome), '') = '' then
    raise exception 'Informe o nome do membro.';
  end if;
  if p_valor is null or p_valor <= 0 then
    raise exception 'O valor da contribuição deve ser maior que zero.';
  end if;
  if p_dia_vencimento is null or p_dia_vencimento not between 1 and 28 then
    raise exception 'O dia de vencimento deve ser entre 1 e 28.';
  end if;

  insert into membros (nome, telefone, email, cpf, data_inicio, observacoes, status)
  values (
    trim(p_nome),
    nullif(trim(p_telefone), ''),
    nullif(lower(trim(p_email)), ''),
    nullif(trim(p_cpf), ''),
    v_inicio,
    nullif(trim(p_observacoes), ''),
    'ativo'
  )
  returning id into v_membro_id;

  insert into planos_contribuicao (membro_id, valor, dia_vencimento, vigencia_inicio)
  values (v_membro_id, p_valor, p_dia_vencimento, v_inicio);

  return v_membro_id;
end;
$$;


-- 3) Alterar valor/vencimento criando NOVA VERSÃO do plano
--    (o plano antigo é encerrado; contribuições já geradas não mudam)
create or replace function public.alterar_plano(
  p_membro_id uuid,
  p_valor numeric,
  p_dia_vencimento int
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_atual planos_contribuicao%rowtype;
  v_novo_id uuid;
begin
  if p_valor is null or p_valor <= 0 then
    raise exception 'O valor da contribuição deve ser maior que zero.';
  end if;
  if p_dia_vencimento is null or p_dia_vencimento not between 1 and 28 then
    raise exception 'O dia de vencimento deve ser entre 1 e 28.';
  end if;

  select * into v_atual
  from planos_contribuicao
  where membro_id = p_membro_id and vigencia_fim is null
  order by vigencia_inicio desc
  limit 1
  for update;

  -- Nada mudou: não cria versão nova
  if found and v_atual.valor = p_valor and v_atual.dia_vencimento = p_dia_vencimento then
    return v_atual.id;
  end if;

  -- Plano começou hoje (ou no futuro): só corrige, sem criar outra versão
  if found and v_atual.vigencia_inicio >= current_date then
    update planos_contribuicao
       set valor = p_valor, dia_vencimento = p_dia_vencimento
     where id = v_atual.id;
    return v_atual.id;
  end if;

  -- Encerra o plano atual ontem e abre um novo a partir de hoje
  if found then
    update planos_contribuicao
       set vigencia_fim = current_date - 1
     where id = v_atual.id;
  end if;

  insert into planos_contribuicao (membro_id, valor, dia_vencimento, vigencia_inicio)
  values (p_membro_id, p_valor, p_dia_vencimento, current_date)
  returning id into v_novo_id;

  return v_novo_id;
end;
$$;


-- 4) Só usuários logados podem chamar as funções (o RLS continua valendo)
revoke execute on function public.cadastrar_membro(text, text, text, text, date, text, numeric, int) from public, anon;
revoke execute on function public.alterar_plano(uuid, numeric, int) from public, anon;
grant execute on function public.cadastrar_membro(text, text, text, text, date, text, numeric, int) to authenticated;
grant execute on function public.alterar_plano(uuid, numeric, int) to authenticated;
