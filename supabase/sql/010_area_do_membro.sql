-- =====================================================================
-- 010 - Área do membro (app do membro)
--   * Liga o membro a um login (e-mail e senha) criado pelo administrador
--   * O membro vê SÓ os próprios dados, contribuições e pedido de saída
--   * Tudo o que o membro faz fica registrado para os administradores
--   O membro nunca lê as tabelas direto: só pelas funções abaixo, que
--   sempre filtram pelo login de quem está pedindo.
-- Rodar uma vez no Supabase: SQL Editor -> New query -> colar -> Run
-- =====================================================================

-- 1) Login do membro
alter table public.membros
  add column if not exists user_id uuid references auth.users(id) on delete set null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'membros_user_id_unico') then
    alter table public.membros add constraint membros_user_id_unico unique (user_id);
  end if;
end $$;


-- 2) Registro de tudo o que acontece na área do membro (o ADM vê no painel)
create table if not exists public.atividades_membro (
  id uuid primary key default gen_random_uuid(),
  membro_id uuid not null references public.membros(id) on delete cascade,
  origem text not null check (origem in ('membro', 'administrador')),
  acao text not null,
  detalhes jsonb not null default '{}'::jsonb,
  feito_por uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists atividades_membro_data_idx
  on public.atividades_membro (created_at desc);

alter table public.atividades_membro enable row level security;

drop policy if exists "admins leem atividades dos membros" on public.atividades_membro;
create policy "admins leem atividades dos membros"
  on public.atividades_membro
  for select
  to authenticated
  using (public.eh_admin());
-- (gravação só pelas funções abaixo e pelo servidor)


-- 3) Qual membro é o usuário logado (null se não for membro)
create or replace function public.meu_membro_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from membros where user_id = auth.uid();
$$;
revoke execute on function public.meu_membro_id() from public, anon;
grant execute on function public.meu_membro_id() to authenticated;


-- 4) Tudo o que a área do membro mostra, numa chamada só
create or replace function public.minha_area()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_membro membros%rowtype;
  v_resultado jsonb;
begin
  select * into v_membro from membros where user_id = auth.uid();
  if not found then
    return null;
  end if;

  select jsonb_build_object(
    'membro', jsonb_build_object(
      'nome', v_membro.nome,
      'email', v_membro.email,
      'telefone', v_membro.telefone,
      'cpf_final', right(coalesce(v_membro.cpf, ''), 2),
      'data_inicio', v_membro.data_inicio,
      'status', v_membro.status
    ),
    'plano', (
      select jsonb_build_object('valor', p.valor, 'dia_vencimento', p.dia_vencimento)
      from planos_contribuicao p
      where p.membro_id = v_membro.id and p.vigencia_fim is null
      order by p.vigencia_inicio desc
      limit 1
    ),
    'contribuicoes', coalesce((
      select jsonb_agg(x order by x.competencia desc)
      from (
        select c.id, c.competencia, c.valor, c.vencimento, c.status,
               (select max(pg.pago_em) from pagamentos pg
                 where pg.contribuicao_id = c.id and pg.status = 'pago') as pago_em,
               (select pg.provedor from pagamentos pg
                 where pg.contribuicao_id = c.id and pg.status = 'pago'
                 order by pg.pago_em desc nulls last limit 1) as forma
        from contribuicoes c
        where c.membro_id = v_membro.id and c.status <> 'cancelado'
        order by c.competencia desc
        limit 24
      ) x
    ), '[]'::jsonb),
    'pedido_saida', (
      select jsonb_build_object('status', s.status, 'motivo', s.motivo, 'created_at', s.created_at)
      from solicitacoes_saida s
      where s.membro_id = v_membro.id
      order by s.created_at desc
      limit 1
    )
  ) into v_resultado;

  return v_resultado;
end;
$$;
revoke execute on function public.minha_area() from public, anon;
grant execute on function public.minha_area() to authenticated;


