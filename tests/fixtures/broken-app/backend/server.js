import express from "express";
const app = express();
app.use(express.json());

app.post("/api/pay", async (req, res) => {
  const payload = {
    transaction_amount: req.body.total,
    card_number: req.body.card_number,
    cvv: req.body.cvv,
    back_urls: {
      success: "http://myshop.example.com/ok",
    },
    auto_return: "approved",
  };
  console.log("Paying with", process.env.MP_ACCESS_TOKEN);
  const mpRes = await fetch("https://api.mercadopago.com/checkout/preferences", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  res.json(await mpRes.json());
});

app.post("/api/webhooks/mp", async (req, res) => {
  if (req.body.status === "approved") {
    // trusts body blindly, no x-signature check, no MP API refetch
    return res.send("ok");
  }
  throw new Error("unknown event");
});
