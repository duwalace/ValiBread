import express from 'express';
import { exportarInventario } from '../controllers/exportController.js';
import { autenticar } from '../middlewares/authMiddleware.js';
import { autorizarPerfis } from '../middlewares/roleMiddleware.js';
import { registrarAuditoria } from '../middlewares/auditMiddleware.js';

const router = express.Router();

// Relatórios do dashboard global: liberados para os três perfis.
router.get('/inventario', autenticar, autorizarPerfis('Administrador', 'Gerente', 'Operador'), registrarAuditoria({ modulo: 'Relatórios', acao: 'Exportação de inventário', entidade: 'arquivo' }), exportarInventario);

export default router;
