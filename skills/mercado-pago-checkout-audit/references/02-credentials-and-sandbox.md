# Credenciais & Sandbox (`02-credentials-and-sandbox.md`)

Grande parte do retrabalho em integrações Mercado Pago vem de misturar credenciais ou usar contas erradas durante os testes.

---

## 1. Prefixos e Tipos de Chave

| Chave | Onde pode ficar | Prefixo Teste (Sandbox) | Prefixo Produção | Uso |
| :--- | :---: | :---: | :---: | :--- |
| **Public Key** | Frontend + Backend | `TEST-...` | `APP_USR-...` | Tokenizar cartões e inicializar Checkout Bricks / `sdk-js`. |
| **Access Token** | **EXCLUSIVO Backend** | `TEST-...` | `APP_USR-...` | Autenticar `Authorization: Bearer` nas APIs server-side. **Nunca** expor no browser. |
| **Webhook Secret** | **EXCLUSIVO Backend** | String própria de Teste | String própria de Produção | Validar assinatura HMAC-SHA256 (`x-signature`). |

> **Atenção:** credenciais de teste criadas a partir de uma **Conta de Teste** às vezes também começam com `APP_USR-` (quando o app pertence a uma Test User). Sempre verifique a origem da aplicação no painel (`Suas integrações → Sua aplicação → Credenciais de teste vs Produção`) e **nunca misture** `Public Key` de uma aplicação com `Access Token` de outra.

### Variáveis de Ambiente Recomendadas (`.env.example`)
```env
MP_ENV=sandbox
MP_PUBLIC_KEY=TEST-00000000-0000-0000-0000-000000000000
MP_ACCESS_TOKEN=TEST-0000000000000000-000000-00000000000000000000000000000000-000000000
MP_WEBHOOK_SECRET=replace-with-dashboard-webhook-secret
APP_BASE_URL=https://seu-dominio.com
MP_WEBHOOK_URL=https://seu-dominio.com/api/webhooks/mercadopago
```

> **Importante:** proteja `.env` e `.env.*` no `.gitignore` (com exceção `!.env.example`).

---

## 2. Como Montar o Ambiente Sandbox Corretamente

1. Acesse o **Painel Mercado Pago Developers** → `Suas integrações` → crie/selecione sua aplicação.
2. Em `Contas de teste`, crie **duas contas separadas**:
   - **Conta Teste Vendedor:** dona da aplicação/credenciais que recebe os pagamentos simulados.
   - **Conta Teste Comprador:** usada apenas para pagar durante os testes (em **janela anônima**).
3. **Regra de ouro:** **nunca** use sua conta pessoal/real para pagar em Sandbox e **nunca** pague usando a mesma conta que gerou o token (causa erro de auto-pagamento / loop de login).
4. **Checkout Pro:** em testes com credenciais de teste, prefira `sandbox_init_point` quando aplicável ao fluxo de sandbox configurado, e teste também com a Conta Teste Comprador em aba anônima.

---

## 3. Cartões de Teste e Códigos `status_detail`

Ao testar com cartões de teste oficiais do Mercado Pago (consulte sempre os números atualizados na documentação oficial do seu país/bandeira), o **nome do titular** define o resultado simulado:

| Nome do Titular | Status Esperado | `status_detail` | Objetivo do Teste |
| :--- | :--- | :--- | :--- |
| `APRO` | `approved` | `accredited` | Fluxo feliz: pagamento aprovado e pedido liberado via webhook. |
| `OTHE` | `rejected` | `cc_rejected_other_reason` | Erro genérico: validar mensagem amigável na UI. |
| `CONT` | `in_process` | `pending_contingency` | Pagamento pendente em análise: validar estado aguardando. |
| `CALL` | `rejected` | `cc_rejected_call_for_authorize` | Autorização necessária junto ao emissor. |
| `FUND` | `rejected` | `cc_rejected_insufficient_amount` | Saldo/limite insuficiente. |
| `SECU` | `rejected` | `cc_rejected_bad_filled_security_code` | Código de segurança (CVV) inválido. |
| `EXPI` | `rejected` | `cc_rejected_bad_filled_date` | Data de vencimento inválida. |
| `FORM` | `rejected` | `cc_rejected_bad_filled_other` | Erro de preenchimento no formulário. |

---

## 4. Checklist de Validação E2E (`UX-06`)

Para marcar `UX-06` como `pass`:
1. [ ] `check-sandbox-api.mjs --env-file .env --env sandbox` sem mismatch de chaves.
2. [ ] Teste `APRO` executado em aba anônima com Conta Teste Comprador → pedido aprovado **via webhook** (`HTTP 200`).
3. [ ] Teste de recusa (`FUND` ou `OTHE`) executado → UI exibe mensagem clara (não o código cru) e permite tentar novamente sem duplicar pedido.
4. [ ] Teste `test-webhook-signature.mjs --mode probe` aprovado (incluindo ID alfanumérico em maiúsculas e assinatura inválida rejeitada com `401`).
