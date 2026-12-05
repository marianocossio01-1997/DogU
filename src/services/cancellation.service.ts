import prisma from '../database/prismaClient.js';
import { AppError } from '../utils/AppError.js';
import { refundCardPayment, processCardPayment } from './PaymentService.js';
import type { CancelTripInput } from '../validators/cancellation.validator.js';
import { TransactionType } from '@prisma/client';
import { getIO } from '../sockets/socketHandler.js';

export const cancelTrip = async (data: CancelTripInput) => {
    try {
        const result = await prisma.$transaction(async (tx) => {
            const trip = await tx.clientRequests.findUnique({
                where: { id: data.id_client_request },
                include: { client: true, card: true }
            });
            if (!trip) {
                throw new AppError('El viaje no existe', 404);
            }
            if (trip.status === 'CANCELLED') {
                throw new AppError('El viaje ya ha sido cancelado previamente', 400);
            }
            if (trip.status === 'FINISHED') {
                throw new AppError('No se puede cancelar un viaje que ya ha finalizado', 400);
            }
            const totalFare = trip.fare_assigned ?? trip.fare_offered ?? 0;
            const CANCELLATION_RATE = 0.17; 
            const cancellationFee = Number((totalFare * CANCELLATION_RATE).toFixed(2));
            let newDriverWalletBalance: number | null = null;
            if (data.cancelled_by === 'CLIENT') {
                if (trip.payment_method === 'CARD' && trip.payment_status === 'PAID' && trip.payment_id) {
                    try {
                        console.log(`💳 Reembolsando 100% ($${totalFare}) al cliente y cobrando penalización del 17% ($${cancellationFee})...`);
                        await refundCardPayment(trip.payment_id);
                        if (trip.card) {
                            let mpBrand = trip.card.brand.toLowerCase();
                            if (mpBrand === 'mastercard') mpBrand = 'master';
                            if (mpBrand === 'card') mpBrand = 'visa';

                            await processCardPayment({
                                token: trip.card.card_token,
                                paymentMethodId: mpBrand,
                                transactionAmount: cancellationFee,
                                payerEmail: trip.client.email,
                                description: `Penalización por cancelación de viaje DogU #${trip.id}`
                            });
                        }
                    } catch (refundErr) {
                        console.error(`⚠️ Error al procesar ajuste de cancelación a la tarjeta:`, refundErr);
                    }
                }
            } else if (data.cancelled_by === 'DRIVER') {
                if (trip.payment_method === 'CARD' && trip.payment_status === 'PAID' && trip.payment_id) {
                    try {
                        console.log(`💳 Procesando reembolso total del 100% ($${totalFare}) al cliente...`);
                        await refundCardPayment(trip.payment_id);
                    } catch (refundErr) {
                        console.error(`⚠️ Falló el reembolso total del 100% ($${totalFare}):`, refundErr);
                    }
                }
                if (trip.id_driver_assigned) {
                    const driverWallet = await tx.driverWallet.findUnique({
                        where: { id_driver: trip.id_driver_assigned }
                    });
                    if (driverWallet) {
                        const updatedWallet = await tx.driverWallet.update({
                            where: { id_driver: trip.id_driver_assigned },
                            data: { balance: { decrement: cancellationFee } }
                        });
                        newDriverWalletBalance = updatedWallet.balance;

                        await tx.walletTransaction.create({
                            data: {
                                id_driver_wallet: trip.id_driver_assigned,
                                id_client_request: trip.id,
                                amount: -cancellationFee,
                                type: TransactionType.CANCELLATION_FEE,
                                description: `Penalización por cancelación de viaje #${trip.id} (17%)`
                            }
                        });
                    }
                }
            }
            const updatedTrip = await tx.clientRequests.update({
                where: { id: data.id_client_request },
                data: {
                    status: 'CANCELLED',
                    cancelled_by: data.cancelled_by,
                    cancellation_reason: data.cancellation_reason ?? 'Sin motivo especificado',
                    cancellation_fee: cancellationFee,
                    payment_status: trip.payment_status === 'PAID' ? 'REFUNDED' : trip.payment_status
                }
            });
            return { updatedTrip, cancellationFee, newDriverWalletBalance, idDriverAssigned: trip.id_driver_assigned };
        });
        try {
            const io = getIO();
            const cancelPayload = {
                id_client_request: data.id_client_request,
                id: data.id_client_request,
                status: "CANCELLED",
                cancelled_by: data.cancelled_by,
                cancellation_reason: data.cancellation_reason ?? 'Sin motivo especificado',
                cancellation_fee: result.cancellationFee
            };
            io.emit("client_request_cancelled", cancelPayload);
            io.emit(`new_status_trip/${data.id_client_request}`, cancelPayload);
            if (result.idDriverAssigned && result.newDriverWalletBalance !== null) {
                io.emit(`wallet_updated/${result.idDriverAssigned}`, {
                    id_driver: result.idDriverAssigned,
                    new_balance: result.newDriverWalletBalance
                });
            }
        } catch (socketErr) {
            console.warn("⚠️ No se pudo emitir evento por Socket tras cancelación:", socketErr);
        }
        return result.updatedTrip;
    } catch (e: any) {
        if (e instanceof AppError) throw e;
        throw new AppError(`Error al cancelar el viaje: ${e.message || e}`, 500);
    }
};



