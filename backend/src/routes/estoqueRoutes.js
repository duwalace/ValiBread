import express from 'express';
import {
  listarEstoque,
  buscarProdutoPorIdCtrl,
  cadastrarProduto,
  atualizarProdutoCtrl,
  atualizarEstoqueParcial,
  deletarProdutoCtrl
} from '../controllers/estoqueController.js';
import { autenticar } from '../middlewares/authMiddleware.js';
import { autorizarPerfis } from '../middlewares/roleMiddleware.js';
import { registrarAuditoria } from '../middlewares/auditMiddleware.js';

const estoqueRoutes = express.Router();

estoqueRoutes.get('/', autenticar, listarEstoque);
estoqueRoutes.get('/:id', autenticar, buscarProdutoPorIdCtrl);

// Cadastro e manutenção do catálogo são atividades administrativas.
const gerenciarEstoque = autorizarPerfis('Administrador', 'Gerente');
estoqueRoutes.post('/', autenticar, gerenciarEstoque, registrarAuditoria({ modulo: 'Estoque', acao: 'Cadastro de produto', entidade: 'produto' }), cadastrarProduto);
estoqueRoutes.put('/:id', autenticar, gerenciarEstoque, registrarAuditoria({ modulo: 'Estoque', acao: 'Atualização de produto', entidade: 'produto', idRegistro: 'id' }), atualizarProdutoCtrl);
estoqueRoutes.patch('/:id', autenticar, gerenciarEstoque, registrarAuditoria({ modulo: 'Estoque', acao: 'Atualização parcial de produto', entidade: 'produto', idRegistro: 'id' }), atualizarEstoqueParcial);
estoqueRoutes.delete('/:id', autenticar, autorizarPerfis('Administrador'), registrarAuditoria({ modulo: 'Estoque', acao: 'Exclusão de produto', entidade: 'produto', idRegistro: 'id' }), deletarProdutoCtrl);

export default estoqueRoutes;
