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
  payerDni?: string;
  description: string;
  customerId?: string;
}
export const createCardTokenWithCvv = async (cardId: string, securityCode: string): Promise<string> => {
  const accessToken = process.env.MP_ACCESS_TOKEN;
  if (!accessToken || !accessToken.trim().startsWith('APP_USR-')) {
    throw new Error('🚨 MP_ACCESS_TOKEN de producción no está configurado correctamente en Railway.');
  }
  try {
    const response = await axios.post(
      'https://api.mercadopago.com/v1/card_tokens',
      {
        card_id: cardId,
        security_code: securityCode,
      },
      {
        headers: {
          Authorization: `Bearer ${accessToken.trim()}`,
          'Content-Type': 'application/json',
        },
      }
    );
    if (!response.data?.id) {
      throw new Error('Mercado Pago no devolvió un token válido.');
    }
    return response.data.id.toString();
  } catch (error: any) {
    console.error('🚨 Error generando card_token con CVV:', error?.response?.data || error?.message);
    const mpMsg =
      error?.response?.data?.cause?.[0]?.description ||
      error?.response?.data?.message ||
      'CVV inválido o tarjeta no válida.';
    throw new Error(mpMsg);
  }
};
export const processCardPayment = async ({
  token,
  issuerId,
  paymentMethodId,
  transactionAmount,
  installments,
  payerEmail,
  payerDni,
  description,
  customerId,
}: CardPaymentInput) => {
  try {
    const accessToken = process.env.MP_ACCESS_TOKEN;
    if (!accessToken || !accessToken.trim().startsWith('APP_USR-')) {
      throw new Error('🚨 MP_ACCESS_TOKEN de producción no está configurado correctamente en Railway.');
    }
    const client = new MercadoPagoConfig({
      accessToken: accessToken.trim(),
      options: { timeout: 8000 },
    });
    const payment = new Payment(client);
    let mpPaymentMethodId = paymentMethodId.toLowerCase();
    if (mpPaymentMethodId === 'mastercard') mpPaymentMethodId = 'master';
    if (mpPaymentMethodId === 'card') mpPaymentMethodId = 'visa';
    const cleanDni = payerDni ? payerDni.replace(/\D/g, '') : '';
    const bodyData: Record<string, any> = {
      token,
      payment_method_id: mpPaymentMethodId,
      transaction_amount: Number(transactionAmount),
      installments: installments ? Number(installments) : 1,
      description,
      payer: {
        email: payerEmail,
        ...(customerId ? { id: customerId } : {}),
        ...(cleanDni.length >= 7
          ? {
              identification: {
                type: 'DNI',
                number: cleanDni,
              },
            }
          : {}),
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
export const refundCardPayment = async (paymentId: string) => {
  const accessToken = process.env.MP_ACCESS_TOKEN;
  if (!accessToken || !accessToken.trim().startsWith('APP_USR-')) {
    throw new Error('🚨 MP_ACCESS_TOKEN de producción no está configurado correctamente en Railway.');
  }

  try {
    const response = await axios.post(
      `https://api.mercadopago.com/v1/payments/${paymentId}/refunds`,
      {},
      {
        headers: {
          Authorization: `Bearer ${accessToken.trim()}`,
          'Content-Type': 'application/json',
        },
      }
    );
    return response.data;
  } catch (error: any) {
    console.error('🚨 Error haciendo reembolso en Mercado Pago:', error?.response?.data || error?.message);
    const detailMessage =
      error?.response?.data?.cause?.[0]?.description ||
      error?.response?.data?.message ||
      'No se pudo reembolsar el pago.';
    throw new Error(detailMessage);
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
  customerId,
}: CardPaymentInput) => {
  try {
    const accessToken = process.env.MP_ACCESS_TOKEN;
    if (!accessToken || !accessToken.trim().startsWith('APP_USR-')) {
      throw new Error('🚨 MP_ACCESS_TOKEN de producción no está configurado correctamente en Railway.');
    }
    const client = new MercadoPagoConfig({
      accessToken: accessToken.trim(),
      options: { timeout: 8000 },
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
        ...(customerId ? { id: customerId } : {}),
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
    if (!mpAccessToken || !mpAccessToken.trim().startsWith('APP_USR-')) {
      throw new Error('🚨 MP_ACCESS_TOKEN de producción no configurado para reembolsos.');
    }
    const bodyPayload = amount && amount > 0 ? { amount: Number(amount) } : {};
    const response = await axios.post(
      `https://api.mercadopago.com/v1/payments/${paymentId}/refunds`,
      bodyPayload,
      {
        headers: {
          Authorization: `Bearer ${mpAccessToken.trim()}`,
          'Content-Type': 'application/json',
          'X-Idempotency-Key': `refund_${paymentId}_${amount || 'full'}_${Date.now()}`,
        },
      }
    );
    console.log(
      `✅ Reembolso exitoso en Mercado Pago para Pago #${paymentId}. Monto devuelto: $${amount ?? '100% (TOTAL)'}`,
      response.data
    );
    return response.data;
  } catch (e: any) {
    console.error('🚨 Error ejecutando Refund en Mercado Pago:', e?.response?.data || e?.message);
    throw new Error(`Error en Mercado Pago Refund: ${JSON.stringify(e?.response?.data || e?.message)}`);
  }
};    */