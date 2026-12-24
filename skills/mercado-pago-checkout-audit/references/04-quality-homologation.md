# Avaliação Oficial de Qualidade da Integração (`04-quality-homologation.md`)

O Mercado Pago mede a qualidade da integração automaticamente (todo mês, entre os dias 1 e 7) e também permite avaliação manual informando um `payment_id` / `order_id` de produção no **Painel Mercado Pago Developers → Sua aplicação → Qualidade da Integração**.

---

## 1. Os 5 Pilares Oficiais vs Regras desta Skill

| Pilar Oficial Mercado Pago | O que o Mercado Pago avalia | Regras Correspondentes na Skill |
| :--- | :--- | :--- |
| **1. Experiência do Comprador** | Descrição na fatura, clareza de itens, redirecionamento (`back_urls`), tratamento amigável de erros, fluxo Pix/Boleto completo e sem duplo clique. | `QUAL-02`, `QUAL-03`, `UX-01`..`UX-05` |
| **2. Aprovação de Pagamentos** | Densidade de dados enviados ao motor antifraude: `category_id`, `payer` completo, `additional_info` (`items`, `payer`, `shipments`) e **Device ID (`X-meli-session-id` / `security.js`)**. | `QUAL-03`, `QUAL-04`, `QUAL-05`, `QUAL-06`, `QUAL-07` |
| **3. Conciliação Financeira** | Vínculo `external_reference` entre pedido interno e transação MP, persistência de IDs oficiais, cross-check de valor e webhook confiável. | `QUAL-01`, `IDEM-02`, `IDEM-05`, `WH-01`, `WH-03` |
| **4. Escalabilidade & Erros** | `X-Idempotency-Key` em criações/reembolsos, SDK oficial atualizado, Orders API (`/v1/orders`), timeout HTTP, resposta rápida `200 OK` e idempotência no BD. | `ARCH-02`, `ARCH-03`, `ARCH-04`, `IDEM-01`, `IDEM-03`, `IDEM-04`, `WH-04`, `WH-05`, `WH-06` |
| **5. Segurança** | Segregação `TEST-`/`APP_USR-`, zero `Access Token` no frontend, HTTPS obrigatório, PCI-DSS SAQ A, logs sem vazamento e validação criptográfica `x-signature`. | `SEC-01`..`SEC-06`, `ARCH-01`, `WH-02` |

---

## 2. Campos Críticos Que Mais Sobem (ou Derrubam) a Nota

1. **`X-Idempotency-Key` (Header):** obrigatório em criações e reembolsos nas APIs REST (`POST /v1/orders`, `POST /v1/payments`, refunds).
2. **`X-meli-session-id` (Header) + `security.js` / `@mercadopago/sdk-js`:** essencial para aprovação de cartões em Checkout Bricks/API.
3. **`external_reference`:** chave de conciliação entre seu BD e o Mercado Pago.
4. **`items[].category_id`:** categorização correta melhora fortemente o modelo de risco (evite deixar vazio).
5. **`statement_descriptor`:** até 13 caracteres claros (evita chargebacks por não reconhecimento na fatura).
6. **`payer` completo:** `email`, `first_name`, `last_name`, `identification` (CPF/CNPJ), `phone` e `address`.
7. **`additional_info`:** `items`, `payer` e `shipments.receiver_address` (para produtos físicos).
8. **`notification_url` / Webhook HTTPS com `x-signature`:** garante atualização real mesmo se o comprador fechar a aba.

---

## 3. Como Submeter na Homologação Oficial (Pós-100%)

1. Garanta que esta skill atingiu **`READY_100` (`100%`)** em Sandbox.
2. Suba para produção com:
   - `APP_USR-` (Public Key e Access Token **de produção**, via secrets do host)
   - `MP_WEBHOOK_SECRET` **de produção** (separado do secret de teste)
   - URLs públicas `https://` (`APP_BASE_URL` e `MP_WEBHOOK_URL`)
3. Faça **1 transação real controlada** de baixo valor (não com a própria conta vendedora).
4. Confirme que:
   - O webhook chegou com `x-signature` válido e retornou `200 OK`
   - O pedido mudou de status após reconsulta na API e cross-check de valor
   - `external_reference`, `statement_descriptor`, `category_id` e `payer` constam no payload da transação
5. No **Painel Developers → Qualidade da Integração**, informe o `payment_id` / `order_id` gerado e clique em avaliar (ou aguarde a medição automática entre os dias 1 e 7).
