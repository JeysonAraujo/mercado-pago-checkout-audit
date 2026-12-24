import { useEffect, useState } from "react";

const STATUS_MESSAGES: Record<string, string> = {
  cc_rejected_insufficient_amount: "Saldo insuficiente no cartão.",
  cc_rejected_bad_filled_security_code: "Código de segurança inválido.",
  cc_rejected_other_reason: "Não foi possível aprovar seu pagamento. Tente outro cartão.",
};

export function CheckoutBrick({ amount, pixData }: { amount: number; pixData?: any }) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let controller: { unmount: () => void } | undefined;
    const script = document.createElement("script");
    script.src = "https://www.mercadopago.com/v2/security.js";
    script.setAttribute("view", "checkout");
    document.body.appendChild(script);

    async function init() {
      const mp = new (window as any).MercadoPago(process.env.NEXT_PUBLIC_MP_PUBLIC_KEY, {
        locale: "pt-BR",
      });
      const bricks = mp.bricks();
      controller = await bricks.create("payment", "brick-container", {
        initialization: { amount },
        callbacks: {
          onSubmit: async () => {
            setIsSubmitting(true);
            try {
              const res = await fetch("/api/orders", { method: "POST" });
              const data = await res.json();
              if (data.status_detail && STATUS_MESSAGES[data.status_detail]) {
                setError(STATUS_MESSAGES[data.status_detail]);
              }
            } finally {
              setIsSubmitting(false);
            }
          },
        },
      });
    }
    init();
    return () => {
      controller?.unmount();
    };
  }, [amount]);

  return (
    <div>
      <div id="brick-container" />
      <button disabled={isSubmitting}>Pagar</button>
      {error && <p>{error}</p>}
      {pixData && (
        <div>
          <img src={`data:image/png;base64,${pixData.qr_code_base64}`} alt="Pix QR" />
          <code>{pixData.qr_code}</code>
        </div>
      )}
    </div>
  );
}
