import axios from 'axios';
import { MercadoPagoConfig, Payment } from 'mercadopago';

interface CardPaymentInput {
  token?: string;           
  cardToken?: string;    
  issuerId?: string;
  paymentMethodId: string;
  transactionAmount: number;
  installments?: number;
  applicationFee?: number;
  payerEmail: string;
  description: string;
  customerId?: string;      
}
export const getOrCreateMpCustomer = async (email: string, fullname: string): Promise<string> => {
  try {
    const mpAccessToken = process.env.MP_ACCESS_TOKEN;
    if (!mpAccessToken) {
      throw new Error("🚨 MP_ACCESS_TOKEN no está configurado.");
    }
    const headers = {
      'Authorization': `Bearer ${mpAccessToken.trim()}`,
      'Content-Type': 'application/json',
    };
    const cleanEmail = email.trim().toLowerCase();
    const searchResponse = await axios.get(
      `https://api.mercadopago.com/v1/customers/search?email=${encodeURIComponent(cleanEmail)}`,
      { headers }
    );

    if (searchResponse.data.results && searchResponse.data.results.length > 0) {
      return searchResponse.data.results[0].id;
    }
    const nameParts = fullname.trim().split(' ');
    const firstName = nameParts[0] || 'Usuario';
    const lastName = nameParts.slice(1).join(' ') || 'DogU';
    const createResponse = await axios.post(
      'https://api.mercadopago.com/v1/customers',
      {
        email: cleanEmail,
        first_name: firstName,
        last_name: lastName,
      },
      { headers }
    );
    return createResponse.data.id;
  } catch (error: any) {
    console.error('🚨 Error en getOrCreateMpCustomer:', error?.response?.data || error?.message);
    throw new Error(`Error gestionando cliente en Mercado Pago: ${JSON.stringify(error?.response?.data || error?.message)}`);
  }
};
export const saveCustomerCardInMp = async (customerId: string, token: string) => {
  try {
    const mpAccessToken = process.env.MP_ACCESS_TOKEN;
    if (!mpAccessToken) {
      throw new Error("🚨 MP_ACCESS_TOKEN no está configurado.");
    }
    const response = await axios.post(
      `https://api.mercadopago.com/v1/customers/${customerId}/cards`,
      { token },
      {
        headers: {
          'Authorization': `Bearer ${mpAccessToken.trim()}`,
          'Content-Type': 'application/json',
        }
      }
    );
    console.log(`✅ Tarjeta vinculada con éxito en Mercado Pago al Customer #${customerId}. Card ID: ${response.data.id}`);
    return response.data; 
  } catch (error: any) {
    console.error('🚨 Error guardando tarjeta en MP Customer:', error?.response?.data || error?.message);
    throw new Error(`Error guardando tarjeta en Mercado Pago: ${JSON.stringify(error?.response?.data || error?.message)}`);
  }
};
export const processCardPayment = async ({
  token,
  cardToken,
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
      payment_method_id: mpPaymentMethodId,
      transaction_amount: Number(transactionAmount),
      installments: installments ? Number(installments) : 1,
      description,
    };
    if (customerId && cardToken) {
      bodyData.payer = {
        type: 'customer',
        id: customerId,
        email: payerEmail,
      };
      bodyData.token = cardToken; 
    } else if (token) {
      bodyData.token = token;
      bodyData.payer = {
        email: payerEmail,
        ...(customerId ? { id: customerId } : {})
      };
    } else {
      throw new Error("Se requiere 'token' o la combinación de 'customerId' y 'cardToken' para cobrar.");
    }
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
};
 */


/* import { MercadoPagoConfig, Payment } from 'mercadopago';

interface CardPaymentInput {
  token: string;
  issuerId?: string;
  paymentMethodId: string;
  transactionAmount: number;
  installments?: number;
  applicationFee?: number;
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
  description
}: CardPaymentInput) => {
  try {
    const accessToken = process.env.MP_ACCESS_TOKEN;
    if (!accessToken) {
      throw new Error("🚨 MP_ACCESS_TOKEN no está configurado en Railway.");
    }
    const client = new MercadoPagoConfig({ 
      accessToken: accessToken.trim(),
      options: {
        timeout: 5000
      }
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
 */