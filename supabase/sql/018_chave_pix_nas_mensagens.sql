-- =====================================================================
-- 018 - Chave Pix da igreja, usada nas mensagens de aviso do WhatsApp
--   Só administradores leem e alteram. Cada troca fica no histórico.
--   Não apaga nem altera nenhum cadastro. Pode rodar mais de uma vez.
-- Rodar no Supabase: SQL Editor -> New query -> colar -> Run
-- =====================================================================

-- 1) Uma linha só: a chave em uso
create table if not exists public.config_pix (
  id boolean primary key default true check (id),
  chave text not null check (char_length(chave) between 5 and 140),
  recebedor text not null check (char_length(recebedor) between 2 and 100),
  updated_at timestamptz not null default now()
);
alter table public.config_pix enable row level security;

drop policy if exists "admins leem a chave pix" on public.config_pix;
create policy "admins leem a chave pix"
  on public.config_pix
  for select
  to authenticated
  using (public.eh_admin());
-- (gravação só pela função abaixo)

revoke all on public.config_pix from anon, authenticated;
grant select on public.config_pix to authenticated;


-- 2) Salvar ou trocar a chave
create or replace function public.salvar_chave_pix(p_chave text, p_recebedor text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_antiga text;
begin
  if not eh_admin() then
    raise exception 'Sem permissão.';
  end if;
  if char_length(trim(coalesce(p_chave, ''))) < 5 then
    raise exception 'Informe a chave Pix.';
  end if;
  if char_length(trim(coalesce(p_recebedor, ''))) < 2 then
    raise exception 'Informe o nome de quem recebe.';
  end if;

  select chave into v_antiga from config_pix;

  insert into config_pix (id, chave, recebedor)
  values (true, trim(p_chave), trim(p_recebedor))
  on conflict (id) do update
    set chave = excluded.chave, recebedor = excluded.recebedor, updated_at = now();

  perform registrar_historico('config_pix', null, 'salvar_chave_pix',
    jsonb_build_object('chave_antiga', v_antiga, 'chave_nova', trim(p_chave), 'recebedor', trim(p_recebedor)));
end;
$$;
revoke execute on function public.salvar_chave_pix(text, text) from public, anon;
grant execute on function public.salvar_chave_pix(text, text) to authenticated;

select 'OK: agora cadastre a chave Pix na tela Avisos WhatsApp' as resultado;
