-- =====================================================================
-- 007 - Corrige o registro no histórico administrativo
--   (a tabela administradores não tem coluna "id"; usamos o id do login)
-- Rodar uma vez no Supabase: SQL Editor -> New query -> colar -> Run
-- =====================================================================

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
    -- Se a coluna aponta para outra tabela, grava o id do login dentro dos detalhes
    insert into historico_administrativo (administrador_id, tabela, registro_id, acao, detalhes)
    values (null, p_tabela, p_registro_id, p_acao,
            coalesce(p_detalhes, '{}'::jsonb) || jsonb_build_object('user_id', auth.uid()));
  end;
end;
$$;
revoke execute on function public.registrar_historico(text, uuid, text, jsonb) from public, anon;
grant execute on function public.registrar_historico(text, uuid, text, jsonb) to authenticated;
