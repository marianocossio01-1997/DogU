import type { Request, Response } from 'express';
import { processCardPayment } from '../services/PaymentService.js';

export class PaymentController {
  static async processPayment(req: Request, res: Response) {
    try {
      const {
        token,
        cardId,
        customerId,
        issuerId,
        paymentMethodId,
        transactionAmount,
        payerEmail,
        payerFirstName,
        payerLastName,
        payerDni,
        description,
        externalReference,
        installments,
      } = req.body;

      const result = await processCardPayment({
        ...(token ? { token } : {}),
        ...(cardId ? { cardId } : {}),
        ...(customerId ? { customerId } : {}),
        ...(issuerId ? { issuerId } : {}),
        paymentMethodId,
        transactionAmount,
        payerEmail,
        ...(payerFirstName ? { payerFirstName } : {}),
        ...(payerLastName ? { payerLastName } : {}),
        ...(payerDni ? { payerDni } : {}),
        description: description || 'Cobro de viaje DogU',
        ...(externalReference ? { externalReference } : {}),
        installments: installments ? Number(installments) : 1,
      });

      if (result.status === 'approved') {
        return res.status(200).json({
          success: true,
          message: 'Pago aprobado exitosamente',
          paymentId: result.id,
          status: result.status,
        });
      } else {
        return res.status(400).json({
          success: false,
          message: `Rechazo MP: ${result.status_detail || 'El pago no pudo ser aprobado'}`,
          status: result.status,
          detail: result.status_detail,
        });
      }
    } catch (error: any) {
      console.error('Error en PaymentController:', error);
      return res.status(500).json({
        success: false,
        message: 'Error interno al procesar el pago',
        error: error.message,
      });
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
}  */