import { Router } from 'express';
import { createVeterinary, getNearbyVeterinaries, removeVeterinary, updateVeterinary } from '../controllers/veterinary.controller.js';

const router = Router();
router.get('/nearby', getNearbyVeterinaries);
router.post('/', createVeterinary);
router.put('/:id', updateVeterinary);
router.delete('/:id', removeVeterinary);

export default router;