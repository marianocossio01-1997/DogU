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
}

interface PreferenceInput {
  tripId: number;
  driverId: number;
  amount: number;
  payerEmail: string;
  description: string;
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

export const createCheckoutPreference = async ({
  tripId,
  driverId,
  amount,
  payerEmail,
  description,
}: PreferenceInput) => {
  try {
    const accessToken = process.env.MP_ACCESS_TOKEN;
    if (!accessToken) {
      throw new Error("🚨 MP_ACCESS_TOKEN no está configurado en Railway.");
    }

    const baseUrl = process.env.BASE_URL || process.env.SERVER_URL;
    if (!baseUrl) {
      throw new Error("🚨 BASE_URL no está configurado en Railway para el Webhook.");
    }
    const cleanBaseUrl = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;

    const response = await axios.post(
      'https://api.mercadopago.com/checkout/preferences',
      {
        items: [
          {
            id: `trip_${tripId}`,
            title: description,
            quantity: 1,
            currency_id: 'ARS',
            unit_price: Number(amount),
          },
        ],
        payer: {
          email: payerEmail,
        },
        external_reference: JSON.stringify({
          tripId,
          driverId,
          amount: Number(amount),
        }),
        notification_url: `${cleanBaseUrl}/api/payments/webhook`,
        back_urls: {
          success: 'dogu://payment/success',
          failure: 'dogu://payment/failure',
          pending: 'dogu://payment/pending',
        },
        auto_return: 'approved',
      },
      {
        headers: {
          'Authorization': `Bearer ${accessToken.trim()}`,
          'Content-Type': 'application/json',
        },
        timeout: 5000,
      }
    );

    return {
      preference_id: response.data.id,
      init_point: response.data.init_point,
      sandbox_init_point: response.data.sandbox_init_point,
    };
  } catch (error: any) {
    console.error('🚨 Error creando Checkout Preference en Mercado Pago:', error?.response?.data || error?.message);
    const detailMessage =
      error?.response?.data?.message ||
      error?.message ||
      'No se pudo iniciar el checkout de Mercado Pago';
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
}; */