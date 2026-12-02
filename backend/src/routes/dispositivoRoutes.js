/**
 * dispositivoRoutes.js
 * ====================
 * Rotas dedicadas ao leitor RFID físico (ESP32).
 * Protegidas pela credencial individual do leitor, sem JWT.
 *
 * Montadas em /api/rfid/dispositivo via rfidRoutes.js
 */

import express from 'express';
import { consultar, excluirPacote, registrarSaida } from '../controllers/dispositivoController.js';
import { listarLocaisLeitor, receberCadastroLeitor } from '../controllers/cadastroLeitorController.js';
import { validarApiKeyRfid } from '../middlewares/rfidApiKeyMiddleware.js';
import { limitarDispositivoRfid } from '../middlewares/rateLimitMiddleware.js';
import { registrarAuditoria } from '../middlewares/auditMiddleware.js';

const router = express.Router();
const doLeitor = (req) => req.leitorRfid.id;

// Todas as rotas deste grupo exigem a credencial individual do leitor
router.use(limitarDispositivoRfid, validarApiKeyRfid);

router.get('/locais', listarLocaisLeitor);
router.post('/cadastrar', registrarAuditoria({
  modulo: 'RFID', acao: 'Envio de cadastro pelo leitor RFID', entidade: 'leitor',
  idRegistro: doLeitor, origemSistema: true, registrarRecusas: true,
}), receberCadastroLeitor);
router.post('/consultar', registrarAuditoria({
  modulo: 'RFID', acao: 'Consulta pelo leitor RFID', entidade: 'leitor',
  idRegistro: doLeitor, origemSistema: true, registrarRecusas: true,
}), consultar);
router.post('/saida', registrarAuditoria({
  modulo: 'Estoque', acao: 'Saída pelo leitor RFID', entidade: 'pacote',
  idRegistro: (req) => req.body.id_pacote, origemSistema: true, registrarRecusas: true,
}), registrarSaida);
// A exclusão concluída é auditada pelo banco na mesma transação. Aqui ficam as recusas,
// as falhas e as repetições do mesmo envio.
router.post('/excluir', registrarAuditoria({
  modulo: 'Estoque', acao: 'Exclusão de pacote pelo leitor RFID', entidade: 'pacote',
  idRegistro: (req) => req.body.id_pacote, origemSistema: true, registrarRecusas: true,
  ignorar: (_req, res) => res.locals.auditoria?.repetida !== true,
}), excluirPacote);

export default router;
