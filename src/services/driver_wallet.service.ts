import { PaymentMethod, TransactionType, WithdrawalStatus } from '@prisma/client';
import prisma from '../database/prismaClient.js';
import { AppError } from '../utils/AppError.js';
import { getIO } from '../sockets/socketHandler.js';
import axios from 'axios';

export const getOrCreateWallet = async (id_driver: number) => {
    try {
        if (!id_driver || isNaN(id_driver) || id_driver <= 0) {
            throw new AppError('El id_driver proporcionado no es válido.', 400);
        }
        let wallet = await prisma.driverWallet.findUnique({
            where: { id_driver },
            include: {
                transactions: {
                    orderBy: { created_at: 'desc' },
                    take: 20
                }
            }
        });
        if (!wallet) {
            console.log(`✨ Creando nueva billetera ($0.0) para el conductor ID: ${id_driver}`);
            wallet = await prisma.driverWallet.create({
                data: {
                    id_driver,
                    balance: 0.0
                },
                include: {
                    transactions: true
                }
            });
        }
        console.log(`💰 [DRIVER WALLET SERVICE] Balance devuelto para driver ${wallet.id_driver}: ${wallet.balance}`);
        return wallet;
    } catch (e: any) {
        if (e instanceof AppError) throw e;
        throw new AppError(`Error al obtener o crear la billetera del conductor: ${e.message || e}`, 500);
    }
};
export const updateBankDetails = async (
    id_driver: number,
    data: {
        bank_name?: string;
        cbu_cvu?: string;
        alias?: string;
        account_holder_name?: string;
        tax_id?: string;
    }
) => {
    try {
        const wallet = await getOrCreateWallet(id_driver);
        return await prisma.driverWallet.update({
            where: { id_driver: wallet.id_driver },
            data: {
                ...(data.bank_name !== undefined ? { bank_name: data.bank_name } : {}),
                ...(data.cbu_cvu !== undefined ? { cbu_cvu: data.cbu_cvu } : {}),
                ...(data.alias !== undefined ? { alias: data.alias } : {}),
                ...(data.account_holder_name !== undefined ? { account_holder_name: data.account_holder_name } : {}),
                ...(data.tax_id !== undefined ? { tax_id: data.tax_id } : {}),
            }
        });
    } catch (e: any) {
        if (e instanceof AppError) throw e;
        throw new AppError(`Error al guardar los datos bancarios: ${e.message || e}`, 500);
    }
};
export const getTransactions = async (id_driver: number) => {
    try {
        const wallet = await getOrCreateWallet(id_driver);
        const transactions = await prisma.walletTransaction.findMany({
            where: { id_driver_wallet: wallet.id_driver },
            orderBy: { created_at: 'desc' },
            include: {
                client_request: {
                    select: {
                        pickup_description: true,
                        destination_description: true,
                        created_at: true
                    }
                }
            }
        });
        return transactions;
    } catch (e: any) {
        if (e instanceof AppError) throw e;
        throw new AppError(`Error al obtener el historial de transacciones: ${e.message || e}`, 500);
    }
};
export const processTripPayment = async (data: {
    id_client_request: number;
    id_driver: number;
    total_fare: number;
    payment_method: PaymentMethod;
}) => {
    try {
        const { id_client_request, id_driver, total_fare, payment_method } = data;
        const commissionRate = 0.27;
        const platformFee = total_fare * commissionRate;
        const driverEarnings = total_fare * (1 - commissionRate);
        const wallet = await getOrCreateWallet(id_driver);
        const targetDriverId = wallet.id_driver;
        const result = await prisma.$transaction(async (tx) => {
            const existingTx = await tx.walletTransaction.findFirst({
                where: { id_client_request }
            });
            if (existingTx) {
                console.log(`⚠️ El viaje #${id_client_request} ya fue procesado previamente.`);
                const currentWallet = await tx.driverWallet.findUnique({
                    where: { id_driver: targetDriverId }
                });
                return {
                    wallet: currentWallet,
                    transaction: existingTx,
                    platform_fee: platformFee,
                    driver_earnings: driverEarnings
                };
            }
            let amountTransaction = 0;
            let type: TransactionType;
            let description = '';
            if (payment_method === PaymentMethod.CASH) {
                amountTransaction = -platformFee;
                type = TransactionType.TRIP_COMMISSION_DEBIT;
                description = `Comisión del 27% por viaje #${id_client_request} (Efectivo)`;
            } else {
                amountTransaction = driverEarnings;
                type = TransactionType.TRIP_EARNING_CREDIT;
                description = `Acreditación del 73% por viaje #${id_client_request} (Pago digital)`;
            }
            await tx.clientRequests.update({
                where: { id: id_client_request },
                data: {
                    platform_fee: platformFee,
                    driver_earnings: driverEarnings,
                    payment_method: payment_method,
                    payment_status: payment_method === PaymentMethod.CARD ? 'PAID' : 'PENDING'
                }
            });
            const updatedWallet = await tx.driverWallet.update({
                where: { id_driver: targetDriverId },
                data: {
                    balance: {
                        increment: amountTransaction
                    }
                }
            });
            const newTransaction = await tx.walletTransaction.create({
                data: {
                    id_driver_wallet: targetDriverId,
                    id_client_request: id_client_request,
                    amount: amountTransaction,
                    type: type,
                    description: description
                }
            });
            return {
                wallet: updatedWallet,
                transaction: newTransaction,
                platform_fee: platformFee,
                driver_earnings: driverEarnings
            };
        });
        if (result.wallet) {
            try {
                getIO().emit(`wallet_updated/${targetDriverId}`, {
                    id_driver: targetDriverId,
                    new_balance: Number(result.wallet.balance)
                });
                console.log(`📡 [SOCKET] Saldo emitido a 'wallet_updated/${targetDriverId}': $${result.wallet.balance}`);
            } catch (socketErr) {
                console.warn("⚠️ No se pudo emitir por socket:", socketErr);
            }
        }
        return result;
    } catch (e: any) {
        if (e instanceof AppError) throw e;
        throw new AppError(`Error al procesar el pago del viaje en la billetera: ${e.message || e}`, 500);
    }
};
export const requestWithdrawal = async (data: {
    id_driver: number;
    amount: number;
    id_card?: number;
    notes?: string;
}) => {
    try {
        const { id_driver, amount, notes, id_card } = data;
        const wallet = await getOrCreateWallet(id_driver);
        const targetDriverId = wallet.id_driver;
        const cleanAmount = Number(Number(amount).toFixed(2));
        const currentBalance = Number(Number(wallet.balance).toFixed(2));
        if (cleanAmount <= 0) {
            throw new AppError('El monto a retirar debe ser mayor a $0.', 400);
        }
        if (currentBalance + 0.01 < cleanAmount) {
            throw new AppError('Saldo insuficiente para realizar el retiro.', 400);
        }
        const safeWithdrawAmount = cleanAmount > currentBalance ? currentBalance : cleanAmount;
        let selectedCard = null;
        if (id_card) {
            selectedCard = await prisma.userCard.findUnique({
                where: { id: Number(id_card) }
            });
        }
        if (!selectedCard && !wallet.cbu_cvu && !wallet.alias) {
            selectedCard = await prisma.userCard.findFirst({
                where: { id_user: targetDriverId, is_default: true }
            }) || await prisma.userCard.findFirst({
                where: { id_user: targetDriverId }
            });
        }
        const targetCbuCvu = wallet.cbu_cvu?.trim() || '';
        const targetAlias = wallet.alias?.trim() || '';
        const targetAccount = targetCbuCvu || targetAlias;
        if (!targetAccount && !selectedCard) {
            throw new AppError('Debés configurar tu CBU, CVU o Alias antes de retirar ganancias.', 400);
        }
        const destinationLabel = targetAccount
        ? (targetCbuCvu ? `CVU/CBU ${targetCbuCvu}` : `Alias ${targetAlias}`)
        : `${selectedCard!.brand.toUpperCase()} •••• ${selectedCard!.last_4}`;
        let mpTransferId = `RET_${Date.now()}`;
        const payoutsEnabled = process.env.MP_PAYOUTS_ENABLED === 'true';
        if (payoutsEnabled) {
            if (!targetAccount) {
                throw new AppError(
                    'Para transferir dinero real por Mercado Pago, el conductor debe tener un CVU, CBU o Alias asociado.',
                    400
                );
            }
            const cleanCuil = (wallet.tax_id || '').replace(/\D/g, '');
            if (cleanCuil.length !== 11) {
                throw new AppError(
                    'El conductor debe tener un CUIL/CUIT válido de 11 dígitos asociado para recibir transferencias.',
                    400
                );
            }
            const mpAccessToken = process.env.MP_ACCESS_TOKEN;
            if (!mpAccessToken) {
                throw new AppError('Error de configuración en el servidor (MP_ACCESS_TOKEN no definido).', 500);
            }
            try {
                const idempotencyKey = `withdrawal_${targetDriverId}_${Date.now()}`;
                const transferResponse = await axios.post(
                    'https://api.mercadopago.com/v1/transaction-intent/process',
                    {
                        external_reference: idempotencyKey,
                        point_of_interaction: {
                            type: 'API'
                        },
                        transaction: {
                            from: {
                                accounts: [
                                    {
                                        amount: safeWithdrawAmount
                                    }
                                ]
                            },
                            to: {
                                accounts: [
                                    {
                                        type: targetCbuCvu ? 'CBU' : 'ALIAS',
                                        value: targetAccount,
                                        owner: {
                                            identification: {
                                                type: 'CUIL',
                                                number: cleanCuil
                                            }
                                        }
                                    }
                                ]
                            },
                            total_amount: safeWithdrawAmount
                        }
                    },
                    {
                        headers: {
                            'Authorization': `Bearer ${mpAccessToken.trim()}`,
                            'Content-Type': 'application/json',
                            'X-Idempotency-Key': idempotencyKey
                        }
                    }
                );
                if (transferResponse.data?.id) {
                    mpTransferId = transferResponse.data.id.toString();
                }
            } catch (mpError: any) {
                console.error("🚨 Error ejecutando la transferencia en Mercado Pago:", mpError?.response?.data || mpError?.message);
                const mpMsg = mpError?.response?.data?.message || mpError?.response?.data?.error || 'Revisá tus credenciales de Mercado Pago y los datos bancarios.';
                throw new AppError(`No se pudo procesar la transferencia en Mercado Pago: ${mpMsg}`, 400);
            }
        }
        const newCalculatedBalance = Number((currentBalance - safeWithdrawAmount).toFixed(2));
        const result = await prisma.$transaction(async (tx) => {
            const updatedWallet = await tx.driverWallet.update({
                where: { id_driver: targetDriverId },
                data: {
                    balance: newCalculatedBalance
                }
            });
            const withdrawal = await tx.withdrawalRequest.create({
                data: {
                    id_driver_wallet: targetDriverId,
                    id_card: selectedCard?.id ?? id_card ?? null,
                    amount: safeWithdrawAmount,
                    notes: notes
                    ? `${notes} | Destino: ${destinationLabel} (Ref: ${mpTransferId})`
                    : `Retiro a ${destinationLabel} (Ref: ${mpTransferId})`,
                    status: (payoutsEnabled && targetAccount) ? WithdrawalStatus.APPROVED : WithdrawalStatus.PENDING
                }
            });
            const transaction = await tx.walletTransaction.create({
                data: {
                    id_driver_wallet: targetDriverId,
                    amount: -safeWithdrawAmount,
                    type: TransactionType.WITHDRAWAL,
                    description: `Retiro a ${destinationLabel} ($${safeWithdrawAmount.toFixed(2)})`
                }
            });
            return {
                new_balance: updatedWallet.balance,
                withdrawal,
                transaction
            };
        });
        try {
            getIO().emit(`wallet_updated/${targetDriverId}`, {
                id_driver: targetDriverId,
                new_balance: Number(result.new_balance)
            });
        } catch (socketErr) {
            console.warn("⚠️ No se pudo emitir evento por Socket:", socketErr);
        }
        return result;
    } catch (e: any) {
        if (e instanceof AppError) throw e;
        throw new AppError(`Error al procesar el retiro: ${e.message || e}`, 500);
    }
};
export const getWithdrawalHistory = async (id_driver: number) => {
    try {
        const wallet = await getOrCreateWallet(id_driver);
        return await prisma.withdrawalRequest.findMany({
            where: { id_driver_wallet: wallet.id_driver },
            orderBy: { created_at: 'desc' }
        });
    } catch (e: any) {
        if (e instanceof AppError) throw e;
        throw new AppError(`Error al obtener el historial de retiros: ${e.message || e}`, 500);
    }
};
export const addTransaction = async (data: {
    id_driver: number;
    id_client_request?: number;
    amount: number;
    type: TransactionType;
    description: string;
}) => {
    try {
        const { id_driver, id_client_request, amount, type, description } = data;
        const wallet = await getOrCreateWallet(id_driver);
        const targetDriverId = wallet.id_driver;
        const result = await prisma.$transaction(async (tx) => {
            const updatedWallet = await tx.driverWallet.update({
                where: { id_driver: targetDriverId },
                data: {
                    balance: {
                        increment: amount
                    }
                }
            });
            const newTransaction = await tx.walletTransaction.create({
                data: {
                    id_driver_wallet: targetDriverId,
                    id_client_request: id_client_request ?? null,
                    amount,
                    type,
                    description
                }
            });
            return { wallet: updatedWallet, transaction: newTransaction };
        });
        if (result.wallet) {
            try {
                getIO().emit(`wallet_updated/${targetDriverId}`, {
                    id_driver: targetDriverId,
                    new_balance: Number(result.wallet.balance)
                });
                console.log(`📡 [SOCKET] Transacción emitida a 'wallet_updated/${targetDriverId}': $${result.wallet.balance}`);
            } catch (socketErr) {
                console.warn("⚠️ No se pudo emitir por socket:", socketErr);
            }
        }
        return result;
    } catch (e: any) {
        if (e instanceof AppError) throw e;
        throw new AppError(`Error al agregar la transacción: ${e.message || e}`, 500);
    }
};

/* import { PaymentMethod, TransactionType, WithdrawalStatus } from '@prisma/client';
import prisma from '../database/prismaClient.js';
import { AppError } from '../utils/AppError.js';
import { getIO } from '../sockets/socketHandler.js';
import axios from 'axios';

export const getOrCreateWallet = async (id_driver: number) => {
    try {
        if (!id_driver || isNaN(id_driver) || id_driver <= 0) {
            throw new AppError('El id_driver proporcionado no es válido.', 400);
        }
        let wallet = await prisma.driverWallet.findUnique({
            where: { id_driver },
            include: {
                transactions: {
                    orderBy: { created_at: 'desc' },
                    take: 20
                }
            }
        });
        if (!wallet) {
            console.log(`✨ Creando nueva billetera ($0.0) para el conductor ID: ${id_driver}`);
            wallet = await prisma.driverWallet.create({
                data: {
                    id_driver,
                    balance: 0.0
                },
                include: {
                    transactions: true
                }
            });
        }
        console.log(`💰 [DRIVER WALLET SERVICE] Balance devuelto para driver ${wallet.id_driver}: ${wallet.balance}`);
        return wallet;
    } catch (e: any) {
        if (e instanceof AppError) throw e;
        throw new AppError(`Error al obtener o crear la billetera del conductor: ${e.message || e}`, 500);
    }
};
export const updateBankDetails = async (
    id_driver: number,
    data: {
        bank_name?: string;
        cbu_cvu?: string;
        alias?: string;
        account_holder_name?: string;
        tax_id?: string;
    }
) => {
    try {
        const wallet = await getOrCreateWallet(id_driver);
        return await prisma.driverWallet.update({
            where: { id_driver: wallet.id_driver },
            data: {
                ...(data.bank_name !== undefined ? { bank_name: data.bank_name } : {}),
                ...(data.cbu_cvu !== undefined ? { cbu_cvu: data.cbu_cvu } : {}),
                ...(data.alias !== undefined ? { alias: data.alias } : {}),
                ...(data.account_holder_name !== undefined ? { account_holder_name: data.account_holder_name } : {}),
                ...(data.tax_id !== undefined ? { tax_id: data.tax_id } : {}),
            }
        });
    } catch (e: any) {
        if (e instanceof AppError) throw e;
        throw new AppError(`Error al guardar los datos bancarios: ${e.message || e}`, 500);
    }
};
export const getTransactions = async (id_driver: number) => {
    try {
        const wallet = await getOrCreateWallet(id_driver);
        const transactions = await prisma.walletTransaction.findMany({
            where: { id_driver_wallet: wallet.id_driver },
            orderBy: { created_at: 'desc' },
            include: {
                client_request: {
                    select: {
                        pickup_description: true,
                        destination_description: true,
                        created_at: true
                    }
                }
            }
        });
        return transactions;
    } catch (e: any) {
        if (e instanceof AppError) throw e;
        throw new AppError(`Error al obtener el historial de transacciones: ${e.message || e}`, 500);
    }
};
export const processTripPayment = async (data: {
    id_client_request: number;
    id_driver: number;
    total_fare: number;
    payment_method: PaymentMethod;
}) => {
    try {
        const { id_client_request, id_driver, total_fare, payment_method } = data;
        const commissionRate = 0.27;
        const platformFee = total_fare * commissionRate;
        const driverEarnings = total_fare * (1 - commissionRate);
        const wallet = await getOrCreateWallet(id_driver);
        const targetDriverId = wallet.id_driver;
        const result = await prisma.$transaction(async (tx) => {
            const existingTx = await tx.walletTransaction.findFirst({
                where: { id_client_request }
            });
            if (existingTx) {
                console.log(`⚠️ El viaje #${id_client_request} ya fue procesado previamente.`);
                const currentWallet = await tx.driverWallet.findUnique({
                    where: { id_driver: targetDriverId }
                });
                return {
                    wallet: currentWallet,
                    transaction: existingTx,
                    platform_fee: platformFee,
                    driver_earnings: driverEarnings
                };
            }
            let amountTransaction = 0;
            let type: TransactionType;
            let description = '';
            if (payment_method === PaymentMethod.CASH) {
                amountTransaction = -platformFee;
                type = TransactionType.TRIP_COMMISSION_DEBIT;
                description = `Comisión del 27% por viaje #${id_client_request} (Efectivo)`;
            } else {
                amountTransaction = driverEarnings;
                type = TransactionType.TRIP_EARNING_CREDIT;
                description = `Acreditación del 73% por viaje #${id_client_request} (Pago digital)`;
            }
            await tx.clientRequests.update({
                where: { id: id_client_request },
                data: {
                    platform_fee: platformFee,
                    driver_earnings: driverEarnings,
                    payment_method: payment_method,
                    payment_status: payment_method === PaymentMethod.CARD ? 'PAID' : 'PENDING'
                }
            });
            const updatedWallet = await tx.driverWallet.update({
                where: { id_driver: targetDriverId },
                data: {
                    balance: {
                        increment: amountTransaction
                    }
                }
            });
            const newTransaction = await tx.walletTransaction.create({
                data: {
                    id_driver_wallet: targetDriverId,
                    id_client_request: id_client_request,
                    amount: amountTransaction,
                    type: type,
                    description: description
                }
            });
            return {
                wallet: updatedWallet,
                transaction: newTransaction,
                platform_fee: platformFee,
                driver_earnings: driverEarnings
            };
        });
        if (result.wallet) {
            try {
                getIO().emit(`wallet_updated/${targetDriverId}`, {
                    id_driver: targetDriverId,
                    new_balance: Number(result.wallet.balance)
                });
                console.log(`📡 [SOCKET] Saldo emitido a 'wallet_updated/${targetDriverId}': $${result.wallet.balance}`);
            } catch (socketErr) {
                console.warn("⚠️ No se pudo emitir por socket:", socketErr);
            }
        }
        return result;
    } catch (e: any) {
        if (e instanceof AppError) throw e;
        throw new AppError(`Error al procesar el pago del viaje en la billetera: ${e.message || e}`, 500);
    }
};
export const requestWithdrawal = async (data: {
    id_driver: number;
    amount: number;
    id_card?: number;
    notes?: string;
}) => {
    try {
        const { id_driver, amount, notes, id_card } = data;
        const wallet = await getOrCreateWallet(id_driver);
        const targetDriverId = wallet.id_driver;
        if (Number(wallet.balance) < amount) {
            throw new AppError('Saldo insuficiente para realizar el retiro', 400);
        }
        let selectedCard = null;
        if (id_card) {
            selectedCard = await prisma.userCard.findUnique({
                where: { id: Number(id_card) }
            });
        }
        if (!selectedCard) {
            selectedCard = await prisma.userCard.findFirst({
                where: { id_user: targetDriverId, is_default: true }
            }) || await prisma.userCard.findFirst({
                where: { id_user: targetDriverId }
            });
        }
        const targetAccount = wallet.cbu_cvu || wallet.alias;
        if (!targetAccount && !selectedCard) {
            throw new AppError('Debés seleccionar una tarjeta o configurar tu CBU/CVU/Alias antes de retirar ganancias.', 400);
        }
        const destinationLabel = selectedCard
        ? `${selectedCard.brand.toUpperCase()} •••• ${selectedCard.last_4}`
        : targetAccount!;
        let mpTransferId = `RET_${Date.now()}`;
        const payoutsEnabled = process.env.MP_PAYOUTS_ENABLED === 'true';
        if (payoutsEnabled) {
            if (!targetAccount) {
                throw new AppError(
                    'Para transferir dinero real por Mercado Pago, la cuenta del conductor debe tener su CVU, CBU o Alias asociado.',
                    400
                );
            }
            try {
                const mpAccessToken = process.env.MP_ACCESS_TOKEN;
                if (!mpAccessToken) {
                    throw new AppError('Error de configuración en el servidor (MP_ACCESS_TOKEN no definido)', 500);
                }
                const transferResponse = await axios.post(
                    'https://api.mercadopago.com/v1/transaction-intent/process',
                    {
                        external_reference: `withdrawal_${targetDriverId}_${Date.now()}`,
                        point_of_interaction: {
                            type: 'API'
                        },
                        transaction: {
                            from: {
                                accounts: [
                                    {
                                        amount: Number(amount.toFixed(2))
                                    }
                                ]
                            },
                            to: {
                                accounts: [
                                    {
                                        type: wallet.cbu_cvu ? 'CBU' : 'ALIAS',
                                        value: targetAccount,
                                        owner: {
                                            identification: {
                                                type: 'CUIL',
                                                number: (wallet.tax_id || '').replace(/\D/g, '')
                                            }
                                        }
                                    }
                                ]
                            },
                            total_amount: Number(amount.toFixed(2))
                        }
                    },
                    {
                        headers: {
                            'Authorization': `Bearer ${mpAccessToken.trim()}`,
                            'Content-Type': 'application/json',
                            'X-Idempotency-Key': `withdrawal_${targetDriverId}_${Date.now()}`
                        }
                    }
                );
                if (transferResponse.data?.id) {
                    mpTransferId = transferResponse.data.id.toString();
                }
            } catch (mpError: any) {
                console.error("🚨 Error ejecutando la transferencia en Mercado Pago:", mpError?.response?.data || mpError?.message);
                throw new AppError(
                    `No se pudo procesar la transferencia: ${mpError?.response?.data?.message || 'Revisá tus credenciales y datos bancarios.'}`,
                    400
                );
            }
        }
        const result = await prisma.$transaction(async (tx) => {
            const updatedWallet = await tx.driverWallet.update({
                where: { id_driver: targetDriverId },
                data: {
                    balance: {
                        decrement: amount
                    }
                }
            });
            const withdrawal = await tx.withdrawalRequest.create({
                data: {
                    id_driver_wallet: targetDriverId,
                    id_card: selectedCard?.id ?? id_card ?? null,
                    amount: amount,
                    notes: notes
                        ? `${notes} | Destino: ${destinationLabel} (Ref: ${mpTransferId})`
                        : `Retiro a ${destinationLabel} (Ref: ${mpTransferId})`,
                    status: (payoutsEnabled && targetAccount) ? WithdrawalStatus.APPROVED : WithdrawalStatus.PENDING
                }
            });
            const transaction = await tx.walletTransaction.create({
                data: {
                    id_driver_wallet: targetDriverId,
                    amount: -amount,
                    type: TransactionType.WITHDRAWAL,
                    description: `Retiro a ${destinationLabel} ($${amount.toFixed(2)})`
                }
            });
            return {
                new_balance: updatedWallet.balance,
                withdrawal,
                transaction
            };
        });
        try {
            getIO().emit(`wallet_updated/${targetDriverId}`, {
                id_driver: targetDriverId,
                new_balance: Number(result.new_balance)
            });
        } catch (socketErr) {
            console.warn("⚠️ No se pudo emitir evento por Socket:", socketErr);
        }
        return result;
    } catch (e: any) {
        if (e instanceof AppError) throw e;
        throw new AppError(`Error al procesar el retiro: ${e.message || e}`, 500);
    }
};
export const getWithdrawalHistory = async (id_driver: number) => {
    try {
        const wallet = await getOrCreateWallet(id_driver);
        return await prisma.withdrawalRequest.findMany({
            where: { id_driver_wallet: wallet.id_driver },
            orderBy: { created_at: 'desc' }
        });
    } catch (e: any) {
        if (e instanceof AppError) throw e;
        throw new AppError(`Error al obtener el historial de retiros: ${e.message || e}`, 500);
    }
};
export const addTransaction = async (data: {
    id_driver: number;
    id_client_request?: number;
    amount: number;
    type: TransactionType;
    description: string;
}) => {
    try {
        const { id_driver, id_client_request, amount, type, description } = data;
        const wallet = await getOrCreateWallet(id_driver);
        const targetDriverId = wallet.id_driver;
        const result = await prisma.$transaction(async (tx) => {
            const updatedWallet = await tx.driverWallet.update({
                where: { id_driver: targetDriverId },
                data: {
                    balance: {
                        increment: amount
                    }
                }
            });
            const newTransaction = await tx.walletTransaction.create({
                data: {
                    id_driver_wallet: targetDriverId,
                    id_client_request: id_client_request ?? null,
                    amount,
                    type,
                    description
                }
            });
            return { wallet: updatedWallet, transaction: newTransaction };
        });
        if (result.wallet) {
            try {
                getIO().emit(`wallet_updated/${targetDriverId}`, {
                    id_driver: targetDriverId,
                    new_balance: Number(result.wallet.balance)
                });
                console.log(`📡 [SOCKET] Transacción emitida a 'wallet_updated/${targetDriverId}': $${result.wallet.balance}`);
            } catch (socketErr) {
                console.warn("⚠️ No se pudo emitir por socket:", socketErr);
            }
        }
        return result;
    } catch (e: any) {
        if (e instanceof AppError) throw e;
        throw new AppError(`Error al agregar la transacción: ${e.message || e}`, 500);
    }
};
 */