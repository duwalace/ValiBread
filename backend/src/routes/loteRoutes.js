import express from 'express';
import { listar, buscar, criar, atualizar, deletar } from '../controllers/loteController.js';
import { autenticar } from '../middlewares/authMiddleware.js';
import { autorizarPerfis } from '../middlewares/roleMiddleware.js';
import { registrarAuditoria } from '../middlewares/auditMiddleware.js';

const router = express.Router();

router.get('/', autenticar, listar);          // GET  /api/lote
router.get('/:id', autenticar, buscar);       // GET  /api/lote/:id

// Cadastro e manutenção de lotes são restritos à gestão.
const gerenciarEstoque = autorizarPerfis('Administrador', 'Gerente');
router.post('/', autenticar, gerenciarEstoque, registrarAuditoria({ modulo: 'Estoque', acao: 'Cadastro de lote', entidade: 'lote' }), criar);          // POST /api/lote
router.put('/:id', autenticar, gerenciarEstoque, registrarAuditoria({ modulo: 'Estoque', acao: 'Atualização de lote', entidade: 'lote', idRegistro: 'id' }), atualizar);    // PUT  /api/lote/:id
router.delete('/:id', autenticar, autorizarPerfis('Administrador'), registrarAuditoria({ modulo: 'Estoque', acao: 'Exclusão de lote', entidade: 'lote', idRegistro: 'id' }), deletar);   // DEL  /api/lote/:id

export default router;
