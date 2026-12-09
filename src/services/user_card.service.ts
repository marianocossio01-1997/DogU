import axios from "axios";
import prisma from "../database/prismaClient.js";
import { AppError } from "../utils/AppError.js";

const resolveMpCustomer = async (email: string, fullname: string, accessToken: string): Promise<string> => {
    const isTest = accessToken.startsWith("TEST-");
    const targetEmail = isTest
    ? `dogu_${email.trim().toLowerCase().replace(/[^a-z0-9]/g, "")}@testuser.com`
    : email.trim().toLowerCase();
    const search = await axios.get("https://api.mercadopago.com/v1/customers/search", {
        params: { email: targetEmail },
        headers: { Authorization: `Bearer ${accessToken}` },
        timeout: 8000
    });
    if (search.data?.results?.length > 0) {
        return String(search.data.results[0].id);
    }
    const parts = (fullname || "Cliente DogU").trim().split(/\s+/);
    const created = await axios.post(
        "https://api.mercadopago.com/v1/customers",
        {
            email: targetEmail,
            first_name: parts[0] || "Cliente",
            last_name: parts.slice(1).join(" ") || "DogU"
        },
        {
            headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json"
            },
            timeout: 8000
        }
    );
    return String(created.data.id);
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
        const accessToken = process.env.MP_ACCESS_TOKEN?.trim();
        let tokenToSave = data.card_token;

        if (accessToken) {
            const user = await prisma.user.findUnique({ where: { id: id_user } });
            if (user) {
                try {
                    const customerId = await resolveMpCustomer(user.email, user.fullname, accessToken);
                    const cardRes = await axios.post(
                        `https://api.mercadopago.com/v1/customers/${customerId}/cards`,
                        { token: data.card_token },
                        {
                            headers: {
                                Authorization: `Bearer ${accessToken}`,
                                "Content-Type": "application/json"
                            },
                            timeout: 8000
                        }
                    );
                    if (cardRes.data?.id) {
                        tokenToSave = `mp:${customerId}:${cardRes.data.id}`;
                        console.log(`✅ Tarjeta vinculada en MP -> ${tokenToSave}`);
                    }
                } catch (mpError: any) {
                    console.error("⚠️ MP no vinculó Customer Card (se guarda token directo):", mpError?.response?.data || mpError?.message);
                }
            }
        }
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
                    card_token: tokenToSave,
                    is_default: shouldBeDefault
                }
            });

            return newCard;
        });
    } catch (e) {
        throw new AppError(`Error al guardar la tarjeta: ${e}`, 500);
    }
};
/* export const createCard = async (data: {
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
}; */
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