/* import prisma from '../database/prismaClient.js';
import { AppError } from '../utils/AppError.js';
import { refundCardPayment } from './PaymentService.js';
import type { CancelTripInput } from '../validators/cancellation.validator.js';
import { TransactionType } from '@prisma/client';
import { getIO } from '../sockets/socketHandler.js';

export const cancelTrip = async (data: CancelTripInput) => {
    try {
        const result = await prisma.$transaction(async (tx) => {
            const trip = await tx.clientRequests.findUnique({
                where: { id: data.id_client_request },
                include: { client: true }
            });
            if (!trip) {
                throw new AppError('El viaje no existe', 404);
            }
            if (trip.status === 'CANCELLED') {
                throw new AppError('El viaje ya ha sido cancelado previamente', 400);
            }
            if (trip.status === 'FINISHED') {
                throw new AppError('No se puede cancelar un viaje que ya ha finalizado', 400);
            }
            const totalFare = trip.fare_assigned ?? trip.fare_offered ?? 0;
            const CANCELLATION_RATE = 0.17; 
            const cancellationFee = Number((totalFare * CANCELLATION_RATE).toFixed(2));
            let newDriverWalletBalance: number | null = null;
            if (data.cancelled_by === 'CLIENT') {
                const refundAmount = Number((totalFare - cancellationFee).toFixed(2));
                if (trip.payment_method === 'CARD' && trip.payment_status === 'PAID' && trip.payment_id) {
                    try {
                        console.log(`💳 Procesando reembolso parcial del 83% ($${refundAmount}) al cliente por pago #${trip.payment_id}...`);
                        await refundCardPayment(trip.payment_id, refundAmount);
                    } catch (refundErr) {
                        console.error(`⚠️ Falló el reembolso parcial del 83% ($${refundAmount}):`, refundErr);
                    }
                }
            } else if (data.cancelled_by === 'DRIVER') {
                if (trip.payment_method === 'CARD' && trip.payment_status === 'PAID' && trip.payment_id) {
                    try {
                        console.log(`💳 Procesando reembolso total del 100% ($${totalFare}) al cliente por pago #${trip.payment_id}...`);
                        await refundCardPayment(trip.payment_id);
                    } catch (refundErr) {
                        console.error(`⚠️ Falló el reembolso total del 100% ($${totalFare}):`, refundErr);
                    }
                }
                if (trip.id_driver_assigned) {
                    const driverWallet = await tx.driverWallet.findUnique({
                        where: { id_driver: trip.id_driver_assigned }
                    });
                    if (driverWallet) {
                        const updatedWallet = await tx.driverWallet.update({
                            where: { id_driver: trip.id_driver_assigned },
                            data: { balance: { decrement: cancellationFee } }
                        });
                        newDriverWalletBalance = updatedWallet.balance;

                        await tx.walletTransaction.create({
                            data: {
                                id_driver_wallet: trip.id_driver_assigned,
                                id_client_request: trip.id,
                                amount: -cancellationFee,
                                type: TransactionType.CANCELLATION_FEE,
                                description: `Penalización por cancelación de viaje #${trip.id} (17%)`
                            }
                        });
                    }
                }
            }
            const updatedTrip = await tx.clientRequests.update({
                where: { id: data.id_client_request },
                data: {
                    status: 'CANCELLED',
                    cancelled_by: data.cancelled_by,
                    cancellation_reason: data.cancellation_reason ?? 'Sin motivo especificado',
                    cancellation_fee: cancellationFee,
                    payment_status: trip.payment_status === 'PAID' ? 'REFUNDED' : trip.payment_status
                }
            });
            return { updatedTrip, cancellationFee, newDriverWalletBalance, idDriverAssigned: trip.id_driver_assigned };
        });
        try {
            const io = getIO();
            const cancelPayload = {
                id_client_request: data.id_client_request,
                id: data.id_client_request,
                status: "CANCELLED",
                cancelled_by: data.cancelled_by,
                cancellation_reason: data.cancellation_reason ?? 'Sin motivo especificado',
                cancellation_fee: result.cancellationFee
            };
            io.emit("client_request_cancelled", cancelPayload);
            io.emit(`new_status_trip/${data.id_client_request}`, cancelPayload);

            if (result.idDriverAssigned && result.newDriverWalletBalance !== null) {
                io.emit(`wallet_updated/${result.idDriverAssigned}`, {
                    id_driver: result.idDriverAssigned,
                    new_balance: result.newDriverWalletBalance
                });
            }
        } catch (socketErr) {
            console.warn("⚠️ No se pudo emitir evento por Socket tras cancelación:", socketErr);
        }

        return result.updatedTrip;
    } catch (e: any) {
        if (e instanceof AppError) throw e;
        throw new AppError(`Error al cancelar el viaje: ${e.message || e}`, 500);
    }
}; */



