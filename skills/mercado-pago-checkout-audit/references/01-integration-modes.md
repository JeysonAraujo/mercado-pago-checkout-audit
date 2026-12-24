# Modalidades de Integração Web (`01-integration-modes.md`)

Entender a arquitetura correta evita reescrever a integração inteira durante a homologação.

---

## 1. Comparativo Rápido

| Modalidade | Onde o comprador paga | Escopo PCI | Controle de UI | API Principal | Quando Usar |
| :--- | :--- | :---: | :---: | :--- | :--- |
| **Checkout Pro** (`checkout_pro`) | Página hospedada pelo Mercado Pago (redirect ou modal/Wallet Brick) | Mínimo (SAQ A) | Baixo | `POST /checkout/preferences` | Lançamento rápido, menor risco de manutenção, suporte imediato a carteira MP, cartões salvos, Pix e Boleto. |
| **Checkout Bricks** (`checkout_bricks`) | Dentro do seu site (iframes modulares MP) | Mínimo (SAQ A) | Médio/Alto | `Payment Brick` / `Card Payment Brick` + `/v1/orders` (ou `/v1/payments`) | Checkout embutido moderno sem construir validação/UI de cartão do zero. |
| **Checkout API — Orders** (`checkout_api_orders`) | Dentro do seu site (Secure Fields / SDK JS) | Reduzido (SAQ A com tokenização) | Máximo | `POST /v1/orders` | **Padrão moderno recomendado** para novas integrações customizadas: múltiplas transações, 3DS 2.0 nativo, captura automática/manual. |
| **Checkout API — Payments** (`checkout_api_payments`) | Dentro do seu site (Secure Fields / SDK JS) | Reduzido (SAQ A com tokenização) | Máximo | `POST /v1/payments` | **Legado** — ainda mantido para estabilidade/segurança, mas sem novos recursos. Planejar migração/coexistência para `/v1/orders`. |

---

## 2. `/v1/orders` vs `/v1/payments`

- **`/v1/orders` (Orders API — Recomendada):**
  - Unifica a intenção comercial (`order_id`) com 1 ou mais transações.
  - Suporta modos `automatic` e `manual` (`POST /v1/orders/{id}/capture`).
  - Integração nativa com **3DS 2.0** e retorno consolidado de erros.
  - Notificação Webhook com tópico `order` e `data.id` **alfanumérico** (ex.: `ORD01JQ4S4KY8HWQ6NA5PXB65B3D3`) — **atenção ao `toLowerCase()` na validação `x-signature`!**
- **`/v1/payments` (Payments API — Legada):**
  - Recurso `payment_id` numérico.
  - Aceitável em sistemas legados já rodando, mas novas features devem priorizar `/v1/orders`.
  - Durante migração, seu webhook deve escutar **ambos** os tópicos (`order` e `payment`) em coexistência.

---

## 3. Fluxos Específicos: Pix e Boleto

### Pix (`pix`)
- Criação server-side com `payment_method_id: "pix"` (ou via Orders API / Bricks).
- Definir `date_of_expiration` em ISO 8601 com timezone (ex.: +30 min).
- Retorno obrigatório na UI:
  - `point_of_interaction.transaction_data.qr_code_base64` (imagem QR Code)
  - `point_of_interaction.transaction_data.qr_code` (botão **Copia e Cola**)
  - Contador/aviso de expiração e atualização de status (via webhook no backend + polling leve ou SSE/WebSocket no frontend).
- Em Sandbox, Pix pode ser testado usando a API/simulador ou ambiente de teste com `payer.email` diferente do vendedor.

### Boleto (`boleto`)
- Exige `payer` completo: `email`, `first_name`, `last_name`, `identification` (`CPF`/`CNPJ`) e `address` (`zip_code`, `street_name`, `street_number`, `neighborhood`, `city`, `federal_unit`).
- Definir vencimento (`date_of_expiration` / `expiration_date`, padrão 3 dias úteis).
- Retorno obrigatório na UI:
  - `transaction_details.external_resource_url` (PDF para download/impressão)
  - `barcode.content` / linha digitável com botão copiar
  - Data de vencimento e aviso de compensação bancária (1 a 3 dias úteis).

---

## 4. Checklist de Escolha Arquitetural
- Nunca misturar preço vindo do cliente em **nenhuma** modalidade (`ARCH-01`).
- Nunca trafegar número completo do cartão ou CVV pelo seu backend (`SEC-05`).
- Sempre enviar `external_reference` único (`QUAL-01`) e confirmar estado via Webhook (`WH-01`..`WH-03`).
