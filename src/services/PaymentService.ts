import axios from 'axios';
import { MercadoPagoConfig, Payment } from 'mercadopago';

interface CardPaymentInput {
  token: string; // Puede ser el card_token temporal (1 uso) o el card_id permanente si hay customerId
  paymentMethodId: string;
  transactionAmount: number;
  payerEmail: string;
  description: string;
  customerId?: string | null; // ID del Customer en Mercado Pago
}

export const processCardPayment = async ({
  token,
  paymentMethodId,
  transactionAmount,
  payerEmail,
  description,
  customerId,
}: CardPaymentInput) => {
  const mpAccessToken = process.env.MP_ACCESS_TOKEN;
  if (!mpAccessToken) {
    throw new Error('MP_ACCESS_TOKEN no está configurado.');
  }

  let mpBrand = paymentMethodId.toLowerCase();
  if (mpBrand === 'mastercard') mpBrand = 'master';
  if (mpBrand === 'card') mpBrand = 'visa';

  // Si tenemos customerId, indicamos type: 'customer' para tarjetas guardadas
  const payerData: any = customerId
    ? { type: 'customer', id: customerId, email: payerEmail }
    : { email: payerEmail };

  const bodyData = {
    token, // Card ID guardado
    payment_method_id: mpBrand,
    transaction_amount: Number(transactionAmount),
    installments: 1,
    description,
    payer: payerData,
  };

  const response = await axios.post(
    'https://api.mercadopago.com/v1/payments',
    bodyData,
    {
      headers: {
        'Authorization': `Bearer ${mpAccessToken.trim()}`,
        'Content-Type': 'application/json',
        'X-Idempotency-Key': `pay_${Date.now()}_${Math.floor(Math.random() * 1000000)}`,
      },
      timeout: 10000,
    }
  );

  return response.data;
};
/* interface CardPaymentInput {
  token: string;
  issuerId?: string;
  paymentMethodId: string;
  transactionAmount: number;
  installments?: number;
  applicationFee?: number;
  payerEmail: string;
  description: string;
  customerId?: string; 
}
export const processCardPayment = async ({
  token,
  issuerId,
  paymentMethodId,
  transactionAmount,
  installments,
  payerEmail,
  description,
  customerId
}: CardPaymentInput) => {
  try {
    const accessToken = process.env.MP_ACCESS_TOKEN;
    if (!accessToken) {
      throw new Error("🚨 MP_ACCESS_TOKEN no está configurado en Railway.");
    }
    const client = new MercadoPagoConfig({ 
      accessToken: accessToken.trim(),
      options: { timeout: 5000 }
    });
    const payment = new Payment(client);
    let mpPaymentMethodId = paymentMethodId.toLowerCase();
    if (mpPaymentMethodId === 'mastercard') mpPaymentMethodId = 'master';
    if (mpPaymentMethodId === 'card') mpPaymentMethodId = 'visa';

    const bodyData: Record<string, any> = {
      token,
      payment_method_id: mpPaymentMethodId,
      transaction_amount: Number(transactionAmount),
      installments: installments ? Number(installments) : 1,
      description,
      payer: {
        email: payerEmail,
        ...(customerId ? { id: customerId } : {})
      },
    };
    if (issuerId) {
      bodyData.issuer_id = issuerId;
    }
    const response = await payment.create({ body: bodyData });
    return response;
  } catch (error: any) {
    console.error('🚨 Error en API de Mercado Pago:', error?.cause || error);
    const detailMessage = 
      error?.cause?.[0]?.description || 
      error?.message || 
      'No se pudo procesar la tarjeta';
    throw new Error(detailMessage);
  }
}; */
export const refundCardPayment = async (paymentId: string, amount?: number) => {
    try {
        const mpAccessToken = process.env.MP_ACCESS_TOKEN;
        if (!mpAccessToken) {
            console.error("🚨 MP_ACCESS_TOKEN no configurado para reembolsos.");
            return;
        }
        const bodyPayload = amount && amount > 0 ? { amount: Number(amount) } : {};
        const response = await axios.post(
            `https://api.mercadopago.com/v1/payments/${paymentId}/refunds`,
            bodyPayload,
            {
                headers: {
                    'Authorization': `Bearer ${mpAccessToken.trim()}`,
                    'Content-Type': 'application/json',
                    'X-Idempotency-Key': `refund_${paymentId}_${amount || 'full'}_${Date.now()}`
                }
            }
        );
        console.log(`✅ Reembolso exitoso en Mercado Pago para Pago #${paymentId}. Monto devuelto: $${amount ?? '100% (TOTAL)'}`, response.data);
        return response.data;
    } catch (e: any) {
        console.error("🚨 Error ejecutando Refund en Mercado Pago:", e?.response?.data || e?.message);
        throw new Error(`Error en Mercado Pago Refund: ${JSON.stringify(e?.response?.data || e?.message)}`);
    }
};     
export const createCustomerCardToken = async (customerId: string, cardId: string): Promise<string> => {
  const mpAccessToken = process.env.MP_ACCESS_TOKEN;
  if (!mpAccessToken) {
    throw new Error('MP_ACCESS_TOKEN no está configurado en el servidor.');
  }

  const response = await axios.post(
    'https://api.mercadopago.com/v1/card_tokens',
    {
      customer_id: customerId,
      card_id: cardId,
    },
    {
      headers: {
        'Authorization': `Bearer ${mpAccessToken.trim()}`,
        'Content-Type': 'application/json',
      },
    }
  );

  return response.data.id;
};