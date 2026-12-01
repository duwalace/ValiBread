import express from 'express';
import {
  listar, buscar, criar, atualizar, deletar, alterarSenha,
  alterarStatus, redefinirSenhaAdmin,
} from '../controllers/usuarioController.js';
import { autenticar } from '../middlewares/authMiddleware.js';
import { autorizarPerfis } from '../middlewares/roleMiddleware.js';
import { registrarAuditoria } from '../middlewares/auditMiddleware.js';

const router = express.Router();

router.use(autenticar);

// Cada usuário autenticado pode alterar somente a própria senha.
router.put('/:id/senha',
  registrarAuditoria({ modulo: 'Segurança', acao: 'Alteração da própria senha', entidade: 'usuario', idRegistro: 'id' }),
  alterarSenha
);

// Gestão de contas e atribuição de perfis são exclusivas do Administrador.
router.use(autorizarPerfis('Administrador'));

router.get('/', listar);
router.get('/:id', buscar);
router.post('/',
  registrarAuditoria({ modulo: 'Usuários', acao: 'Cadastro de usuário', entidade: 'usuario' }),
  criar
);
router.put('/:id',
  registrarAuditoria({ modulo: 'Usuários', acao: 'Edição de usuário', entidade: 'usuario', idRegistro: 'id' }),
  atualizar
);
router.patch('/:id/status',
  registrarAuditoria({ modulo: 'Usuários', acao: 'Alteração do status do usuário', entidade: 'usuario', idRegistro: 'id' }),
  alterarStatus
);
router.put('/:id/redefinir-senha',
  registrarAuditoria({ modulo: 'Segurança', acao: 'Redefinição administrativa de senha', entidade: 'usuario', idRegistro: 'id' }),
  redefinirSenhaAdmin
);
router.delete('/:id',
  registrarAuditoria({ modulo: 'Usuários', acao: 'Exclusão de usuário', entidade: 'usuario', idRegistro: 'id' }),
  deletar
);

export default router;
