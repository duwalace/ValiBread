import { Router } from 'express';
import { login, registrar } from '../controllers/authController.js';
import { limitarRequisicoes } from '../middlewares/rateLimitMiddleware.js';

const aguardar = 'Muitas tentativas. Aguarde antes de tentar novamente.';

export const criarRotasAuth = ({
  cadastroPublico = process.env.PUBLIC_SIGNUP_ENABLED === undefined
    ? process.env.NODE_ENV !== 'production'
    : process.env.PUBLIC_SIGNUP_ENABLED === 'true',
  limiteLogin = 20,
  limiteCadastro = 5,
} = {}) => {
  const router = Router();
  router.get('/config', (_req, res) => res.json({ cadastroPublico }));
  router.post('/login', limitarRequisicoes(limiteLogin, 15 * 60_000, aguardar), login);
  router.post('/cadastro', (req, res, next) => {
    if (!cadastroPublico) {
      return res.status(403).json({ erro: 'Solicite uma conta ao Administrador do ValiBread.' });
    }
    next();
  }, limitarRequisicoes(limiteCadastro, 60 * 60_000, aguardar), registrar);
  return router;
};

export default criarRotasAuth();
