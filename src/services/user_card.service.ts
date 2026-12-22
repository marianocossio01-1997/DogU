import axios from 'axios';
import prisma from '../database/prismaClient.js';
import { AppError } from '../utils/AppError.js';

const getOrCreateMpCustomer = async (userId: number, email: string, existingCustomerId?: string | null): Promise<string> => {
    if (existingCustomerId) return existingCustomerId;
    const accessToken = process.env.MP_ACCESS_TOKEN?.trim();
    if (!accessToken || !accessToken.startsWith('APP_USR-')) {
        throw new AppError('MP_ACCESS_TOKEN no configurado correctamente en el servidor', 500);
    }
    const headers = {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
    };
    const searchRes = await axios.get('https://api.mercadopago.com/v1/customers/search', {
        params: { email },
        headers,
    });
    let customerId: string | undefined = searchRes.data?.results?.[0]?.id;
    if (!customerId) {
        const createRes = await axios.post(
            'https://api.mercadopago.com/v1/customers',
            { email },
            { headers }
        );
        customerId = createRes.data?.id;
    }
    if (!customerId) {
        throw new AppError('No se pudo obtener o crear el cliente en Mercado Pago', 500);
    }
    await prisma.user.update({
        where: { id: userId },
        data: { customer_id_mp: customerId },
    });
    return customerId;
};
const saveCardInMercadoPago = async (customerId: string, cardToken: string): Promise<string> => {
    const accessToken = process.env.MP_ACCESS_TOKEN?.trim();
    if (!accessToken) {
        throw new AppError('MP_ACCESS_TOKEN no configurado', 500);
    }
    const response = await axios.post(
        `https://api.mercadopago.com/v1/customers/${customerId}/cards`,
        { token: cardToken },
        {
            headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
            },
        }
    );
    const mpCardId: string | undefined = response.data?.id;
    if (!mpCardId) {
        throw new AppError('Mercado Pago no devolvió el ID de la tarjeta guardada', 500);
    }
    return mpCardId;
};
export const createCard = async (data: {
    id_user: number;
    card_holder_name: string;
    last_4: string;
    brand: string;
    expiration_month: number;
    expiration_year: number;
    card_token: string;
    is_default?: boolean;
}) => {
    try {
        const { id_user, is_default } = data;
        const user = await prisma.user.findUnique({ where: { id: id_user } });
        if (!user) {
            throw new AppError('Usuario no encontrado', 404);
        }
        const customerId = await getOrCreateMpCustomer(user.id, user.email, user.customer_id_mp);
        const mpCardId = await saveCardInMercadoPago(customerId, data.card_token);
        const existingCardsCount = await prisma.userCard.count({
            where: { id_user }
        });
        const shouldBeDefault = existingCardsCount === 0 || is_default === true;
        return await prisma.$transaction(async (tx) => {
            if (shouldBeDefault) {
                await tx.userCard.updateMany({
                    where: { id_user },
                    data: { is_default: false }
                });
            }
            const newCard = await tx.userCard.create({
                data: {
                    id_user: data.id_user,
                    card_holder_name: data.card_holder_name,
                    last_4: data.last_4,
                    brand: data.brand.toUpperCase(),
                    expiration_month: data.expiration_month,
                    expiration_year: data.expiration_year,
                    card_token: data.card_token,
                    mp_card_id: mpCardId,
                    is_default: shouldBeDefault
                } as any
            });
            return newCard;
        });
    } catch (e: any) {
        if (e instanceof AppError) throw e;
        console.error('🚨 Error guardando tarjeta en MP:', e?.response?.data || e?.message);
        throw new AppError(`Error al guardar la tarjeta: ${e?.response?.data?.message || e?.message || e}`, 500);
    }
};
export const getCardsByUser = async (id_user: number) => {
    try {
        const cards = await prisma.userCard.findMany({
            where: { id_user },
            orderBy: [
                { is_default: 'desc' },
                { created_at: 'desc' }
            ]
        });
        return cards;
    } catch (e) {
        throw new AppError(`Error al obtener las tarjetas del usuario: ${e}`, 500);
    }
};
export const setDefaultCard = async (id_card: number, id_user: number) => {
    try {
        const cardExists = await prisma.userCard.findFirst({
            where: { id: id_card, id_user }
        });

        if (!cardExists) {
            throw new AppError('La tarjeta especificada no pertenece al usuario', 404);
        }
        return await prisma.$transaction(async (tx) => {
            await tx.userCard.updateMany({
                where: { id_user },
                data: { is_default: false }
            });
            const updatedCard = await tx.userCard.update({
                where: { id: id_card },
                data: { is_default: true }
            });

            return updatedCard;
        });
    } catch (e) {
        throw new AppError(`Error al establecer la tarjeta predeterminada: ${e}`, 500);
    }
};
export const deleteCard = async (id_card: number, id_user: number) => {
    try {
        const card = await prisma.userCard.findFirst({
            where: { id: id_card, id_user }
        });
        if (!card) {
            throw new AppError('Tarjeta no encontrada o no pertenece al usuario', 404);
        }
        return await prisma.$transaction(async (tx) => {
            await tx.userCard.delete({
                where: { id: id_card }
            });
            if (card.is_default) {
                const newestCard = await tx.userCard.findFirst({
                    where: { id_user },
                    orderBy: { created_at: 'desc' }
                });
                if (newestCard) {
                    await tx.userCard.update({
                        where: { id: newestCard.id },
                        data: { is_default: true }
                    });
                }
            }
            return { message: "Tarjeta eliminada correctamente" };
        });
    } catch (e) {
        throw new AppError(`Error al eliminar la tarjeta: ${e}`, 500);
    }
};

/* import prisma from '../database/prismaClient.js';
import { AppError } from '../utils/AppError.js';

export const createCard = async (data: {
    id_user: number;
    card_holder_name: string;
    last_4: string;
    brand: string;
    expiration_month: number;
    expiration_year: number;
    card_token: string;
    is_default?: boolean;
}) => {
    try {
        const { id_user, is_default } = data;
        const existingCardsCount = await prisma.userCard.count({
            where: { id_user }
        });
        const shouldBeDefault = existingCardsCount === 0 || is_default === true;
        return await prisma.$transaction(async (tx) => {
            if (shouldBeDefault) {
                await tx.userCard.updateMany({
                    where: { id_user },
                    data: { is_default: false }
                });
            }
            const newCard = await tx.userCard.create({
                data: {
                    id_user: data.id_user,
                    card_holder_name: data.card_holder_name,
                    last_4: data.last_4,
                    brand: data.brand.toUpperCase(),
                    expiration_month: data.expiration_month,
                    expiration_year: data.expiration_year,
                    card_token: data.card_token,
                    is_default: shouldBeDefault
                }
            });
            return newCard;
        });
    } catch (e) {
        throw new AppError(`Error al guardar la tarjeta: ${e}`, 500);
    }
};
export const getCardsByUser = async (id_user: number) => {
    try {
        const cards = await prisma.userCard.findMany({
            where: { id_user },
            orderBy: [
                { is_default: 'desc' },
                { created_at: 'desc' }
            ]
        });
        return cards;
    } catch (e) {
        throw new AppError(`Error al obtener las tarjetas del usuario: ${e}`, 500);
    }
};
export const setDefaultCard = async (id_card: number, id_user: number) => {
    try {
        const cardExists = await prisma.userCard.findFirst({
            where: { id: id_card, id_user }
        });

        if (!cardExists) {
            throw new AppError('La tarjeta especificada no pertenece al usuario', 404);
        }
        return await prisma.$transaction(async (tx) => {
            await tx.userCard.updateMany({
                where: { id_user },
                data: { is_default: false }
            });
            const updatedCard = await tx.userCard.update({
                where: { id: id_card },
                data: { is_default: true }
            });

            return updatedCard;
        });
    } catch (e) {
        throw new AppError(`Error al establecer la tarjeta predeterminada: ${e}`, 500);
    }
};
export const deleteCard = async (id_card: number, id_user: number) => {
    try {
        const card = await prisma.userCard.findFirst({
            where: { id: id_card, id_user }
        });

        if (!card) {
            throw new AppError('Tarjeta no encontrada o no pertenece al usuario', 404);
        }
        return await prisma.$transaction(async (tx) => {
            await tx.userCard.delete({
                where: { id: id_card }
            });

            if (card.is_default) {
                const newestCard = await tx.userCard.findFirst({
                    where: { id_user },
                    orderBy: { created_at: 'desc' }
                });
                if (newestCard) {
                    await tx.userCard.update({
                        where: { id: newestCard.id },
                        data: { is_default: true }
                    });
                }
            }
            return { message: "Tarjeta eliminada correctamente" };
        });
    } catch (e) {
        throw new AppError(`Error al eliminar la tarjeta: ${e}`, 500);
    }
};    */