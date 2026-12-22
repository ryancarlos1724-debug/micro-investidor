# Micro Investidor

Sistema web para igrejas administrarem as contribuições mensais dos membros: cadastro, cobrança, baixa de pagamentos e uma área própria para cada membro. Funciona no computador e pode ser instalado na tela inicial do celular.

## Funcionalidades

**Administração**
- Dashboard com membros ativos, previsto, recebido no mês e em atraso
- Cadastro de membros com CPF ou CNPJ, valor mensal, dia de vencimento e histórico de valores
- Geração mensal das contribuições, baixa manual, cancelamento e exportação para planilha do Excel, com uma aba de resumo
- Mensagens prontas de WhatsApp: antes, no dia e depois do vencimento
- Pedidos de saída com acompanhamento

**Área do membro**
- Login próprio, com troca da senha provisória no primeiro acesso
- Consulta das contribuições e dos próprios dados
- Pedido de saída

## Situação atual

| Recurso | Situação |
|---|---|
| Cadastro, contribuições, dashboard e área do membro | Em uso |
| WhatsApp pelo botão, com mensagem pronta | Em uso |
| Pix | Desligado na interface (`PIX_ATIVO` em `src/services/pix.js`) |
| Pix pelo Mercado Pago | Programado e testado com simulador; falta validar com a API real ([guia](docs/mercado-pago.md)) |
| WhatsApp automático (Meta) | Programado; depende da liberação dos modelos de mensagem |

## Tecnologias

- React 19, React Router 7 e Vite 8
- Supabase: PostgreSQL com Row Level Security, Auth, Edge Functions (Deno/TypeScript) e pg_cron
- Integrações: Asaas, Mercado Pago (API Orders) e WhatsApp Cloud API
- Publicação na Vercel

## Rodar no computador

Precisa do [Node.js](https://nodejs.org) 22.12 ou mais novo.

```bash
npm install
cp .env.example .env   # no PowerShell: Copy-Item .env.example .env
npm run dev
```

Preencha o `.env` com a URL e a chave pública (anon) do seu projeto Supabase. Nunca coloque aqui a chave `service_role`.

| Comando | O que faz |
|---|---|
| `npm run dev` | Abre o sistema em modo de desenvolvimento |
| `npm run build` | Gera a versão de produção em `dist` |
| `npm run lint` | Confere o código |

## Banco e servidor

- `supabase/sql`: scripts em ordem numérica, executados no SQL Editor. O `014` **apaga todos os dados**: não faz parte da instalação.
- `supabase/functions`: Edge Functions. As chaves de integração ficam só nos Secrets do Supabase.
- `supabase/sql/testes`: cria e remove 500 membros fictícios.

As tabelas iniciais (`administradores`, `membros`, `planos_contribuicao`, `contribuicoes`, `pagamentos`, `eventos_webhook` e `historico_administrativo`) foram criadas pelo painel do Supabase, e o script delas **ainda não está neste repositório**. Para instalar do zero, exporte antes o esquema do projeto original. No `011`, troque também o endereço do Supabase pelo do seu projeto.

## Estrutura

```
src/
  components/   partes reutilizadas das telas
  pages/        telas da administração
  pages/membro/ telas da área do membro
  services/     Supabase, autenticação, Pix e sessão
  utils/        formatação e validação
supabase/       scripts SQL e Edge Functions
docs/           guias de configuração
```
