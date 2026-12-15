-- =====================================================================
-- 016 - Pix pelo Mercado Pago, com aprovação automática
--   * Aceita "mercadopago" como forma de pagamento
--   * Guarda o Pix gerado e aplica a situação informada pelo Mercado Pago
--     (pago, estornado, cancelado), sem nunca dar baixa duas vezes
--   O Asaas continua funcionando. Pode rodar mais de uma vez.
-- Rodar no Supabase: SQL Editor -> New query -> colar -> Run
-- =====================================================================

-- 1) Se houver regra limitando os provedores, troca por uma com o Mercado Pago
do $$
declare
  r record;
begin
  for r in
    select conrelid::regclass as tabela, conname
    from pg_constraint
    where conrelid in ('public.pagamentos'::regclass, 'public.eventos_webhook'::regclass)
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%provedor%'
  loop
    execute format('alter table %s drop constraint %I', r.tabela, r.conname);
  end loop;
end $$;

alter table public.pagamentos add constraint pagamentos_provedor_valido
  check (provedor in ('manual', 'asaas', 'mercadopago')) not valid;
alter table public.eventos_webhook add constraint eventos_webhook_provedor_valido
  check (provedor in ('asaas', 'mercadopago')) not valid;


-- 2) Guarda o Pix gerado. Se o aviso de pagamento chegou antes, NÃO mexe na situação
create or replace function public.salvar_pix_mercadopago(
  p_contribuicao_id uuid,
  p_cobranca_id text,
  p_valor numeric,
  p_copia_cola text,
  p_qr_code text,
  p_link text
)
returns setof pagamentos
language sql
security definer
set search_path = public
as $$
  insert into pagamentos
    (contribuicao_id, provedor, id_cobranca_externa, valor, status, pix_copia_cola, qr_code_url, link_pagamento)
  values
    (p_contribuicao_id, 'mercadopago', p_cobranca_id, p_valor, 'pendente', p_copia_cola, p_qr_code, p_link)
  on conflict (provedor, id_cobranca_externa) do update
    set pix_copia_cola = excluded.pix_copia_cola,
        qr_code_url = excluded.qr_code_url,
        link_pagamento = excluded.link_pagamento
  returning *;
$$;


-- 3) Aplica a situação que o Mercado Pago informou
create or replace function public.aplicar_situacao_mercadopago(
  p_cobranca_id text,
  p_contribuicao_id uuid,
  p_situacao text,        -- 'pago', 'estornado', 'cancelado' ou 'pendente'
  p_valor_pago numeric,
  p_pago_em timestamptz,
  p_detalhe text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pag pagamentos%rowtype;
  v_resultado text := 'ignorado';
begin
  -- O aviso pode chegar antes de o Pix ser gravado: cria o registro
  insert into pagamentos (contribuicao_id, provedor, id_cobranca_externa, valor, status)
  select c.id, 'mercadopago', p_cobranca_id, c.valor, 'pendente'
  from contribuicoes c
  where c.id = p_contribuicao_id
  on conflict (provedor, id_cobranca_externa) do nothing;

  select * into v_pag
  from pagamentos
  where provedor = 'mercadopago' and id_cobranca_externa = p_cobranca_id
  for update;
  if not found then
    return 'desconhecido';
  end if;

  if p_situacao = 'pago' and v_pag.status in ('pendente', 'cancelado') then
    if coalesce(p_valor_pago, 0) < v_pag.valor then
      -- Valor menor que o da contribuição: não aprova sozinho
      v_resultado := 'valor_divergente';
      if not exists (
        select 1 from eventos_webhook
        where provedor = 'mercadopago' and evento_externo_id = p_cobranca_id || ':valor_divergente'
      ) then
        perform registrar_historico('pagamentos', v_pag.id, 'pix_valor_divergente',
          jsonb_build_object('cobranca', p_cobranca_id, 'esperado', v_pag.valor, 'recebido', p_valor_pago));
      end if;
    else
      update pagamentos
         set status = 'pago', pago_em = coalesce(p_pago_em, now())
       where id = v_pag.id;
      update contribuicoes
         set status = 'pago'
       where id = v_pag.contribuicao_id and status <> 'cancelado';
      perform registrar_historico('pagamentos', v_pag.id, 'pix_confirmado',
        jsonb_build_object('provedor', 'mercadopago', 'cobranca', p_cobranca_id, 'valor', p_valor_pago));
      v_resultado := 'pago';
    end if;

  elsif p_situacao = 'estornado' and v_pag.status = 'pago' then
    update pagamentos set status = 'estornado' where id = v_pag.id;
    update contribuicoes
       set status = 'pendente'
     where id = v_pag.contribuicao_id
       and status = 'pago'
       and not exists (
         select 1 from pagamentos
         where contribuicao_id = v_pag.contribuicao_id and status = 'pago' and id <> v_pag.id
       );
    perform registrar_historico('pagamentos', v_pag.id, 'pix_estornado',
      jsonb_build_object('provedor', 'mercadopago', 'cobranca', p_cobranca_id, 'detalhe', p_detalhe));
    v_resultado := 'estornado';

  elsif p_situacao = 'cancelado' and v_pag.status = 'pendente' then
    update pagamentos set status = 'cancelado' where id = v_pag.id;
    v_resultado := 'cancelado';
  end if;

  if v_resultado <> 'ignorado' then
    insert into eventos_webhook (provedor, evento_externo_id, tipo_evento, processado, processado_em)
    values ('mercadopago', p_cobranca_id || ':' || v_resultado, coalesce(p_detalhe, p_situacao), true, now())
    on conflict (provedor, evento_externo_id) do nothing;
  end if;

  return v_resultado;
end;
$$;

-- Só o servidor (Edge Functions) pode chamar
revoke execute on function public.salvar_pix_mercadopago(uuid, text, numeric, text, text, text) from public, anon, authenticated;
revoke execute on function public.aplicar_situacao_mercadopago(text, uuid, text, numeric, timestamptz, text) from public, anon, authenticated;
grant execute on function public.salvar_pix_mercadopago(uuid, text, numeric, text, text, text) to service_role;
grant execute on function public.aplicar_situacao_mercadopago(text, uuid, text, numeric, timestamptz, text) to service_role;


-- 4) Pix confirmado pelo Mercado Pago também aparece nas atividades do membro
create or replace function public.registrar_atividade_pix_pago()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.provedor in ('asaas', 'mercadopago') and new.status = 'pago' and old.status is distinct from 'pago' then
    insert into atividades_membro (membro_id, origem, acao, detalhes)
    select c.membro_id, 'membro', 'pix_pago',
           jsonb_build_object('contribuicao_id', c.id, 'competencia', c.competencia, 'valor', new.valor)
    from contribuicoes c
    where c.id = new.contribuicao_id;
  end if;
  return new;
end;
$$;

-- Conferir: devem aparecer 2 linhas
select proname as funcao_criada from pg_proc
where proname in ('salvar_pix_mercadopago', 'aplicar_situacao_mercadopago');
