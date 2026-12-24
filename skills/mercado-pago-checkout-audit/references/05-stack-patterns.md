# Padrões de Referência por Stack (`05-stack-patterns.md`)

Snippets mínimos, corretos e prontos para adaptar ao projeto do usuário durante a **Fase 4 (Correção)**.

---

## 1. Node.js / TypeScript (Express ou Next.js Route Handler)

### 1.1 Criação Server-Side (`/v1/orders` com `X-Idempotency-Key` e `X-meli-session-id`)
```js
import crypto from "node:crypto";

export async function createMercadoPagoOrder({ order, items, payer, deviceId }) {
  const idempotencyKey = order.attemptIdempotencyKey || crypto.randomUUID();
  const totalAmount = items
    .reduce((sum, item) => sum + Number(item.unit_price) * Number(item.quantity), 0)
    .toFixed(2);

  const response = await fetch("https://api.mercadopago.com/v1/orders", {
    method: "POST",
    signal: AbortSignal.timeout(15_000),
    headers: {
      Authorization: `Bearer ${process.env.MP_ACCESS_TOKEN}`,
      "Content-Type": "application/json",
      "X-Idempotency-Key": idempotencyKey,
      ...(deviceId ? { "X-meli-session-id": deviceId } : {}),
    },
    body: JSON.stringify({
      type: "online",
      external_reference: String(order.id),
      total_amount: totalAmount,
      statement_descriptor: "MINHALOJA", // <= 13 chars
      payer: {
        email: payer.email,
        first_name: payer.firstName,
        last_name: payer.lastName,
        identification: { type: payer.docType, number: payer.docNumber },
        phone: payer.phone,
        address: payer.address,
      },
      items: items.map((i) => ({
        id: String(i.id),
        title: i.title,
        description: i.description,
        category_id: i.categoryId,
        quantity: i.quantity,
        unit_price: Number(i.unit_price).toFixed(2),
      })),
      additional_info: {
        items,
        payer: { first_name: payer.firstName, last_name: payer.lastName },
      },
      transactions: { payments: [{ amount: totalAmount }] },
    }),
  });

  if (!response.ok) {
    throw new Error(`Mercado Pago API error ${response.status}`);
  }
  return response.json();
}
```

### 1.2 Validação Oficial `x-signature` (Node.js)
```js
import crypto from "node:crypto";

export function verifyMercadoPagoSignature({ xSignature, xRequestId, dataId, secret }) {
  if (!xSignature || !secret) return false;

  const parts = {};
  for (const chunk of xSignature.split(",")) {
    const [rawKey, ...rest] = chunk.split("=");
    if (!rawKey || rest.length === 0) continue;
    parts[rawKey.trim()] = rest.join("=").trim();
  }

  const ts = parts.ts;
  const v1 = parts.v1;
  if (!ts || !v1) return false;

  const segments = [];
  if (dataId) segments.push(`id:${String(dataId).toLowerCase()}`);
  if (xRequestId) segments.push(`request-id:${xRequestId}`);
  segments.push(`ts:${ts}`);
  const manifest = `${segments.join(";")};`;

  const computed = crypto.createHmac("sha256", secret).update(manifest).digest("hex");
  const bufA = Buffer.from(computed, "hex");
  const bufB = Buffer.from(v1, "hex");
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
```

### 1.3 Cleanup de Checkout Bricks (React / Next.js)
```tsx
useEffect(() => {
  let controller: { unmount: () => void } | undefined;
  let cancelled = false;

  async function mountBrick() {
    const mp = new window.MercadoPago(process.env.NEXT_PUBLIC_MP_PUBLIC_KEY!, {
      locale: "pt-BR",
    });
    const bricksBuilder = mp.bricks();
    const instance = await bricksBuilder.create("payment", "paymentBrick_container", {
      initialization: { amount: serverOrderTotal },
      callbacks: {
        onReady: () => setIsReady(true),
        onSubmit: async (formData) => {
          setIsSubmitting(true);
          try {
            await submitOrderPayment(formData);
          } finally {
            setIsSubmitting(false);
          }
        },
        onError: () => setUiError("Não foi possível carregar o pagamento."),
      },
    });
    if (cancelled) {
      instance.unmount();
    } else {
      controller = instance;
    }
  }

  mountBrick();
  return () => {
    cancelled = true;
    controller?.unmount();
  };
}, [serverOrderTotal]);
```

---

## 2. Python (FastAPI)

```python
import hashlib
import hmac
import os

def verify_mp_signature(x_signature: str, x_request_id: str | None, data_id: str | None, secret: str) -> bool:
    if not x_signature or not secret:
        return False
    parts = {}
    for chunk in x_signature.split(","):
        if "=" in chunk:
            k, v = chunk.split("=", 1)
            parts[k.strip()] = v.strip()

    ts = parts.get("ts")
    v1 = parts.get("v1")
    if not ts or not v1:
        return False

    segments = []
    if data_id:
        segments.append(f"id:{data_id.lower()}")
    if x_request_id:
        segments.append(f"request-id:{x_request_id}")
    segments.append(f"ts:{ts}")
    manifest = ";".join(segments) + ";"

    computed = hmac.new(secret.encode(), manifest.encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(computed, v1)
```

---

## 3. PHP (Laravel)

```php
<?php

function verifyMercadoPagoSignature(
    ?string $xSignature,
    ?string $xRequestId,
    ?string $dataId,
    string $secret
): bool {
    if (!$xSignature || $secret === '') {
        return false;
    }

    $parts = [];
    foreach (explode(',', $xSignature) as $chunk) {
        $kv = explode('=', $chunk, 2);
        if (count($kv) === 2) {
            $parts[trim($kv[0])] = trim($kv[1]);
        }
    }

    $ts = $parts['ts'] ?? null;
    $v1 = $parts['v1'] ?? null;
    if (!$ts || !$v1) {
        return false;
    }

    $segments = [];
    if ($dataId !== null && $dataId !== '') {
        $segments[] = 'id:' . strtolower($dataId);
    }
    if ($xRequestId !== null && $xRequestId !== '') {
        $segments[] = 'request-id:' . $xRequestId;
    }
    $segments[] = 'ts:' . $ts;
    $manifest = implode(';', $segments) . ';';

    $computed = hash_hmac('sha256', $manifest, $secret);
    return hash_equals($computed, $v1);
}
```
