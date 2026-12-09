import { Router } from 'express';
import { validateCardPayment } from '../validators/PaymentValidator.js';
import { PaymentController } from '../controllers/PaymentController.js';

const router = Router();
router.post('/process', validateCardPayment, PaymentController.processPayment);
router.post('/webhook', PaymentController.handleWebhook);

export default router;