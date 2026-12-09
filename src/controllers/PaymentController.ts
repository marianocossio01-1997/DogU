import type { Request, Response } from 'express';
import axios from 'axios';
import prisma from '../database/prismaClient.js';
import { processCardPayment } from '../services/PaymentService.js';
import { getIO } from '../sockets/socketHandler.js';
import { getByClientRequest } from '../services/client_request.service.js';

export class PaymentController {
  static async processPayment(req: Request, res: Response) {
    try {
      const { 
        token, 
        issuerId, 
        paymentMethodId, 
        transactionAmount, 
        payerEmail, 
        description,
        installments 
      } = req.body;
      const result = await processCardPayment({
        token,
        issuerId,
        paymentMethodId,
        transactionAmount,
        payerEmail,
        description: description || 'Cobro de viaje',
        installments: installments ? Number(installments) : 1
      });
      if (result.status === 'approved') {
        return res.status(200).json({
          success: true,
          message: 'Pago aprobado exitosamente',
          paymentId: result.id,
          status: result.status
        });
      } else {
        return res.status(400).json({
          success: false,
          message: 'El pago no pudo ser aprobado',
          status: result.status,
          detail: result.status_detail
        });
      }
    } catch (error: any) {
      console.error('Error en PaymentController:', error);
      return res.status(500).json({
        success: false,
        message: 'Error interno al procesar el pago',
        error: error.message
      });
    }
  }

  static async handleWebhook(req: Request, res: Response) {
    try {
      const topic = req.query.topic || req.body?.type;
      const paymentId = req.query['data.id'] || req.body?.data?.id || req.query.id;

      // Mercado Pago envía notificaciones de otros eventos (merchant_order, etc.); respondemos 200 para que no reintente
      if (topic !== 'payment' || !paymentId) {
        return res.sendStatus(200);
      }

      const accessToken = process.env.MP_ACCESS_TOKEN?.trim();
      if (!accessToken) {
        console.error('🚨 MP_ACCESS_TOKEN no configurado en el Webhook.');
        return res.sendStatus(500);
      }

      // 1. Consultamos el pago real directo a la API de Mercado Pago
      const mpRes = await axios.get(`https://api.mercadopago.com/v1/payments/${paymentId}`, {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
        },
        timeout: 5000,
      });

      const payment = mpRes.data;
      if (payment.status !== 'approved' || !payment.external_reference) {
        return res.sendStatus(200);
      }

      const { tripId, driverId, amount } = JSON.parse(payment.external_reference);
      const totalFare = Number(amount);
      const commissionRate = 0.27;
      const platformFee = totalFare * commissionRate;
      const driverEarnings = totalFare * (1 - commissionRate);

      // 2. Evitar procesar dos veces si Mercado Pago reenvía la misma notificación
      const existingTrip = await prisma.clientRequests.findUnique({
        where: { id: Number(tripId) },
      });

      if (!existingTrip || existingTrip.payment_status === 'PAID') {
        return res.sendStatus(200);
      }

      // 3. Asignar el conductor y marcar el viaje como PAID + ACCEPTED
      await prisma.clientRequests.update({
        where: { id: Number(tripId) },
        data: {
          id_driver_assigned: Number(driverId),
          status: 'ACCEPTED',
          fare_assigned: totalFare,
          platform_fee: platformFee,
          driver_earnings: driverEarnings,
          payment_method: 'CARD',
          payment_status: 'PAID',
          payment_id: String(payment.id),
        },
      });

      // 4. Avisar en tiempo real por Socket.io al cliente y al conductor
      const updatedTrip = await getByClientRequest(Number(tripId));
      const io = getIO();
      io.emit(`trip_accepted/${tripId}`, updatedTrip);
      io.emit(`new_driver_assigned/${driverId}`, updatedTrip);

      console.log(`✅ [WEBHOOK MP] Viaje #${tripId} pagado ($${totalFare}) y asignado al conductor #${driverId}`);
      return res.sendStatus(200);
    } catch (error) {
      console.error('🚨 Error en Webhook de Mercado Pago:', error);
      return res.sendStatus(500);
    }
  }
}

/* import type { Request, Response } from 'express';
import { processCardPayment } from '../services/PaymentService.js';

export class PaymentController {
  static async processPayment(req: Request, res: Response) {
    try {
      const { 
        token, 
        issuerId, 
        paymentMethodId, 
        transactionAmount, 
        payerEmail, 
        description,
        installments 
      } = req.body;
      const result = await processCardPayment({
        token,
        issuerId,
        paymentMethodId,
        transactionAmount,
        payerEmail,
        description: description || 'Cobro de viaje',
        installments: installments ? Number(installments) : 1
      });
      if (result.status === 'approved') {
        return res.status(200).json({
          success: true,
          message: 'Pago aprobado exitosamente',
          paymentId: result.id,
          status: result.status
        });
      } else {
        return res.status(400).json({
          success: false,
          message: 'El pago no pudo ser aprobado',
          status: result.status,
          detail: result.status_detail
        });
      }
    } catch (error: any) {
      console.error('Error en PaymentController:', error);
      return res.status(500).json({
        success: false,
        message: 'Error interno al procesar el pago',
        error: error.message
      });
    }
  }
}

 */