-- =====================================================================
-- 008 - Baixa manual com permissão de servidor
--   A tabela "pagamentos" não aceita gravação direta do navegador (regra
--   de segurança). Estas funções rodam como servidor, mas SÓ depois de
--   confirmar que quem pediu é um administrador ativo.
-- Rodar uma vez no Supabase: SQL Editor -> New query -> colar -> Run
-- =====================================================================

create or replace function public.registrar_pagamento_manual(
  p_contribuicao_id uuid,
  p_pago_em date,
  p_observacao text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_contrib contribuicoes%rowtype;
  v_pag_id uuid;
begin
  if not eh_admin() then
    raise exception 'Sem permissão.';
  end if;
  if p_pago_em is not null and p_pago_em > hoje_brasil() then
    raise exception 'A data do pagamento não pode ser no futuro.';
  end if;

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

  update contribuicoes set status = 'pendente' where id = p_contribuicao_id;

  perform registrar_historico('pagamentos', v_pag_id, 'desfazer_baixa_manual',
    jsonb_build_object('contribuicao_id', p_contribuicao_id, 'motivo', trim(p_motivo)));
end;
$$;
revoke execute on function public.desfazer_baixa_manual(uuid, text) from public, anon;
grant execute on function public.desfazer_baixa_manual(uuid, text) to authenticated;


create or replace function public.cancelar_contribuicao(p_contribuicao_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
begin
  if not eh_admin() then
    raise exception 'Sem permissão.';
  end if;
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
