# Motor de Pontuação (`SCORING_ENGINE.md`)

O motor de pontuação garante **rigor matemático e consistência** tanto via script (`scripts/score-audit.mjs`) quanto em execução manual (Modo Web). A fonte única da verdade dos pesos é `checklists/rules-catalog.json`.

---

## 1. Pilares e Pesos Oficiais (Soma = `100`)

| Pilar (`id`) | Peso | Foco |
| :--- | :---: | :--- |
| `security_credentials` | **25** | Credenciais, segregação Sandbox/Prod, HTTPS, PCI-DSS, logs seguros |
| `architecture_sdk` | **15** | Criação server-side, SDK oficial, Orders API, timeouts/retries, desacoplamento |
| `payload_antifraud` | **20** | `external_reference`, `statement_descriptor`, `items[]`, `payer`, Device ID, `additional_info` |
| `idempotency_consistency` | **15** | `X-Idempotency-Key`, cross-check de valor, lock idempotente no BD, status completos |
| `webhooks_reconciliation` | **15** | Endpoint HTTPS, `x-signature` HMAC-SHA256, reconsulta API MP, 200 OK rápido, fallback |
| `ux_sandbox_homologation` | **10** | `back_urls`/`auto_return`, Bricks cleanup, duplo clique, Pix, Boleto, E2E Sandbox |
| **Total** | **100** | |

---

## 2. Estados Permitidos por Regra

| Status | Fator (`s`) | Significado |
| :--- | :---: | :--- |
| `pass` | `1.0` | Comprovado por análise estática, semântica ou teste dinâmico. |
| `partial` | `0.5` | Implementado parcialmente (ex.: existe webhook mas falta um tópico ou falta campo opcional no `payer`). |
| `fail` | `0.0` | Violação encontrada ou requisito obrigatório ausente. |
| `unverified` | `0.0` | Ainda não comprovado (ex.: `IDEM-02`, `IDEM-03` ou `UX-06` sem evidência). **Conta como não atendido.** |
| `na` | *(excluído)* | Não aplicável à modalidade selecionada. **Proibido** quando `allowNa === false`. |

---

## 3. Fórmulas de Cálculo

### 3.1 Aplicabilidade por Modalidade
Uma regra é aplicável se `appliesTo` contiver `"all"` **ou** tiver interseção com a lista de modalidades ativas (`modes`).

Regras não aplicáveis à modalidade são automaticamente tratadas como excluídas do denominador. Se uma regra aplicável receber `status: "na"` e possuir `allowNa: false`, o motor **ignora o `na` e rebaixa para `unverified`** (anti-gaming).

### 3.2 Score por Pilar (`0–100`)
Para cada pilar $p$ com regras aplicáveis e não-`na` $R_p$:

$$\text{pillarScore}_p = \frac{\sum_{r \in R_p} w_r \cdot s_r}{\sum_{r \in R_p} w_r} \times 100$$

*(Se todas as regras de um pilar forem `na`, o pilar é excluído da soma global e os demais pilares são renormalizados.)*

### 3.3 Score Bruto Global (`rawScore`)
Para os pilares ativos $P$:

$$\text{rawScore} = \text{round}\left( \frac{\sum_{p \in P} \text{pillarScore}_p \cdot W_p}{\sum_{p \in P} W_p} \right)$$

### 3.4 Regra Zero-Tolerance de Bloqueio `P0`
Seja `p0Blockers` o conjunto de regras aplicáveis com `severity === "P0"` cujo status seja `fail`, `partial` ou `unverified`:

- Se `p0Blockers.length > 0`:
  $$\text{effectiveScore} = \min(\text{rawScore}, 69)$$
  $$\text{verdict} = \text{"BLOCKED"}$$
- Se `p0Blockers.length === 0` e `rawScore < 100` (ou existir qualquer `P1`/`P2` em `fail`/`partial`/`unverified`):
  $$\text{effectiveScore} = \min(\text{rawScore}, 99)$$
  $$\text{verdict} = \text{"NEEDS\_FIXES"}$$
- Se `p0Blockers.length === 0` e **todas** as regras aplicáveis (não-`na`) estiverem `pass`:
  $$\text{effectiveScore} = 100$$
  $$\text{verdict} = \text{"READY\_100"}$$

*(O arredondamento nunca promove `99.6` para `100` se houver alguma regra pendente.)*

---

## 4. Exemplo Rápido

- Suponha que 95% dos itens `P1`/`P2` passaram, mas `WH-02` (`P0` — validação de `x-signature`) está `fail`.
- `rawScore` poderia ser `88`, porém como `p0Blockers = ["WH-02"]`:
  - `effectiveScore = Math.min(88, 69) = 69%`
  - `verdict = "BLOCKED"`
- Assim que `WH-02` (e demais `P0`) virar `pass`, o teto é liberado imediatamente e o score real é refletido.
