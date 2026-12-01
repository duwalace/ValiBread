import express from 'express';
import { listar, buscar, criar, atualizar, deletar } from '../controllers/perfilController.js';
import { autenticar } from '../middlewares/authMiddleware.js';
import { autorizarPerfis } from '../middlewares/roleMiddleware.js';

const router = express.Router();

// Perfis podem ser consultados por usuários autenticados para montar a interface.
router.use(autenticar);
router.get('/', listar);
router.get('/:id', buscar);

// Criar, alterar ou excluir perfis altera permissões do sistema: somente Administrador.
router.use(autorizarPerfis('Administrador'));
router.post('/', criar);
router.put('/:id', atualizar);
router.delete('/:id', deletar);

export default router;
