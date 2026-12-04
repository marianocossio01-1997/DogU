import prisma from '../database/prismaClient.js';
import { AppError } from '../utils/AppError.js';
import axios from 'axios';
import * as DriverWalletService from './driver_wallet.service.js';
import { processCardPayment, refundCardPayment } from './PaymentService.js';
import type {
    AssignDriverInput,
    CreateClientRequestInput,
    UpdateClientRatingInput,
    UpdateClientRequestInput,
    UpdateDriverRatingInput
} from '../validators/client_request.validator.js';
import type { ClientRequestStatus } from '../generated/prisma/enums.js';
import { getIO } from '../sockets/socketHandler.js';

const normalizeBigInt = (obj: any) => JSON.parse(
    JSON.stringify(obj, (_, value) => typeof value === 'bigint' ? Number(value) : value)
);
const parseJsonIfNeeded = (val: any) => {
    if (typeof val === 'string') {
        try { return JSON.parse(val); } catch { return val; }
    }
    return val;
};
const formatImageUrl = (imagePath: string | null | undefined): string | null => {
    if (!imagePath || typeof imagePath !== 'string') return null;
    let cleanPath = imagePath.replace(/\\/g, '/').trim();
    if (cleanPath === '' || cleanPath === 'null' || cleanPath === 'undefined') return null;
    if (cleanPath.startsWith('http://') || cleanPath.startsWith('https://')) {
        return cleanPath;
    }
    const baseUrl = process.env.BASE_URL || process.env.SERVER_URL;
    const pathWithSlash = cleanPath.startsWith('/') ? cleanPath : `/${cleanPath}`;
    if (baseUrl) {
        const cleanBase = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
        return `${cleanBase}${pathWithSlash}`;
    }
    return pathWithSlash;
};
const getCountryCodeFromCoordinates = async (lat: number, lng: number, apiKey: string): Promise<string | null> => {
    try {
        if (!lat || !lng || isNaN(lat) || isNaN(lng)) {
            console.error("🚨 Coordenadas inválidas recibidas en Reverse Geocoding:", { lat, lng });
            return null;
        }
        const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${apiKey}&language=en`;
        const response = await axios.get(url);
        if (response.data?.status === 'OK' && response.data.results?.length > 0) {
            for (const result of response.data.results) {
                if (!result.address_components) continue;
                const countryComponent = result.address_components.find((c: any) =>
                    c.types && c.types.includes('country')
                );
                if (countryComponent?.short_name) {
                    return countryComponent.short_name.toUpperCase();
                }
            }
        }
    } catch (error: any) {
        console.error(" Error llamando a la API de Reverse Geocoding:", error?.message || error);
    }
    return null;
};
export const createClientRequest = async (data: CreateClientRequestInput & { pet_count?: number, is_night_fare?: boolean, is_rain_fare?: boolean }) => {
    try {
        const petCount = data.pet_count ?? 1;
        const isNight = data.is_night_fare ?? false;
        const isRain = data.is_rain_fare ?? false;
        const requestId = await prisma.$transaction(async (tx: any) => {
            await tx.$executeRaw`
                INSERT INTO client_requests(
                    id_client,
                    fare_offered,
                    pet_count,
                    is_night_fare,
                    is_rain_fare,
                    pickup_position,
                    destination_position,
                    pickup_description,
                    destination_description,
                    status,
                    created_at,
                    updated_at
                )
                VALUES (
                    ${data.id_client},
                    ${data.fare_offered},
                    ${petCount},
                    ${isNight},
                    ${isRain},
                    ST_GeomFromText(CONCAT('POINT(', ${data.pickup_lng}, ' ', ${data.pickup_lat}, ')'), 4326),
                    ST_GeomFromText(CONCAT('POINT(', ${data.destination_lng}, ' ', ${data.destination_lat}, ')'), 4326),
                    ${data.pickup_description},
                    ${data.destination_description},
                    'CREATED',
                    NOW(),
                    NOW()
                )
            `;
            const [row] = await tx.$queryRaw<{ id: bigint }[]>`
                SELECT LAST_INSERT_ID() AS id
            `;
            return row?.id ? Number(row?.id) : null;
        });

        if (!requestId) {
            throw new AppError('No se pudo obtener el ID de la solicitud creada', 500);
        }
        return await getByClientRequestCreated(requestId);
    } catch (e) {
        throw new AppError(`Error al crear la solicitud de viaje: ${e}`, 500);
    }
};
export const getByClientRequestCreated = async (id: number) => {
    const rawData = await prisma.$queryRaw<any[]>`
        SELECT
            CR.id,
            CR.id_client,
            CR.fare_offered,
            CR.fare_assigned,
            CR.platform_fee,
            CR.driver_earnings,
            CR.pet_count,
            CR.is_night_fare,
            CR.is_rain_fare,
            CR.payment_method,
            CR.payment_status,
            CR.pickup_description,
            CR.destination_description,
            CR.status,
            CR.cancelled_by,
            CR.cancellation_reason,
            CR.cancellation_fee,
            CR.updated_at,
            JSON_OBJECT(
                'x', ST_Y(pickup_position),
                'y', ST_X(pickup_position)
            ) AS pickup_position,
            JSON_OBJECT(
                'x', ST_Y(destination_position),
                'y', ST_X(destination_position)
            ) AS destination_position,
            JSON_OBJECT(
                'id', U.id,
                'fullname', U.fullname,
                'phone', U.phone,
                'image', U.image
            ) AS client
        FROM
            client_requests AS CR
        INNER JOIN
            users AS U
        ON
            U.id = CR.id_client
        WHERE
            CR.id = ${id}
    `;
    if (!rawData.length) return null;
    const item = rawData[0];
    const clientObj = parseJsonIfNeeded(item.client) || {};
    const formatted = {
        ...item,
        pickup_position: parseJsonIfNeeded(item.pickup_position),
        destination_position: parseJsonIfNeeded(item.destination_position),
        client: {
            ...clientObj,
            image: formatImageUrl(clientObj.image)
        },
    };
    return normalizeBigInt(formatted);
};
export const getByClientRequest = async (id: number) => {
    const rawData = await prisma.$queryRaw<any[]>`
        SELECT
            CR.id,
            CR.id_client,
            CR.id_driver_assigned,
            CR.fare_offered,
            CR.fare_assigned,
            CR.platform_fee,
            CR.driver_earnings,
            CR.pet_count,
            CR.is_night_fare,
            CR.is_rain_fare,
            CR.payment_method,
            CR.payment_status,
            CR.pickup_description,
            CR.destination_description,
            CR.status,
            CR.cancelled_by,
            CR.cancellation_reason,
            CR.cancellation_fee,
            CR.updated_at,
            CR.client_rating,
            CR.driver_rating,
            JSON_OBJECT(
                'x', ST_Y(pickup_position),
                'y', ST_X(pickup_position)
            ) AS pickup_position,
            JSON_OBJECT(
                'x', ST_Y(destination_position),
                'y', ST_X(destination_position)
            ) AS destination_position,
            JSON_OBJECT(
                'id', U.id,
                'fullname', U.fullname,
                'phone', U.phone,
                'image', U.image
            ) AS client,
            JSON_OBJECT(
                'id', D.id,
                'fullname', D.fullname,
                'phone', D.phone,
                'image', D.image
            ) AS driver,
            JSON_OBJECT(
                'brand', DCI.brand,
                'color', DCI.color,
                'plate', DCI.plate
            ) AS car
        FROM
            client_requests AS CR
        INNER JOIN
            users AS U
        ON
            U.id = CR.id_client
        LEFT JOIN
            users AS D
        ON
            D.id = CR.id_driver_assigned
        LEFT JOIN
            driver_car_info AS DCI
        ON
            DCI.id_driver = CR.id_driver_assigned
        WHERE
            CR.id = ${id}
    `;
    if (!rawData.length) return null;
    const item = rawData[0];
    const clientObj = parseJsonIfNeeded(item.client) || {};
    const driverObj = parseJsonIfNeeded(item.driver) || {};
    const formatted = {
        ...item,
        pickup_position: parseJsonIfNeeded(item.pickup_position),
        destination_position: parseJsonIfNeeded(item.destination_position),
        car: parseJsonIfNeeded(item.car),
        client: {
            ...clientObj,
            image: formatImageUrl(clientObj.image)
        },
        driver: {
            ...driverObj,
            image: formatImageUrl(driverObj.image)
        },
    };
    return normalizeBigInt(formatted);
};
export const assignDriver = async (data: AssignDriverInput) => {
    const clientRequest = await prisma.clientRequests.findUnique({
        where: { id: data.id },
        include: { client: true }
    });
    if (!clientRequest) {
        throw new AppError(`La solicitud de viaje no existe`, 404);
    }
    const paymentMethod = data.payment_method || clientRequest.payment_method || 'CASH';
    const totalFare = data.fare_assigned ?? clientRequest.fare_offered;
    const commissionRate = 0.27;
    const platformFee = totalFare * commissionRate;
    const driverEarnings = totalFare * (1 - commissionRate);
    let paymentId: string | null = null;
    let paymentStatus: 'PENDING' | 'PAID' = 'PENDING';
    if (paymentMethod === 'CARD') {
        let userCard = null;
        if (data.id_card) {
            userCard = await prisma.userCard.findUnique({
                where: { id: data.id_card }
            });
        }
        if (!userCard) {
            userCard = await prisma.userCard.findFirst({
                where: { id_user: clientRequest.id_client, is_default: true }
            }) || await prisma.userCard.findFirst({
                where: { id_user: clientRequest.id_client }
            });
        }
        if (!userCard) {
            throw new AppError('No tienes una tarjeta seleccionada para realizar el pago.', 400);
        }
        try {
            let mpBrand = userCard.brand.toLowerCase();
            if (mpBrand === 'mastercard') mpBrand = 'master';
            if (mpBrand === 'card') mpBrand = 'visa';
            const paymentResult = await processCardPayment({
                token: userCard.card_token,
                paymentMethodId: mpBrand,
                transactionAmount: totalFare,
                payerEmail: clientRequest.client.email,
                description: `Viaje DogU #${clientRequest.id}`
            });
            if (paymentResult.status !== 'approved') {
                let rejectionReason = 'La tarjeta no pudo ser procesada.';
                if (paymentResult.status_detail === 'cc_rejected_insufficient_amount') {
                    rejectionReason = 'Saldo insuficiente en la tarjeta seleccionada.';
                } else if (paymentResult.status_detail === 'cc_rejected_bad_filled_other') {
                    rejectionReason = 'Datos de la tarjeta incorrectos.';
                } else if (paymentResult.status_detail === 'cc_rejected_call_for_authorize') {
                    rejectionReason = 'Debes autorizar la transacción con tu banco.';
                } else if (paymentResult.status_detail === 'cc_rejected_card_disabled') {
                    rejectionReason = 'La tarjeta se encuentra inhabilitada.';
                }
                throw new AppError(rejectionReason, 400);
            }
            paymentId = paymentResult.id?.toString() || null;
            paymentStatus = 'PAID';
        } catch (error: any) {
            console.error("🚨 Error cobrando tarjeta en assignDriver:", error);
            if (error instanceof AppError) {
                throw error;
            }
            const errorMsg = error.message || 'Error procesando el cobro en la tarjeta';
            throw new AppError(errorMsg, 400);
        }
    }
    await prisma.clientRequests.update({
        where: { id: data.id },
        data: {
            id_driver_assigned: data.id_driver_assigned,
            id_card: data.id_card ?? null,
            status: 'ACCEPTED',
            fare_assigned: totalFare,
            platform_fee: platformFee,
            driver_earnings: driverEarnings,
            payment_method: paymentMethod,
            payment_status: paymentStatus,
            payment_id: paymentId
        }
    });
    return await getByClientRequest(data.id);
};
export const updateStatus = async (data: UpdateClientRequestInput & { cancelled_by?: 'CLIENT' | 'DRIVER', cancellation_reason?: string }) => {
    const clientRequest = await prisma.clientRequests.findUnique({
        where: { id: data.id },
        include: { client: true }
    });
    if (!clientRequest) {
        throw new AppError(`La solicitud de viaje no existe`, 404);
    }
    const newStatus = data.status as ClientRequestStatus;
    if (newStatus === 'CANCELLED') {
        const cancelledBy = data.cancelled_by || 'CLIENT';
        const cancellationReason = data.cancellation_reason || 'Cancelado por el usuario';
        const fareToCalculate = clientRequest.fare_assigned ?? clientRequest.fare_offered ?? 0;
        const CANCELLATION_RATE = 0.17;
        const cancellationFee = Number((fareToCalculate * CANCELLATION_RATE).toFixed(2));
        const refundAmount = Number((fareToCalculate - cancellationFee).toFixed(2));
        if (cancelledBy === 'CLIENT' && clientRequest.payment_method === 'CARD' && clientRequest.payment_status === 'PAID' && clientRequest.payment_id) {
            try {
                await refundCardPayment(clientRequest.payment_id, refundAmount);
            } catch (refundErr) {
                console.error(`⚠️ Error reembolsando el 83% ($${refundAmount}) en updateStatus:`, refundErr);
            }
        }
        const updatedClientRequest = await prisma.clientRequests.update({
            where: { id: data.id },
            data: {
                status: 'CANCELLED',
                cancelled_by: cancelledBy,
                cancellation_reason: cancellationReason,
                cancellation_fee: cancellationFee,
                payment_status: clientRequest.payment_status === 'PAID' ? 'REFUNDED' : clientRequest.payment_status
            }
        });
        if (clientRequest.id_driver_assigned && cancelledBy === 'DRIVER') {
            const driverWallet = await prisma.driverWallet.findUnique({
                where: { id_driver: clientRequest.id_driver_assigned }
            });
            if (driverWallet) {
                const wallet = await prisma.driverWallet.update({
                    where: { id_driver: clientRequest.id_driver_assigned },
                    data: { balance: { decrement: cancellationFee } }
                });
                await prisma.walletTransaction.create({
                    data: {
                        id_driver_wallet: clientRequest.id_driver_assigned,
                        id_client_request: clientRequest.id,
                        amount: -cancellationFee,
                        type: 'CANCELLATION_FEE',
                        description: `Penalización por cancelación de viaje #${clientRequest.id} (17%)`
                    }
                });
                try {
                    const io = getIO();
                    io.emit(`wallet_updated/${clientRequest.id_driver_assigned}`, {
                        id_driver: clientRequest.id_driver_assigned,
                        new_balance: Number(wallet.balance)
                    });
                } catch (socketErr) {
                    console.warn("⚠️ Error emitiendo evento de billetera en Socket:", socketErr);
                }
            }
        }
        try {
            const io = getIO();
            io.emit(`new_status_trip/${data.id}`, updatedClientRequest);
            io.emit("client_request_cancelled", updatedClientRequest);
        } catch (socketErr) {
            console.warn("⚠️ Error emitiendo cambio de estado a cancelado:", socketErr);
        }
        return updatedClientRequest;
    }
    const updatedClientRequest = await prisma.clientRequests.update({
        where: { id: data.id },
        data: {
            status: newStatus,
        }
    });
    if (newStatus === 'FINISHED' && updatedClientRequest.id_driver_assigned) {
        const totalFare = updatedClientRequest.fare_assigned ?? updatedClientRequest.fare_offered;
        const driverId = updatedClientRequest.id_driver_assigned;
        const paymentResult = await DriverWalletService.processTripPayment({
            id_client_request: updatedClientRequest.id,
            id_driver: driverId,
            total_fare: totalFare,
            payment_method: updatedClientRequest.payment_method
        });
        try {
            const io = getIO();
            const newBalance = paymentResult.wallet?.balance ?? 0;
            io.emit(`wallet_updated/${driverId}`, {
                id_driver: driverId,
                new_balance: Number(newBalance)
            });
        } catch (err) {
            console.warn("⚠️ No se pudo emitir evento 'wallet_updated' por Socket:", err);
        }
    }
    return updatedClientRequest;
};
export const updateClientRating = async (data: UpdateClientRatingInput) => {
    const clientRequest = await prisma.clientRequests.findUnique({
        where: { id: data.id }
    });
    if (!clientRequest) {
        throw new AppError(`La solicitud de viaje no existe`, 404);
    }
    return await prisma.clientRequests.update({
        where: { id: data.id },
        data: { client_rating: data.client_rating }
    });
};
export const updateDriverRating = async (data: UpdateDriverRatingInput) => {
    const clientRequest = await prisma.clientRequests.findUnique({
        where: { id: data.id }
    });
    if (!clientRequest) {
        throw new AppError(`La solicitud de viaje no existe`, 404);
    }
    return await prisma.clientRequests.update({
        where: { id: data.id },
        data: { driver_rating: data.driver_rating }
    });
};
export const getTimeAndDistance = async (
    originLat: number,
    originLng: number,
    destinationLat: number,
    destinationLng: number,
    countryCode?: string,
    petCount: number = 1,
    isRain: boolean = false
) => {
    const apikey = process.env.GOOGLE_MAPS_API_KEY;
    if (!apikey) {
        throw new AppError("No se ha configurado GOOGLE_MAPS_API_KEY en el servidor", 500);
    }
    const url = "https://maps.googleapis.com/maps/api/distancematrix/json";
    let response;
    try {
        response = await axios.get(url, {
            params: {
                origins: `${originLat},${originLng}`,
                destinations: `${destinationLat},${destinationLng}`,
                units: "metric",
                key: apikey
            }
        });
    } catch (error: any) {
        throw new AppError("Error al conectarse al API de Google Distance", 500);
    }
    const body = response.data;
    if (body.status !== 'OK') {
        throw new AppError(`Respuesta no válida del API de Google: ${body.status}`, 500);
    }
    const element = body.rows?.[0]?.elements?.[0];
    if (!element || element.status !== "OK") {
        throw new AppError(`No se puede calcular la distancia y duración para la ruta seleccionada`, 500);
    }
    const distanceValue = element.distance.value;
    const durationValue = element.duration.value;
    const km = distanceValue / 1000;
    const minutes = durationValue / 60;
    let targetCountryCode = countryCode?.trim().toUpperCase();
    if (!targetCountryCode) {
        const detected = await getCountryCodeFromCoordinates(originLat, originLng, apikey);
        if (detected) {
            targetCountryCode = detected;
        }
    }
    let countryConfig = null;
    if (targetCountryCode) {
        countryConfig = await prisma.countryConfig.findUnique({
            where: { country_code: targetCountryCode },
            include: { pricing_configs: true }
        });
    }
    if (!countryConfig || !countryConfig.is_active) {
        countryConfig = await prisma.countryConfig.findFirst({
            where: { country_code: 'US', is_active: true },
            include: { pricing_configs: true }
        });
    }
    const pricing = countryConfig?.pricing_configs?.[0] || {
        base_fare_usd: 0.1,
        km_value_usd: 1.1,
        min_value_usd: 0.1,
        night_surge_rate: 0.15,
        rain_surge_rate: 0.25,
        two_pets_surge_rate: 0.20
    };
    const exchangeRate = countryConfig?.exchange_rate ?? 1.0;
    const currencyCode = countryConfig?.currency_code ?? 'USD';
    const currencySymbol = countryConfig?.currency_symbol ?? '$';
    const resolvedCountryCode = countryConfig?.country_code ?? 'US';
    const baseUsd = pricing.base_fare_usd + (km * pricing.km_value_usd) + (minutes * pricing.min_value_usd);
    const currentHour = new Date().getHours();
    const isNight = currentHour >= 22 || currentHour < 6;
    let surgeMultiplier = 1.0;
    if (isNight) surgeMultiplier += (pricing.night_surge_rate ?? 0.15);
    if (isRain) surgeMultiplier += (pricing.rain_surge_rate ?? 0.25);
    if (petCount >= 2) surgeMultiplier += (pricing.two_pets_surge_rate ?? 0.20); 
    const totalUsd = baseUsd * surgeMultiplier;
    const recommendedValueLocal = Math.round(totalUsd * exchangeRate);
    return {
        distance: { text: element.distance.text, value: distanceValue },
        duration: { text: element.duration.text, value: durationValue },
        country_code: resolvedCountryCode,
        currency_code: currencyCode,
        currency_symbol: currencySymbol,
        exchange_rate: exchangeRate,
        recommended_value: recommendedValueLocal,
        is_night_fare: isNight,
        is_rain_fare: isRain,
        pet_count: petCount,
        origin_addresses: body.origin_addresses?.[0] ?? 'Origen',
        destination_addresses: body.destination_addresses?.[0] ?? 'Destino',
    };
};
export const getNearbyClientRequests = async (driverLat: number, driverLng: number) => {
    try {
        const rawData = await prisma.$queryRaw<any[]>`
            SELECT
                CR.id,
                CR.id_client,
                CR.fare_offered,
                CR.fare_assigned,
                CR.platform_fee,
                CR.driver_earnings,
                CR.pet_count,
                CR.is_night_fare,
                CR.is_rain_fare,
                CR.payment_method,
                CR.payment_status,
                CR.pickup_description,
                CR.destination_description,
                CR.status,
                CR.cancelled_by,
                CR.cancellation_reason,
                CR.cancellation_fee,
                CR.updated_at,
                JSON_OBJECT(
                    'x', ST_Y(pickup_position),
                    'y', ST_X(pickup_position)
                ) AS pickup_position,
                JSON_OBJECT(
                    'x', ST_Y(destination_position),
                    'y', ST_X(destination_position)
                ) AS destination_position,
                ST_Distance_Sphere(pickup_position, ST_GeomFromText(CONCAT('POINT(', ${driverLng}, ' ', ${driverLat}, ')'), 4326)) AS distance,
                timestampdiff(MINUTE, CR.updated_at, NOW()) AS time_difference,
                JSON_OBJECT(
                    'id', U.id,
                    'fullname', U.fullname,
                    'phone', U.phone,
                    'image', U.image
                ) AS client
            FROM
                client_requests AS CR
            INNER JOIN
                users AS U
            ON
                U.id = CR.id_client
            WHERE
                timestampdiff(MINUTE, CR.updated_at, NOW()) < 30 AND status = "CREATED"
            HAVING
                distance <= 7000
            ORDER BY 
                CR.id DESC
        `;
        if (!rawData || !rawData.length) return [];
        const data = rawData.map((item: any) => ({
            ...item,
            pickup_position: parseJsonIfNeeded(item.pickup_position),
            destination_position: parseJsonIfNeeded(item.destination_position),
            client: parseJsonIfNeeded(item.client)
        }));
        const apikey = process.env.GOOGLE_MAPS_API_KEY;
        const url = "https://maps.googleapis.com/maps/api/distancematrix/json";
        let elements: any[] = [];
        try {
            const destinations = data.map((item: any) => `${item.pickup_position.x},${item.pickup_position.y}`).join("|");
            const response = await axios.get(url, {
                params: {
                    origins: `${driverLat},${driverLng}`,
                    destinations,
                    units: "metric",
                    key: apikey
                }
            });
            if (response.data?.status === 'OK' && response.data?.rows?.[0]?.elements) {
                elements = response.data.rows[0].elements;
            }
        } catch (error) {
            console.warn("⚠️ Google Distance Matrix falló u omitió distancia exacta:", error);
        }
        const formatted = data.map((item: any, index: number) => {
            const clientObj = item.client || {};
            return {
                ...item,
                client: {
                    ...clientObj,
                    image: formatImageUrl(clientObj.image)
                },
                google_distance_matrix: {
                    status: elements[index]?.status ?? "OK",
                    distance: elements[index]?.distance ?? { text: `${(item.distance / 1000).toFixed(1)} km`, value: item.distance },
                    duration: elements[index]?.duration ?? { text: "N/A", value: 0 }
                }
            };
        });
        return normalizeBigInt(formatted);
    } catch (e: unknown) {
        const message = e instanceof Error ? e.message : String(e);
        throw new AppError(`Error interno al obtener solicitudes cercanas: ${message}`, 500);
    }
};
export const getByClientAssigned = async (id_client: number) => {
    const rawData = await prisma.$queryRaw<any[]>`
        SELECT
            CR.id,
            CR.id_client,
            CR.id_driver_assigned,
            CR.fare_offered,
            CR.fare_assigned,
            CR.platform_fee,
            CR.driver_earnings,
            CR.pet_count,
            CR.is_night_fare,
            CR.is_rain_fare,
            CR.payment_method,
            CR.payment_status,
            CR.pickup_description,
            CR.destination_description,
            CR.status,
            CR.cancelled_by,
            CR.cancellation_reason,
            CR.cancellation_fee,
            CR.updated_at,
            CR.client_rating,
            CR.driver_rating,
            JSON_OBJECT(
                'x', ST_Y(pickup_position),
                'y', ST_X(pickup_position)
            ) AS pickup_position,
            JSON_OBJECT(
                'x', ST_Y(destination_position),
                'y', ST_X(destination_position)
            ) AS destination_position,
            JSON_OBJECT(
                'id', U.id,
                'fullname', U.fullname,
                'phone', U.phone,
                'image', U.image
            ) AS client,
            JSON_OBJECT(
                'id', D.id,
                'fullname', D.fullname,
                'phone', D.phone,
                'image', D.image
            ) AS driver,
            JSON_OBJECT(
                'brand', DCI.brand,
                'color', DCI.color,
                'plate', DCI.plate
            ) AS car
        FROM
            client_requests AS CR
        INNER JOIN
            users AS U
        ON
            U.id = CR.id_client
        LEFT JOIN
            users AS D
        ON
            D.id = CR.id_driver_assigned
        LEFT JOIN
            driver_car_info AS DCI
        ON
            DCI.id_driver = CR.id_driver_assigned
        WHERE
            CR.id_client = ${id_client} AND CR.status = 'FINISHED'
    `;
    if (!rawData.length) return [];
    const formatted = rawData.map((item: any) => {
        const clientObj = parseJsonIfNeeded(item.client) || {};
        const driverObj = parseJsonIfNeeded(item.driver) || {};
        return {
            ...item,
            pickup_position: parseJsonIfNeeded(item.pickup_position),
            destination_position: parseJsonIfNeeded(item.destination_position),
            car: parseJsonIfNeeded(item.car),
            client: {
                ...clientObj,
                image: formatImageUrl(clientObj.image)
            },
            driver: {
                ...driverObj,
                image: formatImageUrl(driverObj.image)
            },
        };
    });
    return normalizeBigInt(formatted);
};
export const getByDriverAssigned = async (id_driver_assigned: number) => {
    const rawData = await prisma.$queryRaw<any[]>`
        SELECT
            CR.id,
            CR.id_client,
            CR.id_driver_assigned,
            CR.fare_offered,
            CR.fare_assigned,
            CR.platform_fee,
            CR.driver_earnings,
            CR.pet_count,
            CR.is_night_fare,
            CR.is_rain_fare,
            CR.payment_method,
            CR.payment_status,
            CR.pickup_description,
            CR.destination_description,
            CR.status,
            CR.cancelled_by,
            CR.cancellation_reason,
            CR.cancellation_fee,
            CR.updated_at,
            CR.client_rating,
            CR.driver_rating,
            JSON_OBJECT(
                'x', ST_Y(pickup_position),
                'y', ST_X(pickup_position)
            ) AS pickup_position,
            JSON_OBJECT(
                'x', ST_Y(destination_position),
                'y', ST_X(destination_position)
            ) AS destination_position,
            JSON_OBJECT(
                'id', U.id,
                'fullname', U.fullname,
                'phone', U.phone,
                'image', U.image
            ) AS client,
            JSON_OBJECT(
                'id', D.id,
                'fullname', D.fullname,
                'phone', D.phone,
                'image', D.image
            ) AS driver,
            JSON_OBJECT(
                'brand', DCI.brand,
                'color', DCI.color,
                'plate', DCI.plate
            ) AS car
        FROM
            client_requests AS CR
        INNER JOIN
            users AS U
        ON
            U.id = CR.id_client
        LEFT JOIN
            users AS D
        ON
            D.id = CR.id_driver_assigned
        LEFT JOIN
            driver_car_info AS DCI
        ON
            DCI.id_driver = CR.id_driver_assigned
        WHERE
            CR.id_driver_assigned = ${id_driver_assigned} AND CR.status = 'FINISHED'
    `;
    if (!rawData.length) return [];
    const formatted = rawData.map((item: any) => {
        const clientObj = parseJsonIfNeeded(item.client) || {};
        const driverObj = parseJsonIfNeeded(item.driver) || {};
        return {
            ...item,
            pickup_position: parseJsonIfNeeded(item.pickup_position),
            destination_position: parseJsonIfNeeded(item.destination_position),
            car: parseJsonIfNeeded(item.car),
            client: {
                ...clientObj,
                image: formatImageUrl(clientObj.image)
            },
            driver: {
                ...driverObj,
                image: formatImageUrl(driverObj.image)
            },
        };
    });
    return normalizeBigInt(formatted);
};