-- 5) O membro registra uma ação (ex.: "entrou no app")
create or replace function public.membro_registrar_acao(p_acao text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_membro_id uuid := meu_membro_id();
begin
  if v_membro_id is null then
    raise exception 'Este login não é de um membro.';
  end if;
  if p_acao not in ('entrou', 'trocou_senha') then
    raise exception 'Ação inválida.';
  end if;
  insert into atividades_membro (membro_id, origem, acao, feito_por)
  values (v_membro_id, 'membro', p_acao, auth.uid());
end;
$$;
revoke execute on function public.membro_registrar_acao(text) from public, anon;
grant execute on function public.membro_registrar_acao(text) to authenticated;


-- 6) O membro pede para deixar de ser Investidor (aparece em "Pedidos de saída")
create or replace function public.membro_solicitar_saida(p_motivo text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_membro_id uuid;
  v_pedido_id uuid;
begin
  select id into v_membro_id from membros where user_id = auth.uid() and status = 'ativo';
  if v_membro_id is null then
    raise exception 'Seu cadastro não está ativo. Fale com a administração.';
  end if;
  if char_length(trim(coalesce(p_motivo, ''))) < 3 then
    raise exception 'Escreva o motivo, por favor.';
  end if;
  if char_length(p_motivo) > 1000 then
    raise exception 'O motivo deve ter no máximo 1000 caracteres.';
  end if;
  if exists (
    select 1 from solicitacoes_saida
    where membro_id = v_membro_id and status in ('pendente', 'contatado')
  ) then
    raise exception 'Já recebemos seu pedido. Em breve um administrador entrará em contato.';
  end if;

  insert into solicitacoes_saida (membro_id, motivo, origem)
  values (v_membro_id, trim(p_motivo), 'membro')
  returning id into v_pedido_id;

  insert into atividades_membro (membro_id, origem, acao, detalhes, feito_por)
  values (v_membro_id, 'membro', 'pediu_saida',
          jsonb_build_object('pedido_id', v_pedido_id), auth.uid());
end;
$$;
revoke execute on function public.membro_solicitar_saida(text) from public, anon;
grant execute on function public.membro_solicitar_saida(text) to authenticated;


-- 7) Painel do ADM: últimas atividades dos membros
create or replace function public.atividades_recentes(p_limite int default 15)
returns table (
  id uuid, membro_id uuid, membro_nome text, origem text,
  acao text, detalhes jsonb, created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select a.id, a.membro_id, m.nome, a.origem, a.acao, a.detalhes, a.created_at
  from atividades_membro a
  join membros m on m.id = a.membro_id
  where eh_admin()
  order by a.created_at desc
  limit least(greatest(coalesce(p_limite, 15), 1), 100);
$$;
revoke execute on function public.atividades_recentes(int) from public, anon;
grant execute on function public.atividades_recentes(int) to authenticated;


-- 8) Pix confirmado pelo Asaas também aparece nas atividades do membro
create or replace function public.registrar_atividade_pix_pago()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.provedor = 'asaas' and new.status = 'pago' and old.status is distinct from 'pago' then
    insert into atividades_membro (membro_id, origem, acao, detalhes)
    select c.membro_id, 'membro', 'pix_pago',
           jsonb_build_object('contribuicao_id', c.id, 'competencia', c.competencia, 'valor', new.valor)
    from contribuicoes c
    where c.id = new.contribuicao_id;
  end if;
  return new;
end;
$$;

drop trigger if exists pagamentos_atividade_pix on public.pagamentos;
create trigger pagamentos_atividade_pix
  after update of status on public.pagamentos
  for each row execute function public.registrar_atividade_pix_pago();


-- 9) CONFERÊNCIA DE SEGURANÇA (só leitura)
--    Mostra as regras de acesso das tabelas. Agora que membros também
--    fazem login, NENHUMA tabela pode liberar leitura para qualquer
--    usuário logado. Copie o resultado e mande para o Claude conferir.
select tablename as tabela, policyname as regra, cmd as operacao,
       roles as para_quem, qual as condicao_leitura, with_check as condicao_gravacao
from pg_policies
where schemaname = 'public'
order by tablename, policyname;
