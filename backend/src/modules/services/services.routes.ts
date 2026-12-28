import { Router } from 'express';
import { validate, idParam } from '../../middlewares/validate.middleware';
import { servicesController } from './services.controller';
import { listServicesQuerySchema } from './services.schemas';

const router = Router();

router.param('id', idParam('Service introuvable'));

router.get('/',
  validate(listServicesQuerySchema, 'query'),
  servicesController.list
);

router.get('/:id', servicesController.getOne);

export default router;
