import express from 'express';
import { registrarSaidaPeloSite, listarHistoricoLeituras, scanRfid, consultarEpcAvulso, cadastrarEtiqueta, registrarHeartbeatLeitor, consultarStatusLeitor, consultarLeitoresDisponiveis } from '../controllers/rfidController.js';
import { PERFIS_RFID } from '../services/acessoRfid.js';
import { listar as listarEtiquetas, associar, atualizarStatus, excluirEtiqueta } from '../controllers/etiquetaController.js';
import {
  listar as listarLeitores, buscar as buscarLeitor, criar as criarLeitor, atualizar as atualizarLeitor, atualizarStatusLeitor,
  listarGestao as listarLeitoresGestao, emitirCredencial, revogarCredencial, definirPermissaoExclusao, excluirLeitor,
} from '../controllers/leitorController.js';
import { listar as listarMovimentacoes, registrar as registrarMovimentacao } from '../controllers/movimentacaoController.js';
import { listarCadastrosLeitor, confirmarCadastroLeitor, descartarCadastroLeitor } from '../controllers/cadastroLeitorController.js';
import {
  encerrarUso, iniciarUso, listarUsosAtivos, listarHistoricoUso, listarFuncionariosAssociaveis,
} from '../controllers/usoLeitorController.js';
import { autenticar } from '../middlewares/authMiddleware.js';
import { validarApiKeyRfid } from '../middlewares/rfidApiKeyMiddleware.js';
import { limitarDispositivoRfid } from '../middlewares/rateLimitMiddleware.js';
import { autorizarPerfis } from '../middlewares/roleMiddleware.js';
import { registrarAuditoria } from '../middlewares/auditMiddleware.js';
import dispositivoRoutes from './dispositivoRoutes.js';

const rfidRoutes = express.Router();
const gerenciarRfid = autorizarPerfis('Administrador', 'Gerente');
const cadastrarRfid = autorizarPerfis(...PERFIS_RFID);
const administrarLeitores = autorizarPerfis('Administrador');

rfidRoutes.get('/cadastros-leitor', autenticar, cadastrarRfid, listarCadastrosLeitor);
rfidRoutes.post('/cadastros-leitor/:id/confirmar', autenticar, cadastrarRfid,
  registrarAuditoria({ modulo: 'RFID', acao: 'Confirmação de cadastro do leitor', entidade: 'cadastro_rfid_pendente', idRegistro: 'id' }),
  confirmarCadastroLeitor);
rfidRoutes.delete('/cadastros-leitor/:id', autenticar, cadastrarRfid,
  registrarAuditoria({ modulo: 'RFID', acao: 'Descarte de cadastro do leitor', entidade: 'cadastro_rfid_pendente', idRegistro: 'id' }),
  descartarCadastroLeitor);

// ── Leitura automática de portal (desativada) ───────────────────
// Movimentava o estoque sem funcionário associado e sem transação. Nenhum firmware atual a usa.
// Entradas, saídas e exclusões pelo leitor passam por /dispositivo, com associação vigente.
rfidRoutes.post('/leitura', limitarDispositivoRfid, (_req, res) => res.status(410).json({
  erro: 'Rota desativada. Use as operações do leitor de mão em /api/rfid/dispositivo.', codigo: 'ROTA_DESATIVADA',
}));
rfidRoutes.get('/historico', autenticar, gerenciarRfid, listarHistoricoLeituras);

// ── Monitoramento do leitor (heartbeat do hardware + consulta autenticada) ──
rfidRoutes.post('/heartbeat', limitarDispositivoRfid, validarApiKeyRfid, registrarHeartbeatLeitor);
rfidRoutes.get(['/leitores-disponiveis', '/leitores-vinculados'], autenticar, cadastrarRfid, consultarLeitoresDisponiveis);
rfidRoutes.get('/leitor/:id/status', autenticar, cadastrarRfid, consultarStatusLeitor);
rfidRoutes.get('/usos-ativos', autenticar, cadastrarRfid, listarUsosAtivos);
// Associação leitor x funcionário x setor: criada pela gestão; o operador pode devolver o próprio leitor.
rfidRoutes.post('/leitor/:id/uso', autenticar, gerenciarRfid,
  registrarAuditoria({ modulo: 'RFID', acao: 'Associação de leitor a funcionário', entidade: 'leitor', idRegistro: 'id' }),
  iniciarUso);
rfidRoutes.delete('/leitor/:id/uso/:idUso', autenticar, cadastrarRfid,
  registrarAuditoria({ modulo: 'RFID', acao: 'Encerramento de associação do leitor', entidade: 'leitor', idRegistro: 'id' }),
  encerrarUso);
rfidRoutes.get('/leitor/:id/usos', autenticar, gerenciarRfid, listarHistoricoUso);
rfidRoutes.get('/funcionarios-associaveis', autenticar, gerenciarRfid, listarFuncionariosAssociaveis);
rfidRoutes.get('/leitores/gestao', autenticar, gerenciarRfid, listarLeitoresGestao);

// ── Scan para CADASTRO de nova etiqueta (hardware — sem JWT) ─────
// Captura avulsa do ESP32: registra a leitura e emite via WebSocket.
rfidRoutes.post('/scan', limitarDispositivoRfid, validarApiKeyRfid, registrarAuditoria({ modulo: 'RFID', acao: 'Captura de EPC pelo dispositivo', entidade: 'leitor', idRegistro: (req) => req.leitorRfid.id, origemSistema: true }), scanRfid);
rfidRoutes.get('/scan/consulta', autenticar, cadastrarRfid, consultarEpcAvulso);
// Saída pela Leitura Avulsa: os três perfis, como pelo leitor de mão.
rfidRoutes.post('/saida', autenticar, cadastrarRfid,
  registrarAuditoria({ modulo: 'Estoque', acao: 'Saída pela Leitura Avulsa', entidade: 'pacote', idRegistro: (req) => req.body?.id_pacote }),
  registrarSaidaPeloSite);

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
// Cadastro, status e credenciais dos dispositivos: exclusivos do Administrador.
rfidRoutes.post('/leitor', autenticar, administrarLeitores, registrarAuditoria({ modulo: 'RFID', acao: 'Cadastro de leitor', entidade: 'leitor', idRegistro: (req) => req.body?.codigo_equipamento }), criarLeitor);
rfidRoutes.put('/leitor/:id', autenticar, administrarLeitores, registrarAuditoria({ modulo: 'RFID', acao: 'Atualização de leitor', entidade: 'leitor', idRegistro: 'id' }), atualizarLeitor);
rfidRoutes.patch('/leitor/:id/status', autenticar, administrarLeitores, registrarAuditoria({ modulo: 'RFID', acao: 'Alteração de status de leitor', entidade: 'leitor', idRegistro: 'id' }), atualizarStatusLeitor);
// A exclusão concluída é auditada pelo banco na mesma transação; aqui ficam só as falhas.
rfidRoutes.delete('/leitor/:id', autenticar, administrarLeitores, registrarAuditoria({ modulo: 'RFID', acao: 'Exclusão de leitor', entidade: 'leitor', idRegistro: 'id', ignorar: () => true }), excluirLeitor);
rfidRoutes.post('/leitor/:id/credencial', autenticar, administrarLeitores, registrarAuditoria({ modulo: 'RFID', acao: 'Emissão de credencial do leitor', entidade: 'leitor', idRegistro: 'id' }), emitirCredencial);
rfidRoutes.delete('/leitor/:id/credencial', autenticar, administrarLeitores, registrarAuditoria({ modulo: 'RFID', acao: 'Revogação de credencial do leitor', entidade: 'leitor', idRegistro: 'id' }), revogarCredencial);
rfidRoutes.patch('/leitor/:id/exclusao', autenticar, administrarLeitores, registrarAuditoria({ modulo: 'RFID', acao: 'Autorização de exclusão do leitor', entidade: 'leitor', idRegistro: 'id' }), definirPermissaoExclusao);

// ── Movimentações ───────────────────────────────────────────────
rfidRoutes.get('/movimentacao', autenticar, gerenciarRfid, listarMovimentacoes);
// Registro manual genérico somente pela gestão; operação do leitor físico permanece via API Key.
rfidRoutes.post('/movimentacao', autenticar, gerenciarRfid, registrarAuditoria({ modulo: 'Estoque', acao: 'Registro manual de movimentação', entidade: 'movimentacao' }), registrarMovimentacao);

// ── Dispositivo ESP32 (leitor físico — sem JWT, apenas API Key) ──
// Cadastrar, Consultar, Saída e Excluir pelo leitor de mão
rfidRoutes.use('/dispositivo', dispositivoRoutes);

export default rfidRoutes;
