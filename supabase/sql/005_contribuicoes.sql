-- =====================================================================
-- 005 - Contribuições mensais: gerar, dar baixa manual, desfazer, cancelar
-- Rodar uma vez no Supabase: SQL Editor -> New query -> colar -> Run
-- =====================================================================

-- 1) Registro no histórico administrativo
create or replace function public.registrar_historico(
  p_tabela text,
  p_registro_id uuid,
  p_acao text,
  p_detalhes jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Usuário logado precisa ser admin; chamadas automáticas (agendador) não têm usuário
  if auth.uid() is not null and not eh_admin() then
    raise exception 'Sem permissão.';
  end if;

  begin
    insert into historico_administrativo (administrador_id, tabela, registro_id, acao, detalhes)
    values (auth.uid(), p_tabela, p_registro_id, p_acao, p_detalhes);
  exception when foreign_key_violation then
    insert into historico_administrativo (administrador_id, tabela, registro_id, acao, detalhes)
    values (null, p_tabela, p_registro_id, p_acao,
            coalesce(p_detalhes, '{}'::jsonb) || jsonb_build_object('user_id', auth.uid()));
  end;
end;
$$;
revoke execute on function public.registrar_historico(text, uuid, text, jsonb) from public, anon;
grant execute on function public.registrar_historico(text, uuid, text, jsonb) to authenticated;


-- 2) Gerar as contribuições de uma competência (mês)
--    * Só membros ativos que já tinham entrado até o fim do mês
--    * Usa o plano vigente no mês e GUARDA o valor e o vencimento (retrato)
--    * Não duplica: se já existe para o membro naquele mês, ignora
create or replace function public.gerar_contribuicoes(p_competencia date)
returns int
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_inicio date := date_trunc('month', coalesce(p_competencia, hoje_brasil()))::date;
  v_fim date := (date_trunc('month', coalesce(p_competencia, hoje_brasil())) + interval '1 month - 1 day')::date;
  v_qtd int;
begin
  with planos_do_mes as (
    select distinct on (p.membro_id)
      p.id as plano_id, p.membro_id, p.valor, p.dia_vencimento
    from planos_contribuicao p
    join membros m on m.id = p.membro_id
    where m.status = 'ativo'
      and m.data_inicio <= v_fim
      and p.vigencia_inicio <= v_fim
      and (p.vigencia_fim is null or p.vigencia_fim >= v_inicio)
    order by p.membro_id, p.vigencia_inicio desc
  ),
  inseridas as (
    insert into contribuicoes (membro_id, plano_id, competencia, valor, vencimento, status)
    select membro_id, plano_id, v_inicio, valor,
           make_date(extract(year from v_inicio)::int, extract(month from v_inicio)::int, dia_vencimento),
           'pendente'
    from planos_do_mes
    on conflict (membro_id, competencia) do nothing
    returning id
  )
  select count(*) into v_qtd from inseridas;

  if v_qtd > 0 then
    perform registrar_historico('contribuicoes', null, 'gerar_competencia',
      jsonb_build_object('competencia', v_inicio, 'quantidade', v_qtd));
  end if;

  return v_qtd;
end;
$$;
revoke execute on function public.gerar_contribuicoes(date) from public, anon;
grant execute on function public.gerar_contribuicoes(date) to authenticated;


-- 3) Dar baixa manual (pagamento recebido fora do Pix automático)
create or replace function public.registrar_pagamento_manual(
  p_contribuicao_id uuid,
  p_pago_em date,
  p_observacao text
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_contrib contribuicoes%rowtype;
  v_pag_id uuid;
begin
  select * into v_contrib from contribuicoes where id = p_contribuicao_id for update;
  if not found then
    raise exception 'Contribuição não encontrada.';
  end if;
  if v_contrib.status = 'pago' then
    raise exception 'Esta contribuição já está paga.';
  end if;
  if v_contrib.status = 'cancelado' then
    raise exception 'Esta contribuição está cancelada.';
  end if;

  insert into pagamentos (contribuicao_id, provedor, valor, status, pago_em)
  values (
    v_contrib.id,
    'manual',
    v_contrib.valor,
    'pago',
    (coalesce(p_pago_em, hoje_brasil())::timestamp + time '12:00') at time zone 'America/Sao_Paulo'
  )
  returning id into v_pag_id;

  update contribuicoes set status = 'pago' where id = v_contrib.id;

  perform registrar_historico('pagamentos', v_pag_id, 'baixa_manual',
    jsonb_build_object('contribuicao_id', v_contrib.id, 'valor', v_contrib.valor,
                       'pago_em', p_pago_em, 'observacao', nullif(trim(p_observacao), '')));
end;
$$;
revoke execute on function public.registrar_pagamento_manual(uuid, date, text) from public, anon;
grant execute on function public.registrar_pagamento_manual(uuid, date, text) to authenticated;


-- 4) Desfazer uma baixa manual feita por engano
create or replace function public.desfazer_baixa_manual(p_contribuicao_id uuid, p_motivo text)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_pag_id uuid;
begin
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

  update contribuicoes set status = 'pendente' where id = p_contribuicao_id;

  perform registrar_historico('pagamentos', v_pag_id, 'desfazer_baixa_manual',
    jsonb_build_object('contribuicao_id', p_contribuicao_id, 'motivo', trim(p_motivo)));
end;
$$;
revoke execute on function public.desfazer_baixa_manual(uuid, text) from public, anon;
grant execute on function public.desfazer_baixa_manual(uuid, text) to authenticated;


-- 5) Cancelar uma contribuição (ex.: gerada por engano, membro isento no mês)
create or replace function public.cancelar_contribuicao(p_contribuicao_id uuid, p_motivo text)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_status text;
begin
  if char_length(trim(coalesce(p_motivo, ''))) < 3 then
    raise exception 'Informe o motivo do cancelamento.';
  end if;

  select status into v_status from contribuicoes where id = p_contribuicao_id for update;
  if v_status is null then
    raise exception 'Contribuição não encontrada.';
  end if;
  if v_status = 'pago' then
    raise exception 'Contribuição paga não pode ser cancelada. Desfaça a baixa antes.';
  end if;

  update contribuicoes set status = 'cancelado' where id = p_contribuicao_id;

  perform registrar_historico('contribuicoes', p_contribuicao_id, 'cancelar',
    jsonb_build_object('motivo', trim(p_motivo)));
end;
$$;
revoke execute on function public.cancelar_contribuicao(uuid, text) from public, anon;
grant execute on function public.cancelar_contribuicao(uuid, text) to authenticated;
