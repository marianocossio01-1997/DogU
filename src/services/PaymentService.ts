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
    const isMpPaymentsEnabled = String(process.env.MP_PAYMENTS_ENABLED ?? 'true').toLowerCase() === 'true';
    if (!isMpPaymentsEnabled) {
      console.log(`🧪 [MP MOCK PAYMENT] Cobro simulado aprobado por $${transactionAmount} (${description})`);
      return {
        id: `MOCK_PAY_${Date.now()}`,
        status: 'approved',
        status_detail: 'accredited',
        transaction_amount: Number(transactionAmount),
        payment_method_id: paymentMethodId.toLowerCase(),
      } as any;
    }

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
    const isMpPaymentsEnabled = String(process.env.MP_PAYMENTS_ENABLED ?? 'true').toLowerCase() === 'true';
    if (!isMpPaymentsEnabled || String(paymentId).startsWith('MOCK_PAY_')) {
      console.log(`🧪 [MP MOCK REFUND] Reembolso simulado aprobado para Pago #${paymentId}. Monto: $${amount ?? '100% (TOTAL)'}`);
      return {
        id: `MOCK_REFUND_${Date.now()}`,
        payment_id: paymentId,
        amount: amount ?? null,
        status: 'approved',
      };
    }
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