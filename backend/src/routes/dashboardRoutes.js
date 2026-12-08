import { Router } from 'express';
import { getDashboard } from '../controllers/dashboardController.js';
import { autenticar } from '../middlewares/authMiddleware.js';
import { autorizarPerfis } from '../middlewares/roleMiddleware.js';

const router = Router();

// I-09: Dashboard estava sem autenticação — dados de inventário são sensíveis.
// O dashboard global é só leitura do estoque, então os três perfis podem ver.
router.get('/', autenticar, autorizarPerfis('Administrador', 'Gerente', 'Operador'), getDashboard);

export default router;
