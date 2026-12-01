/**
 * dispositivoRoutes.js
 * ====================
 * Rotas dedicadas ao leitor RFID físico (ESP32).
 * Protegidas pela credencial individual do leitor, sem JWT.
 *
 * Montadas em /api/rfid/dispositivo via rfidRoutes.js
 */

import express from 'express';
import { consultar, registrarSaida } from '../controllers/dispositivoController.js';
import { receberCadastroLeitor } from '../controllers/cadastroLeitorController.js';
import { validarApiKeyRfid } from '../middlewares/rfidApiKeyMiddleware.js';
import { limitarDispositivoRfid } from '../middlewares/rateLimitMiddleware.js';
import { registrarAuditoria } from '../middlewares/auditMiddleware.js';

const router = express.Router();

// Todas as rotas deste grupo exigem API Key do hardware
router.use(limitarDispositivoRfid, validarApiKeyRfid);

router.post('/cadastrar', registrarAuditoria({
  modulo: 'RFID', acao: 'Envio do leitor de mão', entidade: 'leitor',
  idRegistro: (req) => req.leitorRfid.id,
  origemSistema: true,
}), receberCadastroLeitor);
router.post('/consultar', registrarAuditoria({ modulo: 'RFID', acao: 'Consulta pelo dispositivo', entidade: 'leitor', idRegistro: (req) => req.leitorRfid.id, origemSistema: true }), consultar);
router.post('/saida', registrarAuditoria({ modulo: 'Estoque', acao: 'Saída pelo dispositivo RFID', entidade: 'leitor', idRegistro: (req) => req.leitorRfid.id, origemSistema: true }), registrarSaida);

export default router;
