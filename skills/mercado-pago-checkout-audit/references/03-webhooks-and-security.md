# Webhooks, Assinatura & Segurança (`03-webhooks-and-security.md`)

O Webhook é o coração da confiabilidade financeira da integração. Nunca libere produtos ou serviços baseando-se apenas no redirecionamento do browser (`back_urls`).

---

## 1. Webhooks (Atual) vs IPN (Legado)

- **Webhooks (Recomendado):** envia headers `x-signature` e `x-request-id`, payloads padronizados (`type`/`action`/`data.id`) e configuração granular por tópico no painel (`payment`, `order`, `merchant_order`, `chargebacks`, `subscription_*`).
- **IPN (Legado):** notificações antigas sem assinatura criptográfica `x-signature`. Se ainda usar IPN, migre para Webhooks e sempre reconsulte a API oficial.

---

## 2. Algoritmo Oficial de Validação `x-signature` (HMAC-SHA256)

Siga estes **5 passos exatos** para evitar falsos `401 Unauthorized`:

### Passo 1 — Extrair os valores da requisição
- Header `x-signature`: formato `ts=1742505638683,v1=ced36ab6d335...`
  - Faça parse por `,` e `=`, aplicando `.trim()`, para obter `ts` e `v1`.
- Header `x-request-id`: identificador único da requisição HTTP.
- Query parameter `data.id`: **lido da URL (`?data.id=...`), NÃO do body JSON!**

### Passo 2 — Normalizar `data.id` para minúsculas
> **Armadilha clássica:** se `data.id` for alfanumérico (muito comum na **Orders API**, ex.: `ORD01JQ4S4KY8HWQ6NA5PXB65B3D3`), o Mercado Pago assina em **minúsculas** (`ord01jq4s4ky8hwq6na5pxb65b3d3`). Sempre aplique `.toLowerCase()`.

### Passo 3 — Montar o Manifest (Template Oficial)
Template estrito separado por ponto e vírgula, terminando em `;`:

```text
id:[data.id];request-id:[x-request-id];ts:[ts];
```

**Regra de omissão:** se qualquer campo (`data.id`, `x-request-id` ou `ts`) estiver ausente na requisição, **omita completamente** o par `chave:valor;` do manifest.

### Passo 4 — Calcular HMAC-SHA256 em hexadecimal
- Algoritmo: `SHA-256` HMAC
- Chave: `MP_WEBHOOK_SECRET` (obtida em `Suas integrações → Webhooks → Chave secreta`; **diferente** entre Teste e Produção)
- Mensagem: string do `manifest` do Passo 3
- Saída: `hex` em minúsculas

### Passo 5 — Comparação em Tempo Constante (Timing-Safe)
- Nunca use `===` ou `==` para comparar hashes.
- Use:
  - **Node.js:** `crypto.timingSafeEqual(bufA, bufB)` (verificando `bufA.length === bufB.length` antes!)
  - **Python:** `hmac.compare_digest(computed, v1)`
  - **PHP:** `hash_equals($computed, $v1)`
- Se não bater (ou header ausente): responda **`401 Unauthorized`** imediatamente e **não** processe o evento.

> Opcionalmente valide uma janela de tolerância no timestamp `ts` para mitigar replay attacks antigos (verificando se `ts` veio em segundos ou milissegundos).

---

## 3. Fluxo Seguro de Processamento do Webhook

```text
POST /api/webhooks/mercadopago?data.id=...
  │
  ├─► 1. Validar x-signature (HMAC-SHA256 + timing-safe). Falhou? -> 401
  ├─► 2. Filtrar tópico/tipo (payment, order, merchant_order, chargebacks).
  │       Tópico fora do escopo? -> 200 OK (ignorar sem erro!)
  ├─► 3. Reconsultar API oficial (GET /v1/payments/{id} ou GET /v1/orders/{id}).
  │       Nunca confiar apenas no payload recebido!
  ├─► 4. Cross-check de valor e moeda (mpAmount vs dbOrder.total, mpCurrency vs dbOrder.currency).
  ├─► 5. Atualização idempotente no BD (transação / lock / evento UNIQUE).
  └─► 6. Responder 200 OK rapidamente (< 3s). E-mails/NF/envio vão para fila assíncrona.
```

---

## 4. Reconciliação de Resgate (Fallback)

Mesmo com webhooks bem configurados, deploys ou oscilações de rede acontecem. Implemente um job periódico (ex.: a cada 15–60 min) que:
1. Busca pedidos no banco com status `pending`/`in_process` criados há mais de X minutos.
2. Reconsulta via `GET /v1/orders/{id}` ou `GET /v1/payments/search?external_reference=...`.
3. Aplica **exatamente a mesma** função idempotente de transição de status do webhook.

---

## 5. Teste Automatizado Local

Use o script incluído nesta skill:
```bash
node scripts/test-webhook-signature.mjs --mode probe --url http://localhost:3000/api/webhooks/mercadopago --secret $MP_WEBHOOK_SECRET
```
Ele valida automaticamente: (1) assinatura numérica válida, (2) assinatura alfanumérica em MAIÚSCULAS (testando `toLowerCase()`), (3) assinatura adulterada rejeitada (`401`/`403`) e (4) replay duplicado + latência `< 3s`.
