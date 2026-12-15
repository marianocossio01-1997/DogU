import type { Request, Response, NextFunction } from 'express';
import * as PasswordRecoveryService from '../services/password_recovery.service.js';
import {
  forgotPasswordSchema,
  resetPasswordSchema,
} from '../validators/password_recovery.validator.js';

export const forgotPassword = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validatedData = forgotPasswordSchema.parse(req.body);
    const result = await PasswordRecoveryService.requestPasswordReset(validatedData);
    return res.status(200).json({
      success: true,
      ...result,
    });
  } catch (error) {
    next(error);
  }
};
export const resetPassword = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validatedData = resetPasswordSchema.parse(req.body);
    const result = await PasswordRecoveryService.confirmPasswordReset(validatedData);
    return res.status(200).json({
      success: true,
      ...result,
    });
  } catch (error) {
    next(error);
  }
};