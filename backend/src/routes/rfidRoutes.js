import express from 'express';
import { registrarLeituraEsp32, listarHistoricoLeituras, scanRfid, consultarEpcAvulso, cadastrarEtiqueta, registrarHeartbeatLeitor, consultarStatusLeitor, consultarLeitoresVinculados } from '../controllers/rfidController.js';
import { PERFIS_RFID } from '../services/acessoRfid.js';
import { listar as listarEtiquetas, associar, atualizarStatus, excluirEtiqueta } from '../controllers/etiquetaController.js';
import { listar as listarLeitores, buscar as buscarLeitor, criar as criarLeitor, atualizar as atualizarLeitor, atualizarStatusLeitor } from '../controllers/leitorController.js';
import { listar as listarMovimentacoes, registrar as registrarMovimentacao } from '../controllers/movimentacaoController.js';
import { listarCadastrosLeitor, confirmarCadastroLeitor, descartarCadastroLeitor } from '../controllers/cadastroLeitorController.js';
import { autenticar } from '../middlewares/authMiddleware.js';
import { validarApiKeyRfid } from '../middlewares/rfidApiKeyMiddleware.js';
import { limitarDispositivoRfid } from '../middlewares/rateLimitMiddleware.js';
import { autorizarPerfis } from '../middlewares/roleMiddleware.js';
import { registrarAuditoria } from '../middlewares/auditMiddleware.js';
import dispositivoRoutes from './dispositivoRoutes.js';

const rfidRoutes = express.Router();
const gerenciarRfid = autorizarPerfis('Administrador', 'Gerente');
const cadastrarRfid = autorizarPerfis(...PERFIS_RFID);

rfidRoutes.get('/cadastros-leitor', autenticar, cadastrarRfid, listarCadastrosLeitor);
rfidRoutes.post('/cadastros-leitor/:id/confirmar', autenticar, cadastrarRfid,
  registrarAuditoria({ modulo: 'RFID', acao: 'Confirmação de cadastro do leitor', entidade: 'cadastro_rfid_pendente', idRegistro: 'id' }),
  confirmarCadastroLeitor);
rfidRoutes.delete('/cadastros-leitor/:id', autenticar, cadastrarRfid,
  registrarAuditoria({ modulo: 'RFID', acao: 'Descarte de cadastro do leitor', entidade: 'cadastro_rfid_pendente', idRegistro: 'id' }),
  descartarCadastroLeitor);

// ── Leitura bruta de movimentação (hardware — sem JWT) ───────────
// Usado pelo ESP32 quando a tag JÁ ESTÁ CADASTRADA e se quer registrar entrada/saída
rfidRoutes.post('/leitura', limitarDispositivoRfid, validarApiKeyRfid, registrarAuditoria({ modulo: 'RFID', acao: 'Leitura de etiqueta pelo dispositivo', entidade: 'leitor', idRegistro: (req) => req.leitorRfid.id, origemSistema: true }), registrarLeituraEsp32);
rfidRoutes.get('/historico', autenticar, gerenciarRfid, listarHistoricoLeituras);

// ── Monitoramento do leitor (heartbeat do hardware + consulta autenticada) ──
rfidRoutes.post('/heartbeat', limitarDispositivoRfid, validarApiKeyRfid, registrarHeartbeatLeitor);
rfidRoutes.get('/leitores-vinculados', autenticar, cadastrarRfid, consultarLeitoresVinculados);
rfidRoutes.get('/leitor/:id/status', autenticar, cadastrarRfid, consultarStatusLeitor);

// ── Scan para CADASTRO de nova etiqueta (hardware — sem JWT) ─────
// Captura avulsa do ESP32: registra a leitura e emite via WebSocket.
rfidRoutes.post('/scan', limitarDispositivoRfid, validarApiKeyRfid, registrarAuditoria({ modulo: 'RFID', acao: 'Captura de EPC pelo dispositivo', entidade: 'leitor', idRegistro: (req) => req.leitorRfid.id, origemSistema: true }), scanRfid);
rfidRoutes.get('/scan/consulta', autenticar, cadastrarRfid, consultarEpcAvulso);

// ── Cadastro atômico de etiqueta (frontend — com JWT) ────────────
// Operadores podem cadastrar etiquetas durante o recebimento.
rfidRoutes.post('/cadastrar', autenticar, cadastrarRfid, registrarAuditoria({ modulo: 'RFID', acao: 'Cadastro de etiqueta RFID', entidade: 'etiqueta', idRegistro: (req) => req.body?.epc }), cadastrarEtiqueta);

// ── Etiquetas ───────────────────────────────────────────────────
rfidRoutes.get('/etiqueta', autenticar, gerenciarRfid, listarEtiquetas);
rfidRoutes.post('/etiqueta', autenticar, gerenciarRfid, registrarAuditoria({ modulo: 'RFID', acao: 'Associação de etiqueta', entidade: 'etiqueta', idRegistro: (req) => req.body?.epc }), associar);
rfidRoutes.patch('/etiqueta/:id/status', autenticar, gerenciarRfid, registrarAuditoria({ modulo: 'RFID', acao: 'Alteração de status de etiqueta', entidade: 'etiqueta', idRegistro: 'id' }), atualizarStatus);
rfidRoutes.delete('/etiqueta', autenticar, autorizarPerfis('Administrador'), registrarAuditoria({ modulo: 'RFID', acao: 'Exclusão de etiqueta', entidade: 'etiqueta', idRegistro: (req) => req.body?.epc }), excluirEtiqueta);

// ── Leitores ────────────────────────────────────────────────────
rfidRoutes.get('/leitor', autenticar, gerenciarRfid, listarLeitores);
rfidRoutes.get('/leitor/:id', autenticar, gerenciarRfid, buscarLeitor);
rfidRoutes.post('/leitor', autenticar, gerenciarRfid, registrarAuditoria({ modulo: 'RFID', acao: 'Cadastro de leitor', entidade: 'leitor' }), criarLeitor);
rfidRoutes.put('/leitor/:id', autenticar, gerenciarRfid, registrarAuditoria({ modulo: 'RFID', acao: 'Atualização de leitor', entidade: 'leitor', idRegistro: 'id' }), atualizarLeitor);
rfidRoutes.patch('/leitor/:id/status', autenticar, gerenciarRfid, registrarAuditoria({ modulo: 'RFID', acao: 'Alteração de status de leitor', entidade: 'leitor', idRegistro: 'id' }), atualizarStatusLeitor);

// ── Movimentações ───────────────────────────────────────────────
rfidRoutes.get('/movimentacao', autenticar, gerenciarRfid, listarMovimentacoes);
// Registro manual genérico somente pela gestão; operação do leitor físico permanece via API Key.
rfidRoutes.post('/movimentacao', autenticar, gerenciarRfid, registrarAuditoria({ modulo: 'Estoque', acao: 'Registro manual de movimentação', entidade: 'movimentacao' }), registrarMovimentacao);

// ── Dispositivo ESP32 (leitor físico — sem JWT, apenas API Key) ──
// Cadastrar, Consultar, Saída e Excluir pelo leitor de mão
rfidRoutes.use('/dispositivo', dispositivoRoutes);

export default rfidRoutes;
