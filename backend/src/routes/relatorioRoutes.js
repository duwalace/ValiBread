import express from 'express';
import { listar, gerar, previsualizar } from '../controllers/relatorioController.js';
import { autenticar } from '../middlewares/authMiddleware.js';
import { autorizarPerfis } from '../middlewares/roleMiddleware.js';
import { registrarAuditoria } from '../middlewares/auditMiddleware.js';

const router = express.Router();

const gerenciarRelatorios = autorizarPerfis('Administrador', 'Gerente');

router.get('/preview', autenticar, gerenciarRelatorios, previsualizar); // GET /api/relatorio/preview?tipo=ENTRADA&dataInicio=...&dataFim=...
router.get('/', autenticar, gerenciarRelatorios, listar);               // GET /api/relatorio
router.post('/', autenticar, gerenciarRelatorios, registrarAuditoria({ modulo: 'Relatórios', acao: 'Geração de relatório', entidade: 'relatorio' }), gerar);               // POST /api/relatorio

export default router;

