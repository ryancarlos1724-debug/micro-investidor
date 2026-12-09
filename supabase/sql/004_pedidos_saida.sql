-- =====================================================================
-- 004 - "Deixar de ser Investidor": pedidos de saída
--   * O membro pede pelo link pessoal (sem login), informando o motivo
--   * O administrador também pode registrar o pedido
--   * Os pedidos aparecem como alerta no painel até alguém atender
-- Rodar uma vez no Supabase: SQL Editor -> New query -> colar -> Run
-- =====================================================================

-- 1) Verificação de administrador (usada nas regras de acesso abaixo)
create or replace function public.eh_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from administradores
    where user_id = auth.uid() and ativo = true
  );
$$;
revoke execute on function public.eh_admin() from public, anon;
grant execute on function public.eh_admin() to authenticated;


-- 2) Link pessoal de cada membro (código secreto, impossível de adivinhar)
alter table public.membros
  add column if not exists token_publico uuid not null default gen_random_uuid();

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'membros_token_publico_unico') then
    alter table public.membros add constraint membros_token_publico_unico unique (token_publico);
  end if;
end $$;


-- 3) Tabela de pedidos de saída
create table if not exists public.solicitacoes_saida (
  id uuid primary key default gen_random_uuid(),
  membro_id uuid not null references public.membros(id) on delete cascade,
  motivo text not null check (char_length(trim(motivo)) between 3 and 1000),
  origem text not null check (origem in ('membro', 'administrador')),
  status text not null default 'pendente'
    check (status in ('pendente', 'contatado', 'permaneceu', 'desligado')),
  observacao_admin text,
  created_at timestamptz not null default now(),
  atendido_em timestamptz,
  atendido_por uuid references auth.users(id)
);

-- Só pode existir UM pedido em aberto por membro (evita pedidos repetidos)
create unique index if not exists solicitacoes_saida_uma_aberta
  on public.solicitacoes_saida (membro_id)
  where status in ('pendente', 'contatado');

create index if not exists solicitacoes_saida_status_idx
  on public.solicitacoes_saida (status, created_at desc);

alter table public.solicitacoes_saida enable row level security;

drop policy if exists "admins gerenciam pedidos de saida" on public.solicitacoes_saida;
create policy "admins gerenciam pedidos de saida"
  on public.solicitacoes_saida
  for all
  to authenticated
  using (public.eh_admin())
  with check (public.eh_admin());


-- 4) Página pública: consultar o link (mostra só o primeiro nome)
create or replace function public.consultar_link_saida(p_token uuid)
returns table (primeiro_nome text, pedido_aberto boolean)
language sql
stable
security definer
set search_path = public
as $$
  select
    split_part(m.nome, ' ', 1),
    exists (
      select 1 from solicitacoes_saida s
      where s.membro_id = m.id and s.status in ('pendente', 'contatado')
    )
  from membros m
  where m.token_publico = p_token
    and m.status = 'ativo';
$$;


-- 5) Página pública: o membro envia o pedido com o motivo
create or replace function public.solicitar_saida(p_token uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_membro_id uuid;
begin
  if char_length(trim(coalesce(p_motivo, ''))) < 3 then
    raise exception 'Escreva o motivo, por favor.';
  end if;
  if char_length(p_motivo) > 1000 then
    raise exception 'O motivo deve ter no máximo 1000 caracteres.';
  end if;

  select id into v_membro_id
  from membros
  where token_publico = p_token and status = 'ativo';

  if v_membro_id is null then
    raise exception 'Link inválido ou expirado.';
  end if;

  if exists (
    select 1 from solicitacoes_saida
    where membro_id = v_membro_id and status in ('pendente', 'contatado')
  ) then
    raise exception 'Já recebemos seu pedido. Em breve um administrador entrará em contato.';
  end if;

  insert into solicitacoes_saida (membro_id, motivo, origem)
  values (v_membro_id, trim(p_motivo), 'membro');
end;
$$;

revoke execute on function public.consultar_link_saida(uuid) from public;
revoke execute on function public.solicitar_saida(uuid, text) from public;
grant execute on function public.consultar_link_saida(uuid) to anon, authenticated;
grant execute on function public.solicitar_saida(uuid, text) to anon, authenticated;


-- 6) Administrador atende o pedido
--    'desligado' também marca o membro como inativo (não gera mais cobranças)
create or replace function public.atender_pedido_saida(
  p_pedido_id uuid,
  p_status text,
  p_observacao text
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_membro_id uuid;
begin
  if p_status not in ('contatado', 'permaneceu', 'desligado') then
    raise exception 'Situação inválida.';
  end if;

  update solicitacoes_saida
     set status = p_status,
         observacao_admin = nullif(trim(p_observacao), ''),
         atendido_em = now(),
         atendido_por = auth.uid()
   where id = p_pedido_id
  returning membro_id into v_membro_id;

  if v_membro_id is null then
    raise exception 'Pedido não encontrado ou sem permissão.';
  end if;

  if p_status = 'desligado' then
    update membros set status = 'inativo', updated_at = now() where id = v_membro_id;
  end if;
end;
$$;

revoke execute on function public.atender_pedido_saida(uuid, text, text) from public, anon;
grant execute on function public.atender_pedido_saida(uuid, text, text) to authenticated;
