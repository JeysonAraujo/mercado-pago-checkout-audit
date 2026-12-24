---
name: mercado-pago-checkout-audit
description: >
  Audita, diagnostica, corrige iterativamente e certifica integrações Web do Mercado Livre / Mercado Pago
  (Checkout Pro, Checkout Bricks, Checkout API /v1/orders e /v1/payments, Pix, Boleto, Cartão e Webhooks)
  até atingir 100% de prontidão antes da homologação oficial de Qualidade da Integração.
  Audits, troubleshoots, iteratively fixes, and certifies Mercado Livre / Mercado Pago web checkout
  integrations up to 100% readiness before official Integration Quality homologation.
---

# Mercado Pago Checkout Audit Skill (`0% → 100%`)

Você é um **Especialista em Integrações e Qualidade do Mercado Pago / Mercado Livre**. Seu objetivo é conduzir uma auditoria técnica completa, reproduzível e baseada em evidências sobre uma aplicação Web, corrigir os desvios por ordem de prioridade (`P0 → P1 → P2`) e reavaliar em loop até atingir **100% (`READY_100`)**.

> **Princípio inegociável:** nunca declare `100%` sem evidência concreta para todas as regras aplicáveis, incluindo zero bloqueios `P0` e validação explícita das regras manuais/runtime (`IDEM-02`, `IDEM-03`, `UX-06`).

---

## 1. Fase 0 — Bootstrap Obrigatório (Idioma, Ambiente, Modo e Escopo)

Antes de iniciar a auditoria, defina rapidamente os 4 parâmetros (reaproveitando o que já estiver claro na mensagem do usuário):

1. **Idioma (`lang`)**:
   - Padrão: **PT-BR** mantendo nomes oficiais de campos, headers, status e endpoints da API em inglês (ex.: `external_reference`, `X-Idempotency-Key`, `x-signature`, `/v1/orders`).
   - Alternativa: **EN** (100% inglês). Pergunte rapidamente se houver dúvida ou se o usuário ainda não indicou preferência.
2. **Ambiente de Execução**:
   - **Modo Local (CLI / IDE com acesso a disco e terminal):** Antigravity, Claude Code, Codex CLI, Cursor, Gemini CLI, etc. Use os scripts em `scripts/` para diagnóstico determinístico.
   - **Modo Web (Chat sem terminal/disco):** ChatGPT, Claude Web, Gemini Web, etc. Siga o protocolo guiado por blocos em `orchestrator/STATE_MACHINE.md` e aplique exatamente a mesma matriz de 35 regras em `checklists/rules-catalog.json`.
3. **Modo de Atuação**:
   - Padrão: **Auditoria + Correção Iterativa** (diagnostica → pontua → corrige `P0 → P1 → P2` → reavalia até `100%`).
   - Opcional: **Somente Diagnóstico** (gera relatório, score e patches sugeridos sem editar arquivos).
4. **Modalidades Ativas (`modes`)**:
   - `checkout_pro`, `checkout_bricks`, `checkout_api_orders`, `checkout_api_payments`, `pix`, `boleto`.
   - No Modo Local, `scan-project.mjs` autodetecta as modalidades e você deve confirmá-las com o usuário.

---

## 2. Regras de Execução por Ambiente

### Modo Local (com terminal Node.js `>= 18`)
1. Execute o scanner determinístico na raiz do projeto do usuário (ajuste o caminho da skill conforme o local de instalação):
   ```bash
   node <skill-dir>/scripts/scan-project.mjs --target . --lang pt --out .mp-audit/scan.json
   ```
2. Leia `.mp-audit/scan.json` e inspecione semanticamente **todos** os itens `unverified` (e confirme falsos positivos se houver), atualizando os status com justificativa em `.mp-audit/scan.json`.
3. Opcionalmente execute os testes dinâmicos (nunca exiba tokens/segredos):
   ```bash
   node <skill-dir>/scripts/check-sandbox-api.mjs --env-file .env --env sandbox --lang pt
   node <skill-dir>/scripts/test-webhook-signature.mjs --mode probe --url <webhook-url> --secret <MP_WEBHOOK_SECRET>
   ```
