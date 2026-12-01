import express from 'express';
import { listar, listarPorPacote, registrar } from '../controllers/movimentacaoController.js';
import { autenticar } from '../middlewares/authMiddleware.js';
import { autorizarPerfis } from '../middlewares/roleMiddleware.js';
import { registrarAuditoria } from '../middlewares/auditMiddleware.js';

const router = express.Router();

router.use(autenticar);

const consultarHistorico = autorizarPerfis('Administrador', 'Gerente');

router.get('/', consultarHistorico, listar);                  // GET  /api/movimentacao?tipo=&data_inicio=&data_fim=&id_produto=
router.get('/:id_pacote', consultarHistorico, listarPorPacote); // GET  /api/movimentacao/:id_pacote

// O registro manual genérico fica restrito à gestão.
// Operadores movimentam mercadorias pelos fluxos RFID específicos.
router.post('/', autorizarPerfis('Administrador', 'Gerente'), registrarAuditoria({ modulo: 'Estoque', acao: 'Registro manual de movimentação', entidade: 'movimentacao' }), registrar);

export default router;
