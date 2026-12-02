import express from 'express';
import { consultarSupervisao, listarAuditoria } from '../controllers/auditoriaController.js';
import { autenticar } from '../middlewares/authMiddleware.js';
import { autorizarPerfis } from '../middlewares/roleMiddleware.js';

const router = express.Router();

router.use(autenticar);
// Administrador: auditoria completa. Gerente: auditoria operacional (sem Usuários e Segurança).
router.get('/', autorizarPerfis('Administrador', 'Gerente'), listarAuditoria);
router.get('/supervisao', autorizarPerfis('Administrador'), consultarSupervisao);

export default router;
