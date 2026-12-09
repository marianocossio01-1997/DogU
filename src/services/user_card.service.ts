import axios from "axios";
import prisma from "../database/prismaClient.js";
import { AppError } from "../utils/AppError.js";

const getOrCreateMpCustomer = async (email: string, fullname: string, accessToken: string): Promise<string> => {
    const isSandbox = accessToken.startsWith("TEST-");
    const cleanEmail = isSandbox
        ? `dogu_${email.trim().toLowerCase().replace(/[^a-z0-9]/g, "")}@testuser.com`
        : email.trim().toLowerCase();

    const searchRes = await axios.get("https://api.mercadopago.com/v1/customers/search", {
        params: { email: cleanEmail },
        headers: { Authorization: `Bearer ${accessToken}` },
        timeout: 8000,
    });

    if (searchRes.data?.results?.length > 0) {
        return String(searchRes.data.results[0].id);
    }

    const nameParts = (fullname || "Usuario DogU").trim().split(/\s+/);
    const firstName = nameParts[0] || "Usuario";
    const lastName = nameParts.slice(1).join(" ") || "DogU";

    const createRes = await axios.post(
        "https://api.mercadopago.com/v1/customers",
        {
            email: cleanEmail,
            first_name: firstName,
            last_name: lastName,
        },
        {
            headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json",
            },
            timeout: 8000,
        }
    );

    return String(createRes.data.id);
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
        const accessToken = process.env.MP_ACCESS_TOKEN?.trim();
        if (!accessToken) {
            throw new AppError("MP_ACCESS_TOKEN no está configurado en el servidor.", 500);
        }

        const user = await prisma.user.findUnique({
            where: { id: data.id_user },
        });
        if (!user) {
            throw new AppError("Usuario no encontrado.", 404);
        }

        let permanentCardId = data.card_token;

        try {
            const mpCustomerId = await getOrCreateMpCustomer(user.email, user.fullname, accessToken);
            const mpCardRes = await axios.post(
                `https://api.mercadopago.com/v1/customers/${mpCustomerId}/cards`,
                { token: data.card_token },
                {
                    headers: {
                        Authorization: `Bearer ${accessToken}`,
                        "Content-Type": "application/json",
                    },
                    timeout: 8000,
                }
            );
            if (mpCardRes.data?.id) {
                permanentCardId = String(mpCardRes.data.id);
                console.log(`✅ Tarjeta vinculada a Customer MP (${mpCustomerId}) con card_id permanente: ${permanentCardId}`);
            }
        } catch (mpErr: any) {
            console.error(
                "🚨 Error vinculando tarjeta en Mercado Pago:",
                JSON.stringify(mpErr?.response?.data || mpErr?.message)
            );
            const mpDetail =
                mpErr?.response?.data?.cause?.[0]?.description ||
                mpErr?.response?.data?.message ||
                mpErr.message;
            throw new AppError(`Mercado Pago rechazó la tarjeta: ${mpDetail}`, 400);
        }

        const { id_user, is_default } = data;
        const existingCardsCount = await prisma.userCard.count({
            where: { id_user },
        });
        const shouldBeDefault = existingCardsCount === 0 || is_default === true;

        return await prisma.$transaction(async (tx) => {
            if (shouldBeDefault) {
                await tx.userCard.updateMany({
                    where: { id_user },
                    data: { is_default: false },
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
                    card_token: permanentCardId,
                    is_default: shouldBeDefault,
                },
            });

            return newCard;
        });
    } catch (e: any) {
        if (e instanceof AppError) throw e;
        throw new AppError(`Error al guardar la tarjeta: ${e.message || e}`, 500);
    }
};

export const getCardsByUser = async (id_user: number) => {
    try {
        const cards = await prisma.userCard.findMany({
            where: { id_user },
            orderBy: [
                { is_default: "desc" },
                { created_at: "desc" },
            ],
        });
        return cards;
    } catch (e) {
        throw new AppError(`Error al obtener las tarjetas del usuario: ${e}`, 500);
    }
};

export const setDefaultCard = async (id_card: number, id_user: number) => {
    try {
        const cardExists = await prisma.userCard.findFirst({
            where: { id: id_card, id_user },
        });

        if (!cardExists) {
            throw new AppError("La tarjeta especificada no pertenece al usuario", 404);
        }
        return await prisma.$transaction(async (tx) => {
            await tx.userCard.updateMany({
                where: { id_user },
                data: { is_default: false },
            });
            const updatedCard = await tx.userCard.update({
                where: { id: id_card },
                data: { is_default: true },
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
            where: { id: id_card, id_user },
        });

        if (!card) {
            throw new AppError("Tarjeta no encontrada o no pertenece al usuario", 404);
        }
        return await prisma.$transaction(async (tx) => {
            await tx.userCard.delete({
                where: { id: id_card },
            });

            if (card.is_default) {
                const newestCard = await tx.userCard.findFirst({
                    where: { id_user },
                    orderBy: { created_at: "desc" },
                });

                if (newestCard) {
                    await tx.userCard.update({
                        where: { id: newestCard.id },
                        data: { is_default: true },
                    });
                }
            }
            return { message: "Tarjeta eliminada correctamente" };
        });
    } catch (e) {
        throw new AppError(`Error al eliminar la tarjeta: ${e}`, 500);
    }
};

/* import axios from "axios";
import prisma from "../database/prismaClient.js";
import { AppError } from "../utils/AppError.js";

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
}; */