/* import prisma from '../database/prismaClient.js';
import { AppError } from '../utils/AppError.js';
import axios from 'axios';
import * as DriverWalletService from './driver_wallet.service.js';
import { processCardPayment } from './PaymentService.js';
import type {
    AssignDriverInput,
    CreateClientRequestInput,
    UpdateClientRatingInput,
    UpdateClientRequestInput,
    UpdateDriverRatingInput
} from '../validators/client_request.validator.js';
import type { ClientRequestStatus } from '../generated/prisma/enums.js';
import { getIO } from '../sockets/socketHandler.js';
import { TransactionType } from '@prisma/client';

const normalizeBigInt = (obj: any) => JSON.parse(
    JSON.stringify(obj, (_, value) => typeof value === 'bigint' ? Number(value) : value)
);
const parseJsonIfNeeded = (val: any) => {
    if (typeof val === 'string') {
        try { return JSON.parse(val); } catch { return val; }
    }
    return val;
};
const formatImageUrl = (imagePath: string | null | undefined): string | null => {
    if (!imagePath || typeof imagePath !== 'string') return null;
    let cleanPath = imagePath.replace(/\\/g, '/').trim();
    if (cleanPath === '' || cleanPath === 'null' || cleanPath === 'undefined') return null;
    if (cleanPath.startsWith('http://') || cleanPath.startsWith('https://')) {
        return cleanPath;
    }
    const baseUrl = process.env.BASE_URL || process.env.SERVER_URL;
    const pathWithSlash = cleanPath.startsWith('/') ? cleanPath : `/${cleanPath}`;
    if (baseUrl) {
        const cleanBase = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
        return `${cleanBase}${pathWithSlash}`;
    }
    return pathWithSlash;
};
const getCountryCodeFromCoordinates = async (lat: number, lng: number, apiKey: string): Promise<string | null> => {
    try {
        if (!lat || !lng || isNaN(lat) || isNaN(lng)) {
            console.error("🚨 Coordenadas inválidas recibidas en Reverse Geocoding:", { lat, lng });
            return null;
        }
        const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${apiKey}&language=en`;
        const response = await axios.get(url);
        if (response.data?.status === 'OK' && response.data.results?.length > 0) {
            for (const result of response.data.results) {
                if (!result.address_components) continue;
                const countryComponent = result.address_components.find((c: any) =>
                    c.types && c.types.includes('country')
                );
                if (countryComponent?.short_name) {
                    return countryComponent.short_name.toUpperCase();
                }
            }
        }
    } catch (error: any) {
        console.error(" Error llamando a la API de Reverse Geocoding:", error?.message || error);
    }
    return null;
};
export const createClientRequest = async (data: CreateClientRequestInput & { pet_count?: number, is_night_fare?: boolean, is_rain_fare?: boolean }) => {
    try {
        const petCount = data.pet_count ?? 1;
        const isNight = data.is_night_fare ?? false;
        const isRain = data.is_rain_fare ?? false;
        const requestId = await prisma.$transaction(async (tx: any) => {
            await tx.$executeRaw`
                INSERT INTO client_requests(
                    id_client,
                    fare_offered,
                    pet_count,
                    is_night_fare,
                    is_rain_fare,
                    pickup_position,
                    destination_position,
                    pickup_description,
                    destination_description,
                    status,
                    created_at,
                    updated_at
                )
                VALUES (
                    ${data.id_client},
                    ${data.fare_offered},
                    ${petCount},
                    ${isNight},
                    ${isRain},
                    ST_GeomFromText(CONCAT('POINT(', ${data.pickup_lng}, ' ', ${data.pickup_lat}, ')'), 4326),
                    ST_GeomFromText(CONCAT('POINT(', ${data.destination_lng}, ' ', ${data.destination_lat}, ')'), 4326),
                    ${data.pickup_description},
                    ${data.destination_description},
                    'CREATED',
                    NOW(),
                    NOW()
                )
            `;
            const [row] = await tx.$queryRaw<{ id: bigint }[]>`
                SELECT LAST_INSERT_ID() AS id
            `;
            return row?.id ? Number(row?.id) : null;
        });

        if (!requestId) {
            throw new AppError('No se pudo obtener el ID de la solicitud creada', 500);
        }
        return await getByClientRequestCreated(requestId);
    } catch (e) {
        throw new AppError(`Error al crear la solicitud de viaje: ${e}`, 500);
    }
};
export const getByClientRequestCreated = async (id: number) => {
    const rawData = await prisma.$queryRaw<any[]>`
        SELECT
            CR.id,
            CR.id_client,
            CR.fare_offered,
            CR.fare_assigned,
            CR.platform_fee,
            CR.driver_earnings,
            CR.pet_count,
            CR.is_night_fare,
            CR.is_rain_fare,
            CR.payment_method,
            CR.payment_status,
            CR.pickup_description,
            CR.destination_description,
            CR.status,
            CR.cancelled_by,
            CR.cancellation_reason,
            CR.cancellation_fee,
            CR.updated_at,
            JSON_OBJECT(
                'x', ST_Y(pickup_position),
                'y', ST_X(pickup_position)
            ) AS pickup_position,
            JSON_OBJECT(
                'x', ST_Y(destination_position),
                'y', ST_X(destination_position)
            ) AS destination_position,
            JSON_OBJECT(
                'id', U.id,
                'fullname', U.fullname,
                'phone', U.phone,
                'image', U.image
            ) AS client
        FROM
            client_requests AS CR
        INNER JOIN
            users AS U
        ON
            U.id = CR.id_client
        WHERE
            CR.id = ${id}
    `;
    if (!rawData.length) return null;
    const item = rawData[0];
    const clientObj = parseJsonIfNeeded(item.client) || {};
    const formatted = {
        ...item,
        pickup_position: parseJsonIfNeeded(item.pickup_position),
        destination_position: parseJsonIfNeeded(item.destination_position),
        client: {
            ...clientObj,
            image: formatImageUrl(clientObj.image)
        },
    };
    return normalizeBigInt(formatted);
};
export const getByClientRequest = async (id: number) => {
    const rawData = await prisma.$queryRaw<any[]>`
        SELECT
            CR.id,
            CR.id_client,
            CR.id_driver_assigned,
            CR.fare_offered,
            CR.fare_assigned,
            CR.platform_fee,
            CR.driver_earnings,
            CR.pet_count,
            CR.is_night_fare,
            CR.is_rain_fare,
            CR.payment_method,
            CR.payment_status,
            CR.pickup_description,
            CR.destination_description,
            CR.status,
            CR.cancelled_by,
            CR.cancellation_reason,
            CR.cancellation_fee,
            CR.updated_at,
            CR.client_rating,
            CR.driver_rating,
            JSON_OBJECT(
                'x', ST_Y(pickup_position),
                'y', ST_X(pickup_position)
            ) AS pickup_position,
            JSON_OBJECT(
                'x', ST_Y(destination_position),
                'y', ST_X(destination_position)
            ) AS destination_position,
            JSON_OBJECT(
                'id', U.id,
                'fullname', U.fullname,
                'phone', U.phone,
                'image', U.image
            ) AS client,
            JSON_OBJECT(
                'id', D.id,
                'fullname', D.fullname,
                'phone', D.phone,
                'image', D.image
            ) AS driver,
            JSON_OBJECT(
                'brand', DCI.brand,
                'color', DCI.color,
                'plate', DCI.plate
            ) AS car
        FROM
            client_requests AS CR
        INNER JOIN
            users AS U
        ON
            U.id = CR.id_client
        LEFT JOIN
            users AS D
        ON
            D.id = CR.id_driver_assigned
        LEFT JOIN
            driver_car_info AS DCI
        ON
            DCI.id_driver = CR.id_driver_assigned
        WHERE
            CR.id = ${id}
    `;
    if (!rawData.length) return null;
    const item = rawData[0];
    const clientObj = parseJsonIfNeeded(item.client) || {};
    const driverObj = parseJsonIfNeeded(item.driver) || {};
    const formatted = {
        ...item,
        pickup_position: parseJsonIfNeeded(item.pickup_position),
        destination_position: parseJsonIfNeeded(item.destination_position),
        car: parseJsonIfNeeded(item.car),
        client: {
            ...clientObj,
            image: formatImageUrl(clientObj.image)
        },
        driver: {
            ...driverObj,
            image: formatImageUrl(driverObj.image)
        },
    };
    return normalizeBigInt(formatted);
};
export const assignDriver = async (data: AssignDriverInput) => {
    const clientRequest = await prisma.clientRequests.findUnique({
        where: { id: data.id },
        include: { client: true }
    });
    if (!clientRequest) {
        throw new AppError(`La solicitud de viaje no existe`, 404);
    }
    const paymentMethod = data.payment_method || clientRequest.payment_method || 'CASH';
    const totalFare = data.fare_assigned ?? clientRequest.fare_offered;
    const commissionRate = 0.27;
    const platformFee = totalFare * commissionRate;
    const driverEarnings = totalFare * (1 - commissionRate);
    let paymentId: string | null = null;
    let paymentStatus: 'PENDING' | 'PAID' = 'PENDING';
    if (paymentMethod === 'CARD') {
        let userCard = null;
        if (data.id_card) {
            userCard = await prisma.userCard.findUnique({
                where: { id: data.id_card }
            });
        }
        if (!userCard) {
            userCard = await prisma.userCard.findFirst({
                where: { id_user: clientRequest.id_client, is_default: true }
            }) || await prisma.userCard.findFirst({
                where: { id_user: clientRequest.id_client }
            });
        }
        if (!userCard) {
            throw new AppError('No tienes una tarjeta seleccionada para realizar el pago.', 400);
        }
        try {
            let mpBrand = userCard.brand.toLowerCase();
            if (mpBrand === 'mastercard') mpBrand = 'master';
            if (mpBrand === 'card') mpBrand = 'visa';
            const paymentResult = await processCardPayment({
                token: userCard.card_token,
                paymentMethodId: mpBrand,
                transactionAmount: totalFare,
                payerEmail: clientRequest.client.email,
                description: `Viaje DogU #${clientRequest.id}`
            });
            if (paymentResult.status !== 'approved') {
                let rejectionReason = 'La tarjeta no pudo ser procesada.';
                if (paymentResult.status_detail === 'cc_rejected_insufficient_amount') {
                    rejectionReason = 'Saldo insuficiente en la tarjeta seleccionada.';
                } else if (paymentResult.status_detail === 'cc_rejected_bad_filled_other') {
                    rejectionReason = 'Datos de la tarjeta incorrectos.';
                } else if (paymentResult.status_detail === 'cc_rejected_call_for_authorize') {
                    rejectionReason = 'Debes autorizar la transacción con tu banco.';
                } else if (paymentResult.status_detail === 'cc_rejected_card_disabled') {
                    rejectionReason = 'La tarjeta se encuentra inhabilitada.';
                }
                throw new AppError(rejectionReason, 400);
            }
            paymentId = paymentResult.id?.toString() || null;
            paymentStatus = 'PAID';
        } catch (error: any) {
            console.error("🚨 Error cobrando tarjeta en assignDriver:", error);
            if (error instanceof AppError) {
                throw error;
            }
            const errorMsg = error.message || 'Error procesando el cobro en la tarjeta';
            throw new AppError(errorMsg, 400);
        }
    }
    await prisma.clientRequests.update({
        where: { id: data.id },
        data: {
            id_driver_assigned: data.id_driver_assigned,
            id_card: data.id_card ?? null,
            status: 'ACCEPTED',
            fare_assigned: totalFare,
            platform_fee: platformFee,
            driver_earnings: driverEarnings,
            payment_method: paymentMethod,
            payment_status: paymentStatus,
            payment_id: paymentId
        }
    });
    return await getByClientRequest(data.id);
};
export const updateStatus = async (data: UpdateClientRequestInput & { cancelled_by?: 'CLIENT' | 'DRIVER', cancellation_reason?: string }) => {
    const clientRequest = await prisma.clientRequests.findUnique({
        where: { id: data.id },
        include: { client: true }
    });
    if (!clientRequest) {
        throw new AppError(`La solicitud de viaje no existe`, 404);
    }
    const newStatus = data.status as ClientRequestStatus;
    if (newStatus === 'CANCELLED') {
        const cancelledBy = data.cancelled_by || 'CLIENT';
        const cancellationReason = data.cancellation_reason || 'Cancelado por el usuario';
        const fareToCalculate = clientRequest.fare_assigned ?? clientRequest.fare_offered ?? 0;
        const CANCELLATION_RATE = 0.17;
        const cancellationFee = Number((fareToCalculate * CANCELLATION_RATE).toFixed(2));
        if (cancelledBy === 'CLIENT' && clientRequest.payment_method === 'CARD' && clientRequest.id_card) {
            const userCard = await prisma.userCard.findUnique({
                where: { id: clientRequest.id_card }
            });
            if (userCard) {
                try {
                    await processCardPayment({
                        token: userCard.card_token,
                        paymentMethodId: userCard.brand.toLowerCase(),
                        transactionAmount: cancellationFee,
                        applicationFee: cancellationFee,
                        payerEmail: clientRequest.client.email,
                        description: `Cargo por cancelación de viaje DogU #${clientRequest.id}`
                    });
                } catch (paymentErr) {
                    console.error("⚠️ No se pudo cobrar la tarifa de cancelación a la tarjeta:", paymentErr);
                }
            }
        }
        const updatedClientRequest = await prisma.clientRequests.update({
            where: { id: data.id },
            data: {
                status: 'CANCELLED',
                cancelled_by: cancelledBy,
                cancellation_reason: cancellationReason,
                cancellation_fee: cancellationFee
            }
        });
        if (clientRequest.id_driver_assigned) {
            const driverWallet = await prisma.driverWallet.findUnique({
                where: { id_driver: clientRequest.id_driver_assigned }
            });
            if (driverWallet) {
                let newBalance = driverWallet.balance;
                if (cancelledBy === 'CLIENT') {
                    const wallet = await prisma.driverWallet.update({
                        where: { id_driver: clientRequest.id_driver_assigned },
                        data: { balance: { increment: cancellationFee } }
                    });
                    newBalance = wallet.balance;
                    await prisma.walletTransaction.create({
                        data: {
                            id_driver_wallet: clientRequest.id_driver_assigned,
                            id_client_request: clientRequest.id,
                            amount: cancellationFee,
                            type: TransactionType.CANCELLATION_FEE,
                            description: `Compensación por cancelación de cliente (15% del viaje #${clientRequest.id})`
                        }
                    });
                } else if (cancelledBy === 'DRIVER') {
                    const wallet = await prisma.driverWallet.update({
                        where: { id_driver: clientRequest.id_driver_assigned },
                        data: { balance: { decrement: cancellationFee } }
                    });
                    newBalance = wallet.balance;
                    await prisma.walletTransaction.create({
                        data: {
                            id_driver_wallet: clientRequest.id_driver_assigned,
                            id_client_request: clientRequest.id,
                            amount: -cancellationFee,
                            type: TransactionType.CANCELLATION_FEE,
                            description: `Penalización por cancelación de viaje #${clientRequest.id} (15%)`
                        }
                    });
                }
                try {
                    const io = getIO();
                    io.emit(`wallet_updated/${clientRequest.id_driver_assigned}`, {
                        id_driver: clientRequest.id_driver_assigned,
                        new_balance: Number(newBalance)
                    });
                } catch (socketErr) {
                    console.warn("⚠️ Error emitiendo evento de billetera en Socket:", socketErr);
                }
            }
        }
        try {
            const io = getIO();
            io.emit(`new_status_trip/${data.id}`, updatedClientRequest);
            io.emit("client_request_cancelled", updatedClientRequest);
        } catch (socketErr) {
            console.warn("⚠️ Error emitiendo cambio de estado a cancelado:", socketErr);
        }
        return updatedClientRequest;
    }
    const updatedClientRequest = await prisma.clientRequests.update({
        where: { id: data.id },
        data: {
            status: newStatus,
        }
    });
    if (newStatus === 'FINISHED' && updatedClientRequest.id_driver_assigned) {
        const totalFare = updatedClientRequest.fare_assigned ?? updatedClientRequest.fare_offered;
        const driverId = updatedClientRequest.id_driver_assigned;
        const paymentResult = await DriverWalletService.processTripPayment({
            id_client_request: updatedClientRequest.id,
            id_driver: driverId,
            total_fare: totalFare,
            payment_method: updatedClientRequest.payment_method
        });
        try {
            const io = getIO();
            const newBalance = paymentResult.wallet?.balance ?? 0;
            io.emit(`wallet_updated/${driverId}`, {
                id_driver: driverId,
                new_balance: Number(newBalance)
            });
        } catch (err) {
            console.warn("⚠️ No se pudo emitir evento 'wallet_updated' por Socket:", err);
        }
    }
    return updatedClientRequest;
};
export const updateClientRating = async (data: UpdateClientRatingInput) => {
    const clientRequest = await prisma.clientRequests.findUnique({
        where: { id: data.id }
    });
    if (!clientRequest) {
        throw new AppError(`La solicitud de viaje no existe`, 404);
    }
    return await prisma.clientRequests.update({
        where: { id: data.id },
        data: { client_rating: data.client_rating }
    });
};
export const updateDriverRating = async (data: UpdateDriverRatingInput) => {
    const clientRequest = await prisma.clientRequests.findUnique({
        where: { id: data.id }
    });
    if (!clientRequest) {
        throw new AppError(`La solicitud de viaje no existe`, 404);
    }
    return await prisma.clientRequests.update({
        where: { id: data.id },
        data: { driver_rating: data.driver_rating }
    });
};
export const getTimeAndDistance = async (
    originLat: number,
    originLng: number,
    destinationLat: number,
    destinationLng: number,
    countryCode?: string,
    petCount: number = 1,
    isRain: boolean = false
) => {
    const apikey = process.env.GOOGLE_MAPS_API_KEY;
    if (!apikey) {
        throw new AppError("No se ha configurado GOOGLE_MAPS_API_KEY en el servidor", 500);
    }
    const url = "https://maps.googleapis.com/maps/api/distancematrix/json";
    let response;
    try {
        response = await axios.get(url, {
            params: {
                origins: `${originLat},${originLng}`,
                destinations: `${destinationLat},${destinationLng}`,
                units: "metric",
                key: apikey
            }
        });
    } catch (error: any) {
        throw new AppError("Error al conectarse al API de Google Distance", 500);
    }
    const body = response.data;
    if (body.status !== 'OK') {
        throw new AppError(`Respuesta no válida del API de Google: ${body.status}`, 500);
    }
    const element = body.rows?.[0]?.elements?.[0];
    if (!element || element.status !== "OK") {
        throw new AppError(`No se puede calcular la distancia y duración para la ruta seleccionada`, 500);
    }
    const distanceValue = element.distance.value;
    const durationValue = element.duration.value;
    const km = distanceValue / 1000;
    const minutes = durationValue / 60;
    let targetCountryCode = countryCode?.trim().toUpperCase();
    if (!targetCountryCode) {
        const detected = await getCountryCodeFromCoordinates(originLat, originLng, apikey);
        if (detected) {
            targetCountryCode = detected;
        }
    }
    let countryConfig = null;
    if (targetCountryCode) {
        countryConfig = await prisma.countryConfig.findUnique({
            where: { country_code: targetCountryCode },
            include: { pricing_configs: true }
        });
    }
    if (!countryConfig || !countryConfig.is_active) {
        countryConfig = await prisma.countryConfig.findFirst({
            where: { country_code: 'US', is_active: true },
            include: { pricing_configs: true }
        });
    }
    const pricing = countryConfig?.pricing_configs?.[0] || {
        base_fare_usd: 0.1,
        km_value_usd: 1.1,
        min_value_usd: 0.1,
        night_surge_rate: 0.15,
        rain_surge_rate: 0.25,
        two_pets_surge_rate: 0.20
    };
    const exchangeRate = countryConfig?.exchange_rate ?? 1.0;
    const currencyCode = countryConfig?.currency_code ?? 'USD';
    const currencySymbol = countryConfig?.currency_symbol ?? '$';
    const resolvedCountryCode = countryConfig?.country_code ?? 'US';
    const baseUsd = pricing.base_fare_usd + (km * pricing.km_value_usd) + (minutes * pricing.min_value_usd);
    const currentHour = new Date().getHours();
    const isNight = currentHour >= 22 || currentHour < 6;
    let surgeMultiplier = 1.0;
    if (isNight) surgeMultiplier += (pricing.night_surge_rate ?? 0.15);
    if (isRain) surgeMultiplier += (pricing.rain_surge_rate ?? 0.25);
    if (petCount >= 2) surgeMultiplier += (pricing.two_pets_surge_rate ?? 0.20); 
    const totalUsd = baseUsd * surgeMultiplier;
    const recommendedValueLocal = Math.round(totalUsd * exchangeRate);
    return {
        distance: { text: element.distance.text, value: distanceValue },
        duration: { text: element.duration.text, value: durationValue },
        country_code: resolvedCountryCode,
        currency_code: currencyCode,
        currency_symbol: currencySymbol,
        exchange_rate: exchangeRate,
        recommended_value: recommendedValueLocal,
        is_night_fare: isNight,
        is_rain_fare: isRain,
        pet_count: petCount,
        origin_addresses: body.origin_addresses?.[0] ?? 'Origen',
        destination_addresses: body.destination_addresses?.[0] ?? 'Destino',
    };
};
export const getNearbyClientRequests = async (driverLat: number, driverLng: number) => {
    try {
        const rawData = await prisma.$queryRaw<any[]>`
            SELECT
                CR.id,
                CR.id_client,
                CR.fare_offered,
                CR.fare_assigned,
                CR.platform_fee,
                CR.driver_earnings,
                CR.pet_count,
                CR.is_night_fare,
                CR.is_rain_fare,
                CR.payment_method,
                CR.payment_status,
                CR.pickup_description,
                CR.destination_description,
                CR.status,
                CR.cancelled_by,
                CR.cancellation_reason,
                CR.cancellation_fee,
                CR.updated_at,
                JSON_OBJECT(
                    'x', ST_Y(pickup_position),
                    'y', ST_X(pickup_position)
                ) AS pickup_position,
                JSON_OBJECT(
                    'x', ST_Y(destination_position),
                    'y', ST_X(destination_position)
                ) AS destination_position,
                ST_Distance_Sphere(pickup_position, ST_GeomFromText(CONCAT('POINT(', ${driverLng}, ' ', ${driverLat}, ')'), 4326)) AS distance,
                timestampdiff(MINUTE, CR.updated_at, NOW()) AS time_difference,
                JSON_OBJECT(
                    'id', U.id,
                    'fullname', U.fullname,
                    'phone', U.phone,
                    'image', U.image
                ) AS client
            FROM
                client_requests AS CR
            INNER JOIN
                users AS U
            ON
                U.id = CR.id_client
            WHERE
                timestampdiff(MINUTE, CR.updated_at, NOW()) < 30 AND status = "CREATED"
            HAVING
                distance <= 7000
            ORDER BY 
                CR.id DESC
        `;
        if (!rawData || !rawData.length) return [];
        const data = rawData.map((item: any) => ({
            ...item,
            pickup_position: parseJsonIfNeeded(item.pickup_position),
            destination_position: parseJsonIfNeeded(item.destination_position),
            client: parseJsonIfNeeded(item.client)
        }));
        const apikey = process.env.GOOGLE_MAPS_API_KEY;
        const url = "https://maps.googleapis.com/maps/api/distancematrix/json";
        let elements: any[] = [];
        try {
            const destinations = data.map((item: any) => `${item.pickup_position.x},${item.pickup_position.y}`).join("|");
            const response = await axios.get(url, {
                params: {
                    origins: `${driverLat},${driverLng}`,
                    destinations,
                    units: "metric",
                    key: apikey
                }
            });
            if (response.data?.status === 'OK' && response.data?.rows?.[0]?.elements) {
                elements = response.data.rows[0].elements;
            }
        } catch (error) {
            console.warn("⚠️ Google Distance Matrix falló u omitió distancia exacta:", error);
        }
        const formatted = data.map((item: any, index: number) => {
            const clientObj = item.client || {};
            return {
                ...item,
                client: {
                    ...clientObj,
                    image: formatImageUrl(clientObj.image)
                },
                google_distance_matrix: {
                    status: elements[index]?.status ?? "OK",
                    distance: elements[index]?.distance ?? { text: `${(item.distance / 1000).toFixed(1)} km`, value: item.distance },
                    duration: elements[index]?.duration ?? { text: "N/A", value: 0 }
                }
            };
        });
        return normalizeBigInt(formatted);
    } catch (e: unknown) {
        const message = e instanceof Error ? e.message : String(e);
        throw new AppError(`Error interno al obtener solicitudes cercanas: ${message}`, 500);
    }
};
export const getByClientAssigned = async (id_client: number) => {
    const rawData = await prisma.$queryRaw<any[]>`
        SELECT
            CR.id,
            CR.id_client,
            CR.id_driver_assigned,
            CR.fare_offered,
            CR.fare_assigned,
            CR.platform_fee,
            CR.driver_earnings,
            CR.pet_count,
            CR.is_night_fare,
            CR.is_rain_fare,
            CR.payment_method,
            CR.payment_status,
            CR.pickup_description,
            CR.destination_description,
            CR.status,
            CR.cancelled_by,
            CR.cancellation_reason,
            CR.cancellation_fee,
            CR.updated_at,
            CR.client_rating,
            CR.driver_rating,
            JSON_OBJECT(
                'x', ST_Y(pickup_position),
                'y', ST_X(pickup_position)
            ) AS pickup_position,
            JSON_OBJECT(
                'x', ST_Y(destination_position),
                'y', ST_X(destination_position)
            ) AS destination_position,
            JSON_OBJECT(
                'id', U.id,
                'fullname', U.fullname,
                'phone', U.phone,
                'image', U.image
            ) AS client,
            JSON_OBJECT(
                'id', D.id,
                'fullname', D.fullname,
                'phone', D.phone,
                'image', D.image
            ) AS driver,
            JSON_OBJECT(
                'brand', DCI.brand,
                'color', DCI.color,
                'plate', DCI.plate
            ) AS car
        FROM
            client_requests AS CR
        INNER JOIN
            users AS U
        ON
            U.id = CR.id_client
        LEFT JOIN
            users AS D
        ON
            D.id = CR.id_driver_assigned
        LEFT JOIN
            driver_car_info AS DCI
        ON
            DCI.id_driver = CR.id_driver_assigned
        WHERE
            CR.id_client = ${id_client} AND CR.status = 'FINISHED'
    `;
    if (!rawData.length) return [];
    const formatted = rawData.map((item: any) => {
        const clientObj = parseJsonIfNeeded(item.client) || {};
        const driverObj = parseJsonIfNeeded(item.driver) || {};
        return {
            ...item,
            pickup_position: parseJsonIfNeeded(item.pickup_position),
            destination_position: parseJsonIfNeeded(item.destination_position),
            car: parseJsonIfNeeded(item.car),
            client: {
                ...clientObj,
                image: formatImageUrl(clientObj.image)
            },
            driver: {
                ...driverObj,
                image: formatImageUrl(driverObj.image)
            },
        };
    });
    return normalizeBigInt(formatted);
};
export const getByDriverAssigned = async (id_driver_assigned: number) => {
    const rawData = await prisma.$queryRaw<any[]>`
        SELECT
            CR.id,
            CR.id_client,
            CR.id_driver_assigned,
            CR.fare_offered,
            CR.fare_assigned,
            CR.platform_fee,
            CR.driver_earnings,
            CR.pet_count,
            CR.is_night_fare,
            CR.is_rain_fare,
            CR.payment_method,
            CR.payment_status,
            CR.pickup_description,
            CR.destination_description,
            CR.status,
            CR.cancelled_by,
            CR.cancellation_reason,
            CR.cancellation_fee,
            CR.updated_at,
            CR.client_rating,
            CR.driver_rating,
            JSON_OBJECT(
                'x', ST_Y(pickup_position),
                'y', ST_X(pickup_position)
            ) AS pickup_position,
            JSON_OBJECT(
                'x', ST_Y(destination_position),
                'y', ST_X(destination_position)
            ) AS destination_position,
            JSON_OBJECT(
                'id', U.id,
                'fullname', U.fullname,
                'phone', U.phone,
                'image', U.image
            ) AS client,
            JSON_OBJECT(
                'id', D.id,
                'fullname', D.fullname,
                'phone', D.phone,
                'image', D.image
            ) AS driver,
            JSON_OBJECT(
                'brand', DCI.brand,
                'color', DCI.color,
                'plate', DCI.plate
            ) AS car
        FROM
            client_requests AS CR
        INNER JOIN
            users AS U
        ON
            U.id = CR.id_client
        LEFT JOIN
            users AS D
        ON
            D.id = CR.id_driver_assigned
        LEFT JOIN
            driver_car_info AS DCI
        ON
            DCI.id_driver = CR.id_driver_assigned
        WHERE
            CR.id_driver_assigned = ${id_driver_assigned} AND CR.status = 'FINISHED'
    `;
    if (!rawData.length) return [];
    const formatted = rawData.map((item: any) => {
        const clientObj = parseJsonIfNeeded(item.client) || {};
        const driverObj = parseJsonIfNeeded(item.driver) || {};
        return {
            ...item,
            pickup_position: parseJsonIfNeeded(item.pickup_position),
            destination_position: parseJsonIfNeeded(item.destination_position),
            car: parseJsonIfNeeded(item.car),
            client: {
                ...clientObj,
                image: formatImageUrl(clientObj.image)
            },
            driver: {
                ...driverObj,
                image: formatImageUrl(driverObj.image)
            },
        };
    });
    return normalizeBigInt(formatted);
}; */