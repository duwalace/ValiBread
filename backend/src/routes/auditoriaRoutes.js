import express from 'express';
import { consultarSupervisao, listarAuditoria } from '../controllers/auditoriaController.js';
import { autenticar } from '../middlewares/authMiddleware.js';
import { autorizarPerfis } from '../middlewares/roleMiddleware.js';

const router = express.Router();

router.use(autenticar, autorizarPerfis('Administrador'));
router.get('/', listarAuditoria);
router.get('/supervisao', consultarSupervisao);

export default router;
