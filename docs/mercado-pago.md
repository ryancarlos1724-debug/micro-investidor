# Ligar o Mercado Pago (passo a passo)

Nunca mande o Access Token nem a assinatura secreta por mensagem. Eles só vão nos **Secrets** do Supabase.
Comece com as credenciais de **teste**. Enquanto isso, o Pix fica escondido no site (`PIX_ATIVO = false`) e a baixa é manual.

## 1. Banco de dados
No Supabase, em **SQL Editor**, rode `supabase/sql/016_mercado_pago.sql`. No fim devem aparecer 2 linhas.
Rode também `supabase/sql/017_sem_pagamento_duplicado.sql`, se ainda não rodou. O resultado deve começar com "OK".

## 2. Conta no Mercado Pago
1. Entre em https://www.mercadopago.com.br/developers e abra **Suas integrações**.
2. Crie uma aplicação de pagamento online com **Checkout Transparente** e **API de Orders**.
3. Em **Credenciais**, na parte de **teste**, copie o **Access Token**.
4. Na conta que vai receber, confira se existe uma chave Pix cadastrada.

## 3. Funções no Supabase
Em **Edge Functions**, crie duas funções com estes nomes exatos e cole o código de cada arquivo:

| Nome | Arquivo | Verificação de JWT |
|---|---|---|
| `mercadopago-criar-pix` | `supabase/functions/mercadopago-criar-pix/index.ts` | igual à `asaas-criar-pix` |
| `mercadopago-webhook` | `supabase/functions/mercadopago-webhook/index.ts` | **desligada** (igual à `asaas-webhook`) |

## 4. Aviso de pagamento (webhook)
Na aplicação do Mercado Pago, abra **Webhooks**, escolha o modo de **teste** e preencha:
- URL: `https://jbjklnjqxutvcnpbxsxl.supabase.co/functions/v1/mercadopago-webhook`
- Evento: **Order (Mercado Pago)**

Salve e copie a **assinatura secreta**.

## 5. Secrets no Supabase
Em **Edge Functions > Secrets**, crie:

| Nome | Valor |
|---|---|
| `MERCADOPAGO_ACCESS_TOKEN` | Access Token de teste |
| `MERCADOPAGO_WEBHOOK_SECRET` | assinatura secreta |
| `MERCADOPAGO_TESTE` | `sim` |
| `MERCADOPAGO_EMAIL_PADRAO` | opcional: e-mail da igreja, para membros sem e-mail |

## 6. Trocar o site para o Mercado Pago
Em `src/services/pix.js`, troque `'asaas'` por `'mercadopago'`, mude `PIX_ATIVO` para `true` e publique o site. Isso mostra de novo os botões de Pix.

**Atenção:** no modo de teste o Pix é aprovado sozinho, sem dinheiro de verdade. Gere Pix só para um membro de teste.

## 7. Passar para valer
1. Troque `MERCADOPAGO_ACCESS_TOKEN` pelo de **produção**.
2. Configure o webhook no modo de **produção** e atualize `MERCADOPAGO_WEBHOOK_SECRET` se a assinatura for outra.
3. Apague o secret `MERCADOPAGO_TESTE`.
4. Faça um Pix real de valor baixo e confira se muda para "Pago".
