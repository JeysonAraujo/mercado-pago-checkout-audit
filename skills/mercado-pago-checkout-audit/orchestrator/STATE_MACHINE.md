# Máquina de Estados do Orquestrador (`STATE_MACHINE.md`)

A auditoria opera como uma **máquina de estados finitos em 6 fases**, com loop de correção controlado até `effectiveScore === 100` e `verdict === "READY_100"`.

```text
[Fase 0: Bootstrap]
        │
        ▼
[Fase 1: Descoberta]
        │
        ▼
[Fase 2: Auditoria Híbrida (Estática + Semântica + Dinâmica)]
        │
        ▼
[Fase 3: Pontuação & Diagnóstico]
        │
        ├── effectiveScore === 100 & zero P0 blockers ──► [Fase 6: Certificado & Go-Live]
        │
        └── score < 100 (ou modo Somente Diagnóstico -> encerra na Fase 3 com plano)
                │
                ▼
[Fase 4: Correção Priorizada (P0 -> P1 -> P2)]
                │
                ▼
[Fase 5: Reavaliação] ───► retorna para [Fase 2/3] até atingir 100%
```

---

## Fase 0 — Bootstrap

**Objetivo:** alinhar parâmetros mínimos em uma única mensagem curta.

- **Idioma (`lang`)**: `pt` (padrão: PT-BR com nomes oficiais da API em inglês) ou `en` (inglês).
- **Ambiente**: detectar automaticamente se há acesso ao disco/terminal (`Local`) ou não (`Web`).
- **Modo**:
  - `fix-loop` (padrão): Auditoria + Correção Iterativa até `100%`.
  - `audit-only`: Somente Diagnóstico (não modifica arquivos).
- **Modalidades**: se já informado pelo usuário, registrar; senão detectar na Fase 1 e confirmar.

---

## Fase 1 — Descoberta

**Objetivo:** mapear toda a superfície da integração antes de pontuar.

### Modo Local
- Executar `scan-project.mjs --target <dir> --lang <pt|en> --out .mp-audit/scan.json`.
- Conferir no resumo detectado:
  - Linguagem/framework (Node/Next.js/Express, Python/FastAPI/Django, PHP/Laravel, Java, Go).
  - SDK do Mercado Pago e versão instalada.
  - Modalidades detectadas (`checkout_pro`, `checkout_bricks`, `checkout_api_orders`, `checkout_api_payments`, `pix`, `boleto`).
  - Arquivos de entrada principais (criação de pagamento/preferência/ordem, webhook, frontend checkout, `.env.example`, `.gitignore`).

### Modo Web
Solicitar em **um único bloco** (com segredos mascarados):
1. Stack e modalidades usadas.
2. Arquivo de dependências (`package.json`, `requirements.txt`, `composer.json`).
3. Backend que cria preferência/order/payment.
4. Endpoint de webhook + camada de atualização no banco de dados.
5. Componente/página frontend do checkout.
6. `.gitignore` e `.env.example`.

---

## Fase 2 — Auditoria Híbrida

Combinar **3 camadas de verificação**:

1. **Estática (determinística):** saída do `scan-project.mjs` (ou inspeção linha a linha no Modo Web).
2. **Semântica (obrigatória para `unverified`):**
   - Revisar especialmente `IDEM-02` (cross-check de valor/moeda), `IDEM-03` (idempotência no BD), `IDEM-04` (todos os status), `ARCH-01` (preço server-side) e `WH-03` (reconsulta autoritativa na API MP).
   - Se a evidência confirmar 100%, mudar status para `pass` com `evidence` (`file`, `line`, `note`).
   - Se faltar ou estiver incompleto, mudar para `fail` ou `partial` com causa raiz clara.
   - Se ainda não for possível confirmar sem resposta do usuário, manter `unverified` (regras `P0` em `unverified` continuam bloqueando o score em `<= 69%`).