/* import prisma from '../database/prismaClient.js';
import { AppError } from '../utils/AppError.js';
import { processCardPayment } from './PaymentService.js';
import type { CancelTripInput } from '../validators/cancellation.validator.js';

export const cancelTrip = async (data: CancelTripInput) => {
    try {
        return await prisma.$transaction(async (tx) => {
            const trip = await tx.clientRequests.findUnique({
                where: { id: data.id_client_request },
                include: { client: true }
            });
            if (!trip) {
                throw new AppError('El viaje no existe', 404);
            }
            if (trip.status === 'CANCELLED') {
                throw new AppError('El viaje ya ha sido cancelado previamente', 400);
            }
            if (trip.status === 'FINISHED') {
                throw new AppError('No se puede cancelar un viaje que ya ha finalizado', 400);
            }
            const fareToCalculate = trip.fare_assigned ?? trip.fare_offered ?? 0;
            const CANCELLATION_RATE = 0.17; 
            const cancellationFee = Number((fareToCalculate * CANCELLATION_RATE).toFixed(2));
            if (data.cancelled_by === 'CLIENT' && trip.payment_method === 'CARD' && trip.id_card) {
                const userCard = await tx.userCard.findUnique({
                    where: { id: trip.id_card }
                });
                if (userCard) {
                    try {
                        await processCardPayment({
                            token: userCard.card_token,
                            paymentMethodId: userCard.brand.toLowerCase(),
                            transactionAmount: cancellationFee,
                            applicationFee: cancellationFee, 
                            payerEmail: trip.client.email,
                            description: `Cargo por cancelación de viaje DogU #${trip.id}`
                        });
                    } catch (paymentErr) {
                        console.error("⚠️ No se pudo cobrar la tarifa de cancelación a la tarjeta del cliente:", paymentErr);
                    }
                }
            }
            const updatedTrip = await tx.clientRequests.update({
                where: { id: data.id_client_request },
                data: {
                    status: 'CANCELLED',
                    cancelled_by: data.cancelled_by,
                    cancellation_reason: data.cancellation_reason ?? 'Sin motivo especificado',
                    cancellation_fee: cancellationFee
                }
            });
            if (trip.id_driver_assigned) {
                const driverWallet = await tx.driverWallet.findUnique({
                    where: { id_driver: trip.id_driver_assigned }
                });
                if (driverWallet) {
                    if (data.cancelled_by === 'CLIENT') {
                        await tx.driverWallet.update({
                            where: { id_driver: trip.id_driver_assigned },
                            data: { balance: { increment: cancellationFee } }
                        });
                        await tx.walletTransaction.create({
                            data: {
                                id_driver_wallet: trip.id_driver_assigned,
                                id_client_request: trip.id,
                                amount: cancellationFee,
                                type: 'CANCELLATION_FEE',
                                description: `Compensación por cancelación de cliente (17% del viaje #${trip.id})`
                            }
                        });
                    } else if (data.cancelled_by === 'DRIVER') {
                        await tx.driverWallet.update({
                            where: { id_driver: trip.id_driver_assigned },
                            data: { balance: { decrement: cancellationFee } }
                        });
                        await tx.walletTransaction.create({
                            data: {
                                id_driver_wallet: trip.id_driver_assigned,
                                id_client_request: trip.id,
                                amount: -cancellationFee,
                                type: 'CANCELLATION_FEE',
                                description: `Penalización por cancelación de viaje #${trip.id} (17%)`
                            }
                        });
                    }
                }
            }
            return updatedTrip;
        });
    } catch (e: any) {
        if (e instanceof AppError) throw e;
        throw new AppError(`Error al cancelar el viaje: ${e.message || e}`, 500);
    }
};  */