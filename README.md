# Mercado Pago / Mercado Livre Checkout Audit Skill (`0% → 100%`)

Skill portável (padrão aberto [`agentskills.io`](https://agentskills.io)) + suíte determinística em **Node.js zero-dependências** para auditar, diagnosticar, corrigir iterativamente e certificar integrações Web do **Mercado Pago / Mercado Livre** até atingir **100% de prontidão (`READY_100`)** antes da homologação oficial de **Qualidade da Integração**.

Funciona em **qualquer IA**:
- **Agentes locais / IDEs (CLI + scripts):** Google Antigravity, Claude Code, Cursor, OpenAI Codex CLI, Gemini CLI.
- **IAs Web (sem terminal):** ChatGPT, Claude Web, Gemini Web (via prompt autossuficiente gerado em `dist/`).

---

## Cobertura

- **Modalidades:** Checkout Pro, Checkout Bricks, Checkout API (`/v1/orders` moderno e `/v1/payments` legado), Pix, Boleto, Cartão e Webhooks.
- **Idiomas:** Português (`PT-BR` com campos, headers e endpoints oficiais da API em inglês — padrão) e Inglês (`EN`).
- **Modo padrão:** Auditoria + Correção Iterativa (`P0 → P1 → P2`) em loop até `100%` (também suporta somente diagnóstico).
- **Motor de Pontuação Rigoroso:** 6 pilares (soma = `100`), **35 regras** e trava **Zero-Tolerance P0** (qualquer `P0` em `fail`, `partial` ou `unverified` limita o score a **`<= 69%`** com veredito `BLOCKED`).

---

## Estrutura do Projeto

```text
skills/mercado-pago-checkout-audit/
├── SKILL.md                          # Definição portável agentskills.io + Fase 0
├── orchestrator/
│   ├── STATE_MACHINE.md              # Orquestrador em 6 fases (0% → 100%)
│   ├── SCORING_ENGINE.md             # Fórmula matemática e trava P0 (<= 69%)
│   └── TROUBLESHOOTING_MATRIX.md     # Sintoma → Causa Raiz → Regra → Correção
├── references/
│   ├── 01-integration-modes.md       # Checkout Pro, Bricks, /v1/orders vs /v1/payments, Pix, Boleto
│   ├── 02-credentials-and-sandbox.md # TEST-/APP_USR-, Test Seller/Buyer, cartões oficiais
│   ├── 03-webhooks-and-security.md   # HMAC-SHA256 x-signature (lowercase!), reconsulta, fallback
│   ├── 04-quality-homologation.md    # Mapeamento dos 5 pilares oficiais do Mercado Pago
│   └── 05-stack-patterns.md          # Snippets de referência (Node/TS, Python FastAPI, PHP Laravel)
├── checklists/
│   ├── rules-catalog.json            # Fonte única da verdade (35 regras PT/EN)
│   └── pre-homologation-report.md    # Template do Certificado 100%
└── scripts/
    ├── scan-project.mjs              # Scanner estático zero-dependências
    ├── score-audit.mjs               # Motor de pontuação e fila P0→P1→P2
    ├── test-webhook-signature.mjs    # Gerador, verificador e probe HTTP de x-signature
    └── check-sandbox-api.mjs         # Validador offline/live de chaves (sem vazar segredos)
scripts/
├── install-skill.mjs                 # Instalador cross-AI (project/global)
└── export-web-prompt.mjs             # Gerador dos bundles Web PT-BR e EN
```

---

## Como Instalar em Qualquer IA

### 1. Antigravity, Claude Code, Cursor, Codex ou Gemini CLI
```bash
# Instalar no projeto atual (ex: Antigravity / .agents/skills)
node scripts/install-skill.mjs --target antigravity --scope project --cwd /caminho/do/seu-projeto

# Instalar em TODAS as IAs suportadas no escopo global
node scripts/install-skill.mjs --target all --scope global

# Instalar em um diretório customizado
node scripts/install-skill.mjs --dest /caminho/custom/mercado-pago-checkout-audit
```

### 2. IAs Web (ChatGPT, Claude Web, Gemini Web)
```bash
npm run export:web
```
Serão gerados dois arquivos autossuficientes prontos para colar/anexar:
- `dist/mercado-pago-checkout-audit-web-pt.md`
- `dist/mercado-pago-checkout-audit-web-en.md`

---

## Uso Direto dos Scripts (CLI)

Requer apenas **Node.js >= 18** (zero pacotes externos).

```bash
# 1. Escanear o projeto (gera JSON com evidências arquivo:linha)
node skills/mercado-pago-checkout-audit/scripts/scan-project.mjs --target ./meu-app --lang pt --out .mp-audit/scan.json

# 2. Calcular score e fila priorizada (exit 0 = READY_100, 1 = NEEDS_FIXES, 2 = BLOCKED)
node skills/mercado-pago-checkout-audit/scripts/score-audit.mjs --input .mp-audit/scan.json --lang pt --format markdown --out .mp-audit/report.md

# 3. Validar chaves do .env (opcional: --live consulta /users/me sem imprimir o token)
node skills/mercado-pago-checkout-audit/scripts/check-sandbox-api.mjs --env-file .env --env sandbox --lang pt

# 4. Testar webhook (valida ID numérico, alfanumérico MAIÚSCULO -> lowercase, adulterado 401/403 e latência)
node skills/mercado-pago-checkout-audit/scripts/test-webhook-signature.mjs --mode probe --url https://seu-tunel/api/webhooks/mercadopago --secret SEU_SECRET
```

---

## Pilares e Regra de Pontuação

| Pilar | Peso |
| :--- | :---: |
| Segurança & Credenciais (`security_credentials`) | 25 |
| Arquitetura & SDK (`architecture_sdk`) | 15 |
| Qualidade do Payload & Antifraude (`payload_antifraud`) | 20 |
| Idempotência & Consistência Transacional (`idempotency_consistency`) | 15 |
| Webhooks & Reconciliação (`webhooks_reconciliation`) | 15 |
| UX & Homologação Sandbox (`ux_sandbox_homologation`) | 10 |

- **`BLOCKED` (`<= 69%`)**: existe ao menos 1 regra `P0` em `fail`, `partial` ou `unverified`.
- **`NEEDS_FIXES` (`70–99%`)**: todos os `P0` passaram, mas há regras `P1`/`P2` ou `UX-06` pendentes.
- **`READY_100` (`100%`)**: 100% das regras aplicáveis em `pass`, pronto para homologação oficial.

---

## Rodar Testes da Própria Skill

```bash
npm test
```
