import { Router } from 'express';
import { bookingsController } from './bookings.controller';
import { authenticate } from '../../middlewares/auth.middleware';
import { validate, idParam } from '../../middlewares/validate.middleware';
import { createBookingSchema, disputeBookingSchema, rejectBookingSchema } from './bookings.schemas';

const router = Router();

router.param('id', idParam('Réservation introuvable'));

// Toutes les routes requièrent une authentification
router.use(authenticate);

router.get('/', bookingsController.list);
router.post('/', validate(createBookingSchema), bookingsController.create);
router.get('/:id', bookingsController.getOne);
router.put('/:id/accept',   bookingsController.accept);
router.put('/:id/reject',   validate(rejectBookingSchema), bookingsController.reject);
router.put('/:id/start',    bookingsController.start);
router.put('/:id/complete', bookingsController.complete);
router.put('/:id/validate', bookingsController.validate);
router.put('/:id/cancel',   bookingsController.cancel);
router.put('/:id/dispute',  validate(disputeBookingSchema), bookingsController.dispute);

export default router;
