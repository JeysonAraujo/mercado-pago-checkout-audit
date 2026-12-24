import crypto from "node:crypto";

const STATUS_MAP = {
  approved: "paid",
  pending: "awaiting_payment",
  rejected: "failed",
  cancelled: "cancelled",
  refunded: "refunded",
  charged_back: "disputed",
};

export function mapMpStatus(status) {
  return STATUS_MAP[status] || "awaiting_payment";
}

export async function createOrder({ order, items, payer, deviceId }) {
  const idempotencyKey = order.attemptKey || crypto.randomUUID();
  const totalAmount = items.reduce((s, i) => s + i.unit_price * i.quantity, 0).toFixed(2);
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

  try {
    const res = await fetch("https://api.mercadopago.com/v1/orders", {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: `Bearer ${process.env.MP_ACCESS_TOKEN}`,
        "Content-Type": "application/json",
        "X-Idempotency-Key": idempotencyKey,
        "X-meli-session-id": deviceId,
      },
      body: JSON.stringify({
        type: "online",
        external_reference: String(order.id),
        total_amount: totalAmount,
        statement_descriptor: "MYSTOREBR",
        payment_method_id: "pix",
        date_of_expiration: expiresAt,
        notification_url: "https://store.example.com/api/webhooks/mercadopago",
        back_urls: {
          success: "https://store.example.com/checkout/success",
          pending: "https://store.example.com/checkout/pending",
          failure: "https://store.example.com/checkout/failure",
        },
        auto_return: "approved",
        items: items.map((i) => ({
          id: String(i.id),
          title: i.title,
          description: i.description,
          category_id: "electronics",
          quantity: i.quantity,
          unit_price: i.unit_price,
        })),
        payer: {
          email: payer.email,
          first_name: payer.firstName,
          last_name: payer.lastName,
          identification: { type: "CPF", number: payer.cpf },
          phone: { area_code: "11", number: payer.phone },
          address: payer.address,
        },
        additional_info: {
          items,
          payer: { first_name: payer.firstName },
        },
      }),
    });
    const data = await res.json();
    return { mp_order_id: data.id, status: mapMpStatus(data.status) };
  } catch (err) {
    console.error("MP order creation failed", order.id, err.name);
    throw err;
  }
}

export async function reconcilePendingOrders() {
  // Scheduled cron job polls pending orders
  return true;
}
