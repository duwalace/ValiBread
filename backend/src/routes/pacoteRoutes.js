import express from 'express';
import { listar, criar, criarManual, atualizarStatus, deletar, excluirLogico, restaurar } from '../controllers/pacoteController.js';
import { autenticar } from '../middlewares/authMiddleware.js';
import { autorizarPerfis } from '../middlewares/roleMiddleware.js';
import { registrarAuditoria } from '../middlewares/auditMiddleware.js';

const router = express.Router();

router.get('/', autenticar, listar);                          // GET   /api/pacote?id_lote=X

// Pacotes são criados pelo fluxo de recebimento RFID para Operadores.
// A gestão opera o estoque. Exclusões definitivas exigem Administrador.
const gerenciarEstoque = autorizarPerfis('Administrador', 'Gerente');
// Cadastro manual do Estoque: lote + pacote + Entrada + histórico, numa transação só.
router.post('/manual', autenticar, gerenciarEstoque, registrarAuditoria({ modulo: 'Estoque', acao: 'Cadastro manual de lote', entidade: 'pacote' }), criarManual); // POST  /api/pacote/manual
router.post('/', autenticar, gerenciarEstoque, registrarAuditoria({ modulo: 'Estoque', acao: 'Cadastro de pacote', entidade: 'pacote' }), criar);                          // POST  /api/pacote
// O retorno grava seu próprio evento de auditoria na transação.
router.patch('/:id/status', autenticar, gerenciarEstoque, registrarAuditoria({
  modulo: 'Estoque',
  acao: 'Alteração de status do pacote',
  entidade: 'pacote',
  idRegistro: 'id',
  ignorar: (req) => req.body?.status === 'EM_ESTOQUE',
}), atualizarStatus);
// Exclusão lógica (Administrador e Gerente) e restauração (Administrador).
// Os eventos concluídos são auditados pelo banco na mesma transação; aqui ficam as falhas.
const auditarFalha = (acao) => registrarAuditoria({ modulo: 'Estoque', acao, entidade: 'pacote', idRegistro: 'id', ignorar: () => true });
router.patch('/:id/excluir', autenticar, gerenciarEstoque, auditarFalha('Exclusão de pacote'), excluirLogico);
router.patch('/:id/restaurar', autenticar, autorizarPerfis('Administrador'), auditarFalha('Restauração de pacote'), restaurar);
// Remoção definitiva: só para pacote criado por engano, sem nenhuma movimentação.
router.delete('/:id', autenticar, autorizarPerfis('Administrador'), registrarAuditoria({ modulo: 'Estoque', acao: 'Exclusão de pacote', entidade: 'pacote', idRegistro: 'id' }), deletar);                   // DELETE /api/pacote/:id

export default router;