3. **Dinâmica (opcional no Modo Local / evidência no Modo Web):**
   - `check-sandbox-api.mjs --env-file .env --env sandbox` (e `--live` se autorizado pelo usuário).
   - `test-webhook-signature.mjs --mode probe --url <url> --secret <secret>`.
   - `UX-06`: só marcar como `pass` quando o usuário confirmar ou apresentar evidência de teste E2E em Sandbox (Compra `APRO` + recusa `FUND`/`OTHE` com Conta Teste Comprador em aba anônima + webhook autenticado HTTP `200`).

---

## Fase 3 — Pontuação & Diagnóstico

Executar `score-audit.mjs` (ou aplicar exatamente `SCORING_ENGINE.md` no Modo Web).

Apresentar ao usuário:
1. **Veredito:** `BLOCKED` (score travado em `<= 69%`), `NEEDS_FIXES` (`70–99%` ou `P1`/`P2` pendentes) ou `READY_100` (`100%`).
2. **Scoreboard por Pilar** (tabela compacta).
3. **Gates `P0` Bloqueantes** (se houver), ordenados por impacto.
4. **Fila de Correção Priorizada**: `Lote 1 (P0)` → `Lote 2 (P1)` → `Lote 3 (P2)`, indicando `arquivo:linha`, regra e sintoma associado em `TROUBLESHOOTING_MATRIX.md`.

Se o modo for `audit-only`, encerrar aqui entregando o relatório e os patches recomendados.

---

## Fase 4 — Ciclo de Correção Priorizada

Executar em lotes pequenos e rastreáveis:

- **Lote 1 — Todos os `P0`:** nunca misture refatorações `P2` enquanto houver `P0` pendente. Resolver todos os `P0` destrava o teto de `69%`.
- **Lote 2 — Todos os `P1`:** qualidade antifraude (`category_id`, `statement_descriptor`, `payer`, `X-meli-session-id`, `additional_info`), SDK atualizado, timeouts, cleanup de Bricks, Pix/Boleto completos e teste E2E (`UX-06`).
- **Lote 3 — Todos os `P2`:** isolamento em serviço dedicado, `binary_mode`/`date_of_expiration`, persistência de IDs para conciliação, polling fallback para pendentes.

**Política de segurança ao editar:**
- Pedir confirmação antes de alterar `.env`, rotacionar chaves, criar migrations de banco ou mexer em lógica financeira crítica.
- Preservar arquitetura, estilo e convenções do repositório do usuário.
- Usar os padrões oficiais de `references/05-stack-patterns.md` como base.

---

## Fase 5 — Reavaliação em Loop

Após aplicar cada lote de correções:
1. Re-executar `scan-project.mjs --out .mp-audit/scan.json` (Modo Local) ou reavaliar os arquivos atualizados (Modo Web).
2. Reaplicar as revisões semânticas já comprovadas (nunca herdar cegamente um `pass` em arquivo alterado!).
3. Rodar `score-audit.mjs` e mostrar a evolução: `Score anterior → Score atual (Δ +X%)`.
4. Se algum `P0` reaparecer ou um teste de webhook falhar, retornar à Fase 4.
5. Critério de saída para a Fase 6:
   - `p0Blockers.length === 0`
   - `effectiveScore === 100`
   - `verdict === "READY_100"`
   - `UX-06` validado com evidência.

---

## Fase 6 — Certificado de Prontidão & Go-Live

1. Preencher `checklists/pre-homologation-report.md` (ex.: `.mp-audit/CERTIFICADO-100.md`).
2. Entregar o checklist final de **Go-Live**:
   - Trocar credenciais de `TEST-` para `APP_USR-` somente no ambiente de produção (Cofre/Secrets Manager).
   - Confirmar URLs públicas `https://` (`notification_url` e `back_urls`).
   - Configurar o `MP_WEBHOOK_SECRET` **de produção** (ele é diferente do ambiente de teste!).
   - Executar 1 compra real controlada de valor baixo e submeter o `payment_id` / `order_id` na aba **Qualidade da Integração** do Painel Mercado Pago Developers.
   - Monitorar taxa de aprovação, latência de webhooks e rejeições (`status_detail`) nas primeiras 48h.
