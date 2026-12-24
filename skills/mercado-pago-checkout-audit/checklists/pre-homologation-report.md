# Certificado de Prontidão — Mercado Pago Checkout Audit (`100%`)

> Template preenchido na **Fase 6** somente quando `verdict === "READY_100"`, `p0Blockers.length === 0` e `effectiveScore === 100`.

## 1. Resumo Executivo / Executive Summary
- **Projeto / Project:** `<nome-do-projeto>`
- **Data / Date:** `<YYYY-MM-DD>`
- **Modalidades Auditadas / Audited Modes:** `<checkout_pro | checkout_bricks | checkout_api_orders | checkout_api_payments | pix | boleto>`
- **Stack / SDK:** `<ex: Node.js + Next.js + mercadopago v2.x>`
- **Score Final / Final Score:** `100 / 100` (`READY_100`)
- **Bloqueios P0 / P0 Blockers:** `0`

## 2. Pontuação por Pilar / Score by Pillar

| Pilar / Pillar | Peso | Score | Status |
| :--- | :---: | :---: | :---: |
| Segurança & Credenciais (`security_credentials`) | 25 | 100% | `PASS` |
| Arquitetura & SDK (`architecture_sdk`) | 15 | 100% | `PASS` |
| Qualidade do Payload & Antifraude (`payload_antifraud`) | 20 | 100% | `PASS` |
| Idempotência & Consistência (`idempotency_consistency`) | 15 | 100% | `PASS` |
| Webhooks & Reconciliação (`webhooks_reconciliation`) | 15 | 100% | `PASS` |
| UX & Homologação Sandbox (`ux_sandbox_homologation`) | 10 | 100% | `PASS` |

## 3. Evidências de Validação / Verification Evidence
- **Scanner Estático (`scan-project.mjs`):** `<data/comando/resumo>`
- **Revisão Semântica (`IDEM-02`, `IDEM-03`, `ARCH-01`, `WH-03`):** `<arquivo:linha>`
- **Credenciais Sandbox (`check-sandbox-api.mjs`):** `<prefixos mascarados, sem mismatch>`
- **Teste de Webhook (`test-webhook-signature.mjs --mode probe`):** `<4/4 passed, latência ms>`
- **Homologação E2E Sandbox (`UX-06`):**
  - Pagamento aprovado (`APRO`): `<order_id / payment_id de teste>`
  - Pagamento recusado (`FUND` / `OTHE`): `<order_id / payment_id de teste>`

## 4. Checklist Final de Go-Live (Produção)
- [ ] Configurar `MP_PUBLIC_KEY` e `MP_ACCESS_TOKEN` de **Produção** (`APP_USR-...`) no gerenciador de segredos do host.
- [ ] Configurar `MP_WEBHOOK_SECRET` de **Produção** (diferente do ambiente de teste).
- [ ] Confirmar `APP_BASE_URL` e `MP_WEBHOOK_URL` apontando para domínios públicos `https://`.
- [ ] Realizar 1 compra real controlada de valor baixo e confirmar aprovação via webhook (`200 OK`).
- [ ] Submeter o `payment_id`/`order_id` na aba **Qualidade da Integração** do Painel Mercado Pago Developers.
- [ ] Monitorar logs de webhooks, taxa de aprovação e `status_detail` nas primeiras 48h.
