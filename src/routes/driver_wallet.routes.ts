import { Router } from 'express';
import * as DriverWalletController from '../controllers/driver_wallet.controller.js';

const router = Router();
router.put('/bank-details/:id_driver', DriverWalletController.updateBankDetails);
router.post('/withdraw/:id_driver', DriverWalletController.requestWithdrawal);

export default router;