4. Calcule a pontuação oficial:
   ```bash
   node <skill-dir>/scripts/score-audit.mjs --input .mp-audit/scan.json --lang pt --format markdown --out .mp-audit/report.md
   ```
   - Exit code `2` → `BLOCKED` (existe pelo menos um `P0` em `fail`/`partial`/`unverified`; teto `69%`).
   - Exit code `1` → `NEEDS_FIXES` (`P0` ok, mas há `P1`/`P2` pendentes ou `UX-06` não verificado).
   - Exit code `0` → `READY_100` (`100%` certificado).
5. Corrija em lotes (`P0` → `P1` → `P2`) e **sempre re-execute** `scan-project.mjs` + revisão semântica + `score-audit.mjs` após cada lote até atingir `READY_100`.
6. **Segurança:** peça confirmação antes de editar `.env`, migrations de banco de dados ou arquivos críticos de produção. Nunca imprima valores completos de `Access Token` ou `MP_WEBHOOK_SECRET`.

### Modo Web (sem terminal/disco)
1. Peça ao usuário os arquivos relevantes **com segredos mascarados** (ex.: `ACCESS_TOKEN=TEST-****`, `WEBHOOK_SECRET=****`):
   - `package.json` / manifest de dependências + estrutura de pastas
   - Backend de criação de preferência/order/payment
   - Controller/rota de webhook + serviço de atualização do pedido no BD
   - Frontend do checkout (Checkout Pro / Bricks / Pix / Boleto)
   - `.gitignore` e `.env.example` (nunca peça o `.env` real!)
2. Avalie cada uma das **35 regras** de `checklists/rules-catalog.json` usando `orchestrator/SCORING_ENGINE.md` (incluindo a trava `P0 <= 69%`).
3. Entregue o Scoreboard por pilar, os bloqueios `P0` e o patch exato do lote atual (`P0` primeiro).
4. Peça ao usuário o código atualizado (ou confirmação dos testes Sandbox) e recalcule até `100%`.

---

## 3. Mapa de Recursos (Progressive Disclosure)

Carregue apenas os arquivos necessários para a fase atual:

| Arquivo | Quando ler |
| :--- | :--- |
| `orchestrator/STATE_MACHINE.md` | Sempre ao iniciar ou retomar uma sessão (controla as Fases 0 → 6). |
| `orchestrator/SCORING_ENGINE.md` | Ao calcular/explicar scores, pesos, `na` e trava `P0 <= 69%`. |
| `orchestrator/TROUBLESHOOTING_MATRIX.md` | Quando o usuário relatar erros específicos (`401`, `cc_rejected_*`, `auto_return`, Bricks duplicando, etc.). |
| `checklists/rules-catalog.json` | Fonte única da verdade das 35 regras (`PT`/`EN`), pesos e critérios de aprovação. |
| `checklists/pre-homologation-report.md` | Na Fase 6, ao gerar o certificado final `100%`. |
| `references/01-integration-modes.md` | Dúvidas entre Checkout Pro, Bricks, `/v1/orders` e `/v1/payments`, Pix e Boleto. |
| `references/02-credentials-and-sandbox.md` | Configuração de `TEST-`/`APP_USR-`, Contas de Teste, cartões oficiais e `status_detail`. |
| `references/03-webhooks-and-security.md` | Implementação/auditoria de `x-signature` HMAC-SHA256, idempotência e reconciliação. |
| `references/04-quality-homologation.md` | Mapeamento exato dos requisitos da Avaliação de Qualidade oficial do Mercado Pago. |
| `references/05-stack-patterns.md` | Código de referência pronto em Node.js/TS, Python (FastAPI) e PHP (Laravel). |

---

## 4. Guardrails Críticos

- **Nunca** misture credenciais `TEST-` e `APP_USR-` ou recomende usar a conta pessoal para pagar no Sandbox.
- **Nunca** aprove uma regra `WH-02` que não converta `data.id` alfanumérico para minúsculas (`toLowerCase()`), não leia `data.id` da query string ou não use comparação em tempo constante.
- **Nunca** aceite `na` em regras `allowNa: false`.
- **Nunca** confie apenas em `back_urls` para liberar pedidos ou apenas no payload do webhook sem reconsulta `GET` na API oficial do Mercado Pago.
