import express from 'express';
import { autenticar } from '../middlewares/authMiddleware.js';
import { autorizarPerfis } from '../middlewares/roleMiddleware.js';
import { PERFIS_RFID } from '../services/acessoRfid.js';
import { obterNotificacoes } from '../services/notificacaoService.js';

const router = express.Router();

// GET /api/notificacoes — sino do painel e página de Alertas (?todas=1 traz a lista inteira).
// O conteúdo depende do perfil atual do usuário.
router.get('/', autenticar, autorizarPerfis(...PERFIS_RFID), async (req, res) => {
  try {
    const resultado = await obterNotificacoes({
      perfil: req.usuario.perfilAtual,
      idUsuario: req.usuario.id_usuario,
      todas: req.query.todas === '1',
    });
    return res.json(resultado);
  } catch (error) {
    console.error('[notificacoes]', error.message);
    return res.status(500).json({ erro: 'Não foi possível carregar as notificações.' });
  }
});

export default router;
