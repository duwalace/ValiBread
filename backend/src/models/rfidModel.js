import supabase from '../config/supabase.js';
import { escolherEtiquetaAtual, etiquetaEmUso } from '../services/etiquetaAtual.js';

export const listarLeitoresDisponiveis = async (id) => {
  let consulta = supabase.from('rfid_dispositivo_credencial')
    .select('leitor_rfid!inner(id_leitor,codigo_equipamento,localizacao,status,ultimo_sinal_em)')
    .not('chave_sha256', 'is', null).order('id_leitor');
  if (id !== undefined) consulta = consulta.eq('id_leitor', id);
  const { data, error } = await consulta;
  if (error) throw error;
  return data.map(({ leitor_rfid }) => leitor_rfid);
};

// ─────────────────────────────────────────────
// LEITOR RFID
// ─────────────────────────────────────────────

export const listarLeitores = async () => {
  const { data, error } = await supabase
    .from('leitor_rfid')
    .select('*')
    .order('id_leitor', { ascending: true });
  if (error) throw new Error(`Erro ao listar leitores: ${error.message}`);
  return data;
};

export const buscarLeitorPorId = async (id) => {
  const { data, error } = await supabase
    .from('leitor_rfid')
    .select('*')
    .eq('id_leitor', id)
    .single();
  if (error && error.code !== 'PGRST116') throw new Error(`Erro ao buscar leitor: ${error.message}`);
  return data;
};

export const criarLeitor = async (dados) => {
  const { data, error } = await supabase
    .from('leitor_rfid')
    .insert([dados])
    .select()
    .single();
  if (error) throw new Error(`Erro ao criar leitor: ${error.message}`);
  return data;
};

export const atualizarLeitor = async (id, dados) => {
  const { data, error } = await supabase
    .from('leitor_rfid')
    .update(dados)
    .eq('id_leitor', id)
    .select()
    .single();
  if (error) throw new Error(`Erro ao atualizar leitor: ${error.message}`);
  return data;
};

export const registrarSinalLeitor = async (id) => {
  const { data, error } = await supabase
    .from('leitor_rfid')
    .update({ ultimo_sinal_em: new Date().toISOString() })
    .eq('id_leitor', id)
    .select('id_leitor, codigo_equipamento, localizacao, status, ultimo_sinal_em')
    .single();
  if (error) throw new Error(`Erro ao registrar heartbeat do leitor: ${error.message}`);
  return data;
};

// ─────────────────────────────────────────────
// RFID ETIQUETA
// ─────────────────────────────────────────────

export const listarEtiquetas = async (filtros = {}) => {
  let query = supabase
    .from('rfid_etiqueta')
    .select('*, pacote ( id_pacote, status, lote ( codigo_lote, produto ( nome ) ) )')
    .order('data_associacao', { ascending: false });

  if (filtros.status) query = query.eq('status', filtros.status);
  if (filtros.epc) query = query.ilike('epc', `%${filtros.epc}%`);

  const { data, error } = await query;
  if (error) throw new Error(`Erro ao listar etiquetas: ${error.message}`);
  return data;
};

export const buscarEtiquetaPorEpc = async (epc) => {
  const { data, error } = await supabase
    .from('rfid_etiqueta')
    .select('*, pacote ( id_pacote, status, lote ( id_lote, codigo_lote, data_validade, produto ( id_produto, nome, estoque_minimo ) ) )')
    .eq('epc', epc);
  if (error) throw new Error(`Erro ao buscar etiqueta por EPC: ${error.message}`);
  // A mesma etiqueta pode ter sido usada em pacotes anteriores (expedidos ou excluídos).
  return escolherEtiquetaAtual(data);
};

/**
 * Situação completa de uma etiqueta para a Leitura Avulsa: pacote (com situação, quantidade
 * e local) ou envio do leitor aguardando confirmação no painel.
 */
export const buscarSituacaoEtiqueta = async (epc) => {
  const [etiqueta, envio] = await Promise.all([
    supabase.from('rfid_etiqueta')
      .select('id_rfid, epc, status, pacote ( id_pacote, status, quantidade, setor, excluido_em, local_armazenamento ( codigo, localizacao ), lote ( codigo_lote, data_validade, produto ( nome ) ) )')
      .eq('epc', epc),
    supabase.from('cadastro_rfid_pendente')
      .select('id, id_leitor, quantidade, recebido_em, produto ( nome )')
      .eq('epc', epc).maybeSingle(),
  ]);
  if (etiqueta.error) throw new Error(`Erro ao consultar a etiqueta: ${etiqueta.error.message}`);
  if (envio.error) throw new Error(`Erro ao consultar a fila do leitor: ${envio.error.message}`);
  return {
    etiqueta: escolherEtiquetaAtual(etiqueta.data),
    emUso: etiquetaEmUso(etiqueta.data ?? []),
    envio: envio.data,
  };
};

export const buscarEtiquetaPorPacote = async (id_pacote) => {
  const { data, error } = await supabase
    .from('rfid_etiqueta')
    .select('*')
    .eq('id_pacote', id_pacote)
    .single();
  if (error && error.code !== 'PGRST116') throw new Error(`Erro ao buscar etiqueta por pacote: ${error.message}`);
  return data;
};

export const associarEtiqueta = async (epc, id_pacote) => {
  // Verifica se o pacote já tem etiqueta ativa
  const etiquetaExistente = await buscarEtiquetaPorPacote(id_pacote);
  if (etiquetaExistente && etiquetaExistente.status === 'ATIVO') {
    throw new Error('Este pacote já possui uma etiqueta RFID ativa associada.');
  }

  const { data, error } = await supabase
    .from('rfid_etiqueta')
    .insert([{ epc, id_pacote, status: 'ATIVO' }])
    .select()
    .single();
  if (error) throw new Error(`Erro ao associar etiqueta: ${error.message}`);
  return data;
};

export const atualizarStatusEtiqueta = async (id, status) => {
  const statusValidos = ['ATIVO', 'INATIVO', 'EXTRAVIADO'];
  if (!statusValidos.includes(status)) {
    throw new Error(`Status inválido. Use: ${statusValidos.join(', ')}`);
  }
  const { data, error } = await supabase
    .from('rfid_etiqueta')
    .update({ status })
    .eq('id_rfid', id)
    .select()
    .single();
  if (error?.code === '23505') {
    throw new Error('Esta etiqueta já está ativa em outro produto. Inative-a lá antes de reativar esta.');
  }
  if (error) throw new Error(`Erro ao atualizar status da etiqueta: ${error.message}`);
  return data;
};

// ─────────────────────────────────────────────
// MOVIMENTAÇÃO DE ESTOQUE
// ─────────────────────────────────────────────

export const listarMovimentacoes = async (filtros = {}) => {
  let query = supabase
    .from('movimentacao_estoque')
    .select(`
      id_movimentacao,
      tipo_movimentacao,
      data_hora,
      id_leitor,
      id_pacote,
      id_usuario,
      leitor_rfid ( codigo_equipamento, localizacao ),
      pacote ( lote ( codigo_lote, produto ( nome ) ) ),
      usuario ( nome, email )
    `)
    .order('data_hora', { ascending: false });

  if (filtros.tipo_movimentacao) query = query.eq('tipo_movimentacao', filtros.tipo_movimentacao);
  if (filtros.id_leitor) query = query.eq('id_leitor', filtros.id_leitor);
  if (filtros.id_pacote) query = query.eq('id_pacote', filtros.id_pacote);
  if (filtros.dataInicio) query = query.gte('data_hora', filtros.dataInicio);
  if (filtros.dataFim) query = query.lte('data_hora', filtros.dataFim);
  if (filtros.limite) query = query.limit(filtros.limite);

  const { data, error } = await query;
  if (error) throw new Error(`Erro ao listar movimentações: ${error.message}`);
  return data;
};

export const registrarMovimentacao = async (tipo_movimentacao, id_pacote, id_leitor = null, id_usuario = null) => {
  const tiposValidos = ['ENTRADA', 'SAÍDA', 'TRANSFERÊNCIA', 'SEPARACAO'];
  if (!tiposValidos.includes(tipo_movimentacao)) {
    throw new Error(`Tipo de movimentação inválido. Use: ${tiposValidos.join(', ')}`);
  }

  const { data, error } = await supabase
    .from('movimentacao_estoque')
    .insert([{ tipo_movimentacao, id_pacote, id_leitor, id_usuario }])
    .select()
    .single();
  if (error) throw new Error(`Erro ao registrar movimentação: ${error.message}`);
  return data;
};

/**
 * Retorna o status atual de um pacote.
 */
export const buscarStatusPacote = async (id_pacote) => {
  const { data, error } = await supabase
    .from('pacote')
    .select('id_pacote, status')
    .eq('id_pacote', id_pacote)
    .single();
  if (error) throw new Error(`Erro ao buscar status do pacote: ${error.message}`);
  return data?.status ?? null;
};

/**
 * Atualiza o status de um pacote.
 * @param {number} id_pacote
 * @param {'EM_ESTOQUE'|'SEPARADO'|'EXPEDIDO'} novoStatus
 */
export const atualizarStatusPacote = async (id_pacote, novoStatus) => {
  const statusValidos = ['EM_ESTOQUE', 'SEPARADO', 'EXPEDIDO'];
  if (!statusValidos.includes(novoStatus)) {
    throw new Error(`Status de pacote inválido: ${novoStatus}. Use: ${statusValidos.join(', ')}`);
  }
  const { error } = await supabase
    .from('pacote')
    .update({ status: novoStatus })
    .eq('id_pacote', id_pacote);
  if (error) throw new Error(`Erro ao atualizar status do pacote: ${error.message}`);
};

// ─────────────────────────────────────────────
// LEITURA RFID RAW
// ─────────────────────────────────────────────

export const listarLeiturasRaw = async (filtros = {}) => {
  let query = supabase
    .from('leitura_rfid_raw')
    .select('id_leitura, epc, id_leitor, data_hora, rssi, leitor_rfid ( codigo_equipamento, localizacao )')
    .order('data_hora', { ascending: false });

  if (filtros.epc) query = query.ilike('epc', `%${filtros.epc}%`);
  if (filtros.id_leitor) query = query.eq('id_leitor', filtros.id_leitor);
  if (filtros.dataInicio) query = query.gte('data_hora', filtros.dataInicio);
  if (filtros.dataFim) query = query.lte('data_hora', filtros.dataFim);
  if (filtros.limite) query = query.limit(Number(filtros.limite));
  else query = query.limit(100); // Limite padrão

  const { data, error } = await query;
  if (error) throw new Error(`Erro ao listar leituras raw: ${error.message}`);
  return data;
};

export const buscarIdUsoAtivo = async (id_leitor) => {
  const { data, error } = await supabase.from('rfid_uso_leitor')
    .select('id_uso').eq('id_leitor', id_leitor).is('encerrado_em', null).maybeSingle();
  if (error) throw error;
  return data?.id_uso ?? null;
};

// A leitura bruta fica separada das operações concluídas, mas aponta a associação vigente.
export const inserirLeituraRaw = async (epc, id_leitor, rssi, id_uso_leitor = null) => {
  const { data, error } = await supabase
    .from('leitura_rfid_raw')
    .insert([{ epc, id_leitor, rssi, ...(id_uso_leitor ? { id_uso_leitor } : {}) }])
    .select('id_leitura, epc, id_leitor, data_hora, rssi')
    .single();
  if (error) throw new Error(`Erro ao inserir leitura raw: ${error.message}`);
  return data;
};
