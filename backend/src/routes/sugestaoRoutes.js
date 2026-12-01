import express from 'express';
import { listar, gerar } from '../controllers/sugestaoController.js';
import { autenticar } from '../middlewares/authMiddleware.js';
import { autorizarPerfis } from '../middlewares/roleMiddleware.js';
import { registrarAuditoria } from '../middlewares/auditMiddleware.js';

const router = express.Router();

router.get('/', autenticar, listar);   // GET  /api/sugestao?id_produto=X
router.post('/', autenticar, autorizarPerfis('Administrador', 'Gerente'), registrarAuditoria({ modulo: 'Estoque', acao: 'Geração de sugestão de reposição', entidade: 'sugestao' }), gerar);   // POST /api/sugestao

export default router;
