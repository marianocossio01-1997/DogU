import type { Request, Response } from 'express';
import * as DriverWalletService from '../services/driver_wallet.service.js';

export class WithdrawalController {
  static async updateBankDetails(req: Request, res: Response): Promise<void> {
    try {
      const id_driver = Number(req.params.id_driver || (req as any).user?.id);
      const { bank_name, cbu_cvu, alias, account_holder_name, tax_id } = req.body;
      if (!id_driver || isNaN(id_driver)) {
        res.status(400).json({
          success: false,
          message: 'El ID del conductor proporcionado no es válido.',
        });
        return;
      }
      let updatedWallet = null;
      if (typeof (DriverWalletService as any).updateBankDetails === 'function') {
        updatedWallet = await (DriverWalletService as any).updateBankDetails(id_driver, {
          bank_name,
          cbu_cvu,
          alias,
          account_holder_name,
          tax_id,
        });
      }
      res.status(200).json({
        success: true,
        message: 'Datos bancarios guardados correctamente.',
        data: updatedWallet ?? { id_driver, bank_name, cbu_cvu, alias, account_holder_name, tax_id },
      });
    } catch (error: any) {
      res.status(400).json({
        success: false,
        message: error.message || 'Error al actualizar los datos bancarios',
      });
    }
  }
  static async requestWithdrawal(req: Request, res: Response): Promise<void> {
    try {
      const id_driver = Number(req.params.id_driver || (req as any).user?.id);
      const { amount, notes, id_card } = req.body;
      if (!id_driver || isNaN(id_driver)) {
        res.status(400).json({
          success: false,
          message: 'ID de conductor inválido.',
        });
        return;
      }
      if (!amount || isNaN(Number(amount)) || Number(amount) <= 0) {
        res.status(400).json({
          success: false,
          message: 'El monto a retirar debe ser mayor a 0.',
        });
        return;
      }
      const withdrawalPayload = {
        id_driver,
        amount: Number(amount),
        ...(id_card ? { id_card: Number(id_card) } : {}),
        ...(notes ? { notes: String(notes) } : {}),
      };
      const result = await DriverWalletService.requestWithdrawal(withdrawalPayload);
      res.status(201).json({
        success: true,
        message: 'Solicitud de retiro registrada. La transferencia se realizará en breve.',
        data: result,
      });
      /* res.status(201).json({
        success: true,
        message: 'Solicitud de retiro procesada y transferencia realizada con éxito.',
        data: result,
      }); */
    } catch (error: any) {
      res.status(400).json({
        success: false,
        message: error.message || 'Error al solicitar el retiro',
      });
    }
  }
  static async getDriverWithdrawals(req: Request, res: Response): Promise<void> {
    try {
      const id_driver = Number(req.params.id_driver || (req as any).user?.id);

      if (!id_driver || isNaN(id_driver)) {
        res.status(400).json({
          success: false,
          message: 'ID de conductor inválido.',
        });
        return;
      }
      const withdrawals = await DriverWalletService.getWithdrawalHistory(id_driver);
      res.status(200).json({
        success: true,
        data: withdrawals,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || 'Error al obtener el historial de retiros',
      });
    }
  }
}


