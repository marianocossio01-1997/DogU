import axios from 'axios';
import { MercadoPagoConfig, Payment } from 'mercadopago';

interface CardPaymentInput {
  token: string;
  issuerId?: string;
  paymentMethodId: string;
  transactionAmount: number;
  installments?: number;
  applicationFee?: number;
  payerEmail: string;
  description: string;
  customerId?: string;
  isSavedCard?: boolean;
}

const findMpCustomerIdByEmail = async (email: string, accessToken: string): Promise<string | null> => {
  try {
    const res = await axios.get('https://api.mercadopago.com/v1/customers/search', {
      params: { email: email.trim().toLowerCase() },
      headers: { Authorization: `Bearer ${accessToken}` },
      timeout: 5000,
    });
    if (res.data?.results?.length > 0) {
      return String(res.data.results[0].id);
    }
  } catch (err) {
    console.warn('⚠️ No se pudo buscar customer en MP:', err);
  }
  return null;
};

const generateFreshTokenFromSavedCard = async (
  savedCardId: string,
  accessToken: string
): Promise<string> => {
  const res = await axios.post(
    'https://api.mercadopago.com/v1/card_tokens',
    { card_id: savedCardId },
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      timeout: 5000,
    }
  );

  if (!res.data?.id) {
    throw new Error('Mercado Pago no devolvió un token fresco para la tarjeta guardada.');
  }

  return String(res.data.id);
};

export const processCardPayment = async ({
  token,
  issuerId,
  paymentMethodId,
  transactionAmount,
  installments,
  payerEmail,
  description,
  customerId,
  isSavedCard,
}: CardPaymentInput) => {
  try {
    const accessToken = process.env.MP_ACCESS_TOKEN;
    if (!accessToken) {
      throw new Error("🚨 MP_ACCESS_TOKEN no está configurado en Railway.");
    }
    const cleanToken = accessToken.trim();

    let resolvedCustomerId = customerId || null;
    let finalToken = token;

    if (isSavedCard) {
      if (!resolvedCustomerId) {
        resolvedCustomerId = await findMpCustomerIdByEmail(payerEmail, cleanToken);
      }
      finalToken = await generateFreshTokenFromSavedCard(token, cleanToken);
    }

    const client = new MercadoPagoConfig({
      accessToken: cleanToken,
      options: { timeout: 5000 },
    });
    const payment = new Payment(client);

    let mpPaymentMethodId = paymentMethodId.toLowerCase();
    if (mpPaymentMethodId === 'mastercard') mpPaymentMethodId = 'master';
    if (mpPaymentMethodId === 'card') mpPaymentMethodId = 'visa';

    const bodyData: Record<string, any> = {
      token: finalToken,
      payment_method_id: mpPaymentMethodId,
      transaction_amount: Number(transactionAmount),
      installments: installments ? Number(installments) : 1,
      description,
      payer: resolvedCustomerId
        ? {
            type: 'customer',
            id: resolvedCustomerId,
            email: payerEmail,
          }
        : {
            email: payerEmail,
          },
    };

    if (issuerId) {
      bodyData.issuer_id = issuerId;
    }

    const response = await payment.create({ body: bodyData });
    return response;
  } catch (error: any) {
    console.error('🚨 Error en API de Mercado Pago:', error?.response?.data || error?.cause || error);
    const detailMessage =
      error?.response?.data?.cause?.[0]?.description ||
      error?.response?.data?.message ||
      error?.cause?.[0]?.description ||
      error?.message ||
      'No se pudo procesar la tarjeta';
    throw new Error(detailMessage);
  }
};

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
          'X-Idempotency-Key': `refund_${paymentId}_${amount || 'full'}_${Date.now()}`,
        },
      }
    );
    console.log(`✅ Reembolso exitoso en Mercado Pago para Pago #${paymentId}. Monto devuelto: $${amount ?? '100% (TOTAL)'}`, response.data);
    return response.data;
  } catch (e: any) {
    console.error("🚨 Error ejecutando Refund en Mercado Pago:", e?.response?.data || e?.message);
    throw new Error(`Error en Mercado Pago Refund: ${JSON.stringify(e?.response?.data || e?.message)}`);
  }
};

/* import axios from 'axios';
import { MercadoPagoConfig, Payment } from 'mercadopago';

interface CardPaymentInput {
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
};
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
};  */