import axios from 'axios';
import { MercadoPagoConfig, Payment } from 'mercadopago';

interface CardPaymentInput {
  token?: string;
  cardId?: string;
  issuerId?: string;
  paymentMethodId: string;
  transactionAmount: number;
  installments?: number;
  applicationFee?: number;
  payerEmail: string;
  payerFirstName?: string;
  payerLastName?: string;
  payerDni?: string;
  description: string;
  externalReference?: string;
  customerId?: string;
}

const VALID_MP_METHODS = new Set([
  'visa',
  'debvisa',
  'master',
  'debmaster',
  'amex',
  'naranja',
  'cabal',
  'debcabal',
  'maestro',
  'argencard',
]);

const normalizePaymentMethodId = (rawBrand: string): string => {
  const brand = (rawBrand || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  if (brand.includes('debvisa') || (brand.includes('visa') && brand.includes('deb'))) {
    return 'debvisa';
  }
  if (brand.includes('debmaster') || (brand.includes('master') && brand.includes('deb'))) {
    return 'debmaster';
  }
  if (brand.includes('debcabal') || (brand.includes('cabal') && brand.includes('deb'))) {
    return 'debcabal';
  }
  if (brand.includes('visa')) return 'visa';
  if (brand.includes('master')) return 'master';
  if (brand.includes('amex') || brand.includes('american')) return 'amex';
  if (brand.includes('naranja')) return 'naranja';
  if (brand.includes('cabal')) return 'cabal';
  if (brand.includes('maestro')) return 'maestro';
  if (brand.includes('argencard')) return 'argencard';

  return brand;
};

export const createFreshTokenFromCardId = async (cardId: string): Promise<string> => {
  const accessToken = process.env.MP_ACCESS_TOKEN?.trim();
  if (!accessToken) {
    throw new Error('🚨 MP_ACCESS_TOKEN no está configurado en Railway.');
  }
  const response = await axios.post(
    'https://api.mercadopago.com/v1/card_tokens',
    { card_id: cardId },
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
    }
  );
  if (!response.data?.id) {
    throw new Error('No se pudo generar un nuevo card_token desde card_id');
  }
  return response.data.id;
};

export const processCardPayment = async ({
  token,
  cardId,
  issuerId,
  paymentMethodId,
  transactionAmount,
  installments,
  payerEmail,
  payerFirstName,
  payerLastName,
  payerDni,
  description,
  externalReference,
  customerId,
}: CardPaymentInput) => {
  try {
    const accessToken = process.env.MP_ACCESS_TOKEN;
    if (!accessToken || !accessToken.trim().startsWith('APP_USR-')) {
      throw new Error('🚨 MP_ACCESS_TOKEN de producción no está configurado correctamente en Railway.');
    }

    const finalToken = cardId ? await createFreshTokenFromCardId(cardId) : token;
    if (!finalToken) {
      throw new Error('Falta token o cardId para procesar el pago.');
    }

    const client = new MercadoPagoConfig({
      accessToken: accessToken.trim(),
      options: { timeout: 8000 },
    });
    const payment = new Payment(client);

    const mpPaymentMethodId = normalizePaymentMethodId(paymentMethodId);
    console.log('💳 payment_method_id enviado a MP:', mpPaymentMethodId, '| raw:', paymentMethodId);

    const cleanDni = payerDni ? String(payerDni).replace(/\D/g, '') : undefined;

    const bodyData: Record<string, any> = {
      token: finalToken,
      ...(VALID_MP_METHODS.has(mpPaymentMethodId)
        ? { payment_method_id: mpPaymentMethodId }
        : {}),
      transaction_amount: Number(transactionAmount),
      installments: installments ? Number(installments) : 1,
      description,
      statement_descriptor: 'DOGU VIAJES',
      external_reference: externalReference || `DOGU_TRIP_${Date.now()}`,
      payer: {
        email: payerEmail,
        ...(payerFirstName ? { first_name: payerFirstName } : {}),
        ...(payerLastName ? { last_name: payerLastName } : {}),
        ...(customerId ? { id: customerId } : {}),
        ...(cleanDni
          ? {
              identification: {
                type: 'DNI',
                number: cleanDni,
              },
            }
          : {}),
      },
      additional_info: {
        items: [
          {
            id: externalReference || 'DOGU-RIDE',
            title: description || 'Servicio de traslado DogU',
            description: 'Traslado de mascotas y pasajeros en DogU',
            category_id: 'services',
            quantity: 1,
            unit_price: Number(transactionAmount),
          },
        ],
        payer: {
          ...(payerFirstName ? { first_name: payerFirstName } : {}),
          ...(payerLastName ? { last_name: payerLastName } : {}),
        },
      },
    };

    if (issuerId) {
      bodyData.issuer_id = issuerId;
    }

    const response = await payment.create({ body: bodyData });
    return response;
  } catch (error: any) {
    console.error('🚨 Error en API de Mercado Pago:', error?.cause || error?.response?.data || error);
    const detailMessage =
      error?.cause?.[0]?.description ||
      error?.response?.data?.message ||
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
};   */