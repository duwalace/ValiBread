import express from 'express';
import supabase from '../config/supabase.js';
import { autenticar } from '../middlewares/authMiddleware.js';
import { autorizarPerfis } from '../middlewares/roleMiddleware.js';
import { registrarAuditoria } from '../middlewares/auditMiddleware.js';
import { inteiroPositivo, salvarOperacaoRfid } from '../services/cadastroRfidService.js';
import { listarPacotes } from '../models/estoqueModel.js';

const router = express.Router();
const gestao = autorizarPerfis('Administrador', 'Gerente');
const consultar = autorizarPerfis('Administrador', 'Gerente', 'Operador');
const campos = 'id_local,codigo,localizacao,ativo';
const camposHistorico = 'id_evento,acao,epc,produto,quantidade,data_validade,codigo_local,localizacao,codigo_local_origem,localizacao_origem,operador,id_leitor,id_pacote,id_rfid,setor_leitor,data_hora';

const listar = async (req, res) => {
  let query = supabase.from('local_armazenamento').select(campos).order('codigo');
  if (req.query.incluir_inativos !== 'true') query = query.eq('ativo', true);
  const { data, error } = await query;
  if (error) return res.status(500).json({ erro: 'Não foi possível consultar os locais.' });
  return res.json(data);
};

router.use(autenticar);
router.get('/', (req, res, next) =>
  (req.query.incluir_inativos === 'true' ? gestao : consultar)(req, res, next), listar);

router.get('/historico/meus-cadastros', consultar, async (req, res) => {
  const { data, error } = await supabase.from('historico_cadastro_rfid')
    .select(camposHistorico + ',lote_fabricacao')
    .eq('id_usuario', req.usuario.id_usuario).eq('acao', 'CADASTRO')
    .order('id_evento', { ascending: false }).limit(20);
  if (error) return res.status(500).json({ erro: 'Não foi possível consultar seus cadastros.' });

  // Situação atual de cada pacote: o cadastro pode ter sido expedido ou excluído depois.
  const pacotes = [...new Set(data.map(evento => evento.id_pacote).filter(Boolean))];
  if (!pacotes.length) return res.json(data);
  const situacao = await supabase.from('pacote').select('id_pacote,status').in('id_pacote', pacotes);
  if (situacao.error) return res.json(data);
  const porPacote = new Map(situacao.data.map(pacote => [pacote.id_pacote, pacote.status]));
  return res.json(data.map(evento => ({ ...evento, situacao_pacote: porPacote.get(evento.id_pacote) ?? null })));
});

router.get('/historico', gestao, async (req, res) => {
  const offset = Number(req.query.offset ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 2147483598) {
    return res.status(400).json({ erro: 'Posição do histórico inválida.' });
  }
  const { acao } = req.query;
  if (acao !== undefined && !['CADASTRO', 'ASSOCIACAO', 'TRANSFERENCIA', 'EXCLUSAO', 'RESTAURACAO'].includes(acao)) {
    return res.status(400).json({ erro: 'Ação inválida para filtrar o histórico.' });
  }
  let consulta = supabase.from('historico_cadastro_rfid').select(camposHistorico);
  if (acao) consulta = consulta.eq('acao', acao);
  const { data, error } = await consulta.order('id_evento', { ascending: false }).range(offset, offset + 49);
  if (error) return res.status(500).json({ erro: 'Não foi possível consultar o histórico.' });

  // Situação atual dos pacotes excluídos, para o Administrador saber o que ainda pode restaurar.
  const excluidos = [...new Set(data.filter(evento => evento.acao === 'EXCLUSAO').map(evento => evento.id_pacote))];
  if (!excluidos.length) return res.json(data);
  const situacao = await supabase.from('pacote').select('id_pacote,status').in('id_pacote', excluidos);
  const porPacote = new Map((situacao.data ?? []).map(pacote => [pacote.id_pacote, pacote.status]));
  return res.json(data.map(evento => evento.acao === 'EXCLUSAO'
    ? { ...evento, situacao_pacote: porPacote.get(evento.id_pacote) ?? null }
    : evento));
});

router.get('/:id/pacotes', gestao, async (req, res) => {
  const idLocal = Number(req.params.id);
  const offset = Number(req.query.offset ?? 0);
  if (!inteiroPositivo(idLocal) || !Number.isSafeInteger(offset) || offset < 0 || offset > 2147483597) {
    return res.status(400).json({ erro: 'Local ou posição inválidos.' });
  }
  try {
    const pacotes = await listarPacotes({ id_local: idLocal, intervalo: [offset, offset + 50], emArmazenamento: true });
    return res.json({ pacotes: pacotes.slice(0, 50), temMais: pacotes.length > 50 });
  } catch (error) {
    console.error('[localRoutes.pacotes]', error.message);
    return res.status(500).json({ erro: 'Não foi possível consultar os produtos deste local.' });
  }
});

const salvar = async (req, res) => {
  const criando = req.method === 'POST';
  const id = Number(req.params.id);
  if (!criando && (!Number.isInteger(id) || id < 1 || id > 2147483647)) {
    return res.status(400).json({ erro: 'Identificador de local inválido.' });
  }

  const dados = {};
  for (const [campo, limite] of Object.entries({ codigo: 80, localizacao: 250 })) {
    const valor = req.body?.[campo];
    if (!criando && valor === undefined) continue;
    if (typeof valor !== 'string' || !valor.trim() || valor.trim().length > limite) {
      return res.status(400).json({ erro: `Informe ${campo} com até ${limite} caracteres.` });
    }
    dados[campo] = valor.trim();
  }

  if (!criando && req.body?.ativo !== undefined) {
    if (typeof req.body.ativo !== 'boolean') return res.status(400).json({ erro: 'Status inválido.' });
    dados.ativo = req.body.ativo;
  }
  if (!Object.keys(dados).length) return res.status(400).json({ erro: 'Informe os dados a alterar.' });

  const tabela = supabase.from('local_armazenamento');
  const escrita = criando ? tabela.insert(dados) : tabela.update(dados).eq('id_local', id);
  const { data, error } = await escrita.select(campos).maybeSingle();
  if (error?.code === '23505') return res.status(409).json({ erro: 'Já existe um local com esse código.' });
  if (error) return res.status(500).json({ erro: 'Não foi possível salvar o local.' });
  if (!data) return res.status(404).json({ erro: 'Local não encontrado.' });
  return res.status(criando ? 201 : 200).json(data);
};

router.post('/', gestao, registrarAuditoria({ modulo: 'Estoque', acao: 'Cadastro de local', entidade: 'local', idRegistro: (req) => req.body?.codigo?.trim() }), salvar);
router.patch('/:id', gestao, registrarAuditoria({ modulo: 'Estoque', acao: 'Atualização de local', entidade: 'local', idRegistro: 'id' }), salvar);
router.put('/pacote/:id', gestao,
  registrarAuditoria({ modulo: 'Estoque', acao: 'Transferência de pacote', entidade: 'pacote', idRegistro: 'id' }),
  (req, res) => {
    const idPacote = Number(req.params.id);
    const idLocal = req.body?.id_local;
    if (![idPacote, idLocal].every(inteiroPositivo)) {
      return res.status(400).json({ erro: 'Informe pacote e local válidos.' });
    }
    return salvarOperacaoRfid(req, res, 'TRANSFERENCIA', { p_pacote: idPacote, p_local: idLocal }, 200);
  });

export default router;
