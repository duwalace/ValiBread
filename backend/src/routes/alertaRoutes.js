import express from 'express';
import { listar, marcarComoVisto, checarVencimentosDiario } from '../controllers/alertaController.js';
import { autenticar } from '../middlewares/authMiddleware.js';
import { autorizarPerfis } from '../middlewares/roleMiddleware.js';
import { registrarAuditoria } from '../middlewares/auditMiddleware.js';

const router = express.Router();

router.get('/', autenticar, listar);                       // GET  /api/alerta?tipo_alerta=VALIDADE
router.post('/check-diario', autenticar, autorizarPerfis('Administrador', 'Gerente'), registrarAuditoria({ modulo: 'Alertas', acao: 'Verificação diária de vencimentos' }), checarVencimentosDiario); // POST /api/alerta/check-diario
// O endpoint legado remove o alerta de todo o sistema.
router.delete('/:id/visto', autenticar, autorizarPerfis('Administrador'), registrarAuditoria({ modulo: 'Alertas', acao: 'Exclusão de alerta', entidade: 'alerta', idRegistro: 'id' }), marcarComoVisto);

export default router;
