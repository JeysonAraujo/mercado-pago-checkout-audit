import crypto from "node:crypto";
import { mapMpStatus } from "./paymentService.js";

function verifyXSignature(req, secret) {
  const xSignature = req.headers["x-signature"];
  const xRequestId = req.headers["x-request-id"];
  const dataId = req.query["data.id"];
  if (!xSignature || !secret) return false;

  const parts = {};
  for (const chunk of xSignature.split(",")) {
    const [k, v] = chunk.split("=");
    if (k && v) parts[k.trim()] = v.trim();
  }
  const { ts, v1 } = parts;
  if (!ts || !v1) return false;

  const segments = [];
  if (dataId) segments.push(`id:${String(dataId).toLowerCase()}`);
  if (xRequestId) segments.push(`request-id:${xRequestId}`);
  segments.push(`ts:${ts}`);
  const manifest = `${segments.join(";")};`;

  const computed = crypto.createHmac("sha256", secret).update(manifest).digest("hex");
  const a = Buffer.from(computed, "hex");
  const b = Buffer.from(v1, "hex");
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}

export async function handleWebhook(req, res, db) {
  if (!verifyXSignature(req, process.env.MP_WEBHOOK_SECRET)) {
    return res.status(401).json({ error: "invalid signature" });
  }

  const topic = req.body?.type || req.query?.topic;
  if (!["payment", "order", "merchant_order", "chargebacks"].includes(topic)) {
    return res.status(200).json({ ignored: true });
  }

  const resourceId = req.query["data.id"];
  try {
    const mpRes = await fetch(`https://api.mercadopago.com/v1/orders/${resourceId}`, {
      signal: AbortSignal.timeout(10000),
      headers: { Authorization: `Bearer ${process.env.MP_ACCESS_TOKEN}` },
    });
    const mpOrder = await mpRes.json();
    const dbOrder = await db.orders.findByRef(mpOrder.external_reference);
    if (!dbOrder) return res.status(200).json({ ok: true });

    const amountOk = Math.abs(Number(mpOrder.total_amount) - Number(dbOrder.total)) < 0.01;
    const currencyOk = mpOrder.currency_id === dbOrder.currency;
    if (!amountOk || !currencyOk) return res.status(200).json({ mismatch: true });

    const alreadyProcessed = await db.processedEvents.exists(req.headers["x-request-id"]);
    if (alreadyProcessed) return res.status(200).json({ duplicate: true });

    await db.orders.updateStatus(dbOrder.id, mapMpStatus(mpOrder.status), mpOrder.id);
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error("Webhook error", resourceId, err.name);
    return res.status(200).json({ queued: true });
  }
}
