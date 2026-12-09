-- =====================================================================
-- 009 - Pix pelo Asaas
--   * Guarda o código do cliente no Asaas (para não criar duplicado)
--   * Guarda o link de pagamento da cobrança
--   * Processa os avisos (webhook) do Asaas de forma idempotente:
--     o mesmo aviso recebido duas vezes só é processado uma vez
-- Rodar uma vez no Supabase: SQL Editor -> New query -> colar -> Run
-- =====================================================================

alter table public.membros add column if not exists asaas_cliente_id text;
alter table public.pagamentos add column if not exists link_pagamento text;

create index if not exists pagamentos_contribuicao_idx on public.pagamentos (contribuicao_id);


-- Processa um aviso do Asaas. Só o servidor (Edge Function) pode chamar.
create or replace function public.processar_evento_asaas(
  p_evento_id text,
  p_tipo text,
  p_cobranca_id text,
  p_pago_em date,
  p_valor numeric
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_evento_id uuid;
  v_pag pagamentos%rowtype;
  v_resultado text := 'ignorado';
begin
  -- Idempotência: se o evento já chegou antes, não processa de novo
  insert into eventos_webhook (provedor, evento_externo_id, tipo_evento)
  values ('asaas', p_evento_id, p_tipo)
  on conflict (provedor, evento_externo_id) do nothing
  returning id into v_evento_id;

  if v_evento_id is null then
    return 'duplicado';
  end if;

  if p_cobranca_id is not null then
    select * into v_pag
    from pagamentos
    where provedor = 'asaas' and id_cobranca_externa = p_cobranca_id
    for update;

    if found then
      if p_tipo in ('PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED') then
        update pagamentos
           set status = 'pago',
               pago_em = coalesce(
                 (p_pago_em::timestamp + time '12:00') at time zone 'America/Sao_Paulo',
                 now())
         where id = v_pag.id;

        update contribuicoes
           set status = 'pago'
         where id = v_pag.contribuicao_id and status <> 'cancelado';

        perform registrar_historico('pagamentos', v_pag.id, 'pix_confirmado',
          jsonb_build_object('evento', p_tipo, 'cobranca', p_cobranca_id, 'valor', p_valor));
        v_resultado := 'pago';

      elsif p_tipo in ('PAYMENT_REFUNDED', 'PAYMENT_CHARGEBACK_REQUESTED') then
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
          jsonb_build_object('evento', p_tipo, 'cobranca', p_cobranca_id));
        v_resultado := 'estornado';

      elsif p_tipo = 'PAYMENT_DELETED' then
        update pagamentos set status = 'cancelado' where id = v_pag.id and status = 'pendente';
        v_resultado := 'cancelado';
      end if;
    end if;
  end if;

  update eventos_webhook
     set processado = true, processado_em = now()
   where id = v_evento_id;

  return v_resultado;
end;
$$;

revoke execute on function public.processar_evento_asaas(text, text, text, date, numeric) from public, anon, authenticated;
grant execute on function public.processar_evento_asaas(text, text, text, date, numeric) to service_role;
