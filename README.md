# PRONTO — MVP de microtarefas pagas por Pix

Projeto preparado para:
- Cloudflare Workers + Static Assets (site e backend no mesmo deploy)
- Cloudflare Workers AI
- Mercado Pago Pix
- Supabase para pedidos
- PWA instalável no celular

## 1. Criar o banco
Crie um projeto Supabase e execute `supabase.sql` no SQL Editor.

Pegue:
- Project URL
- Service Role Key

A Service Role Key é secreta. Nunca coloque no frontend.

## 2. Mercado Pago
Crie uma aplicação em Mercado Pago Developers e use o Access Token de PRODUÇÃO somente quando for publicar.

Sua conta precisa ter uma chave Pix cadastrada.

Configure o webhook para:
`https://SEU-WORKER.workers.dev/api/mercadopago/webhook`

Configure notificações de pagamento e a URL do webhook.

## 3. Cloudflare
No terminal, dentro da pasta:

```bash
npm install
npx wrangler login

npx wrangler secret put MP_ACCESS_TOKEN
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY

npm run deploy
```

O Worker AI já está configurado com binding `AI`.

## 4. Teste local
Crie `.dev.vars`:

```env
MP_ACCESS_TOKEN="SEU_TOKEN_DE_TESTE"
SUPABASE_URL="https://SEU-PROJETO.supabase.co"
SUPABASE_SERVICE_ROLE_KEY="SUA_SERVICE_ROLE"
```

Depois:

```bash
npm run dev
```

## 5. Importante antes de vender
Este pacote é um MVP técnico. Antes de produção:
1. valide a assinatura criptográfica do webhook do Mercado Pago;
2. teste Pix em ambiente de teste e depois com valor real pequeno;
3. teste a criação e confirmação do Pix na sua conta Mercado Pago;
4. inclua Termos, Privacidade, suporte e política de reembolso;
5. adicione autenticação se quiser histórico por usuário;
6. não habilite cobrança automática de Workers AI sem um teto de gasto definido.

## Como o dinheiro flui
1. Cliente escolhe ferramenta.
2. Frontend envia apenas `tool`, e-mail e conteúdo.
3. PREÇO é definido no Worker; o cliente não consegue trocar o valor.
4. Worker cria Pix no Mercado Pago.
5. Cliente paga.
6. Worker consulta a order e confirma pagamento.
7. Só então o Workers AI executa.
8. Resultado é salvo no Supabase e entregue ao cliente.

Isso evita executar IA antes de receber.
