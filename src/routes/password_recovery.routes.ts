import { Router } from 'express';
import * as PasswordRecoveryController from '../controllers/password_recovery.controller.js';

const router = Router();
router.post('/forgot-password', PasswordRecoveryController.forgotPassword);
router.post('/reset-password', PasswordRecoveryController.resetPassword);

export default router;