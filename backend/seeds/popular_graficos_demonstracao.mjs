// Prévia: node backend/seeds/popular_graficos_demonstracao.mjs
// Aplicação: node backend/seeds/popular_graficos_demonstracao.mjs --aplicar
import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)), quiet: true });

const catalogoDemo = [
  { id: 101, nome: 'Pão Francês Congelado', validade: 2, pacotes: 8, separados: 2 },
  { id: 102, nome: 'Pão de Queijo Cru Congelado', validade: 5, pacotes: 6, separados: 1 },
  { id: 103, nome: 'Biscoito Amanteigado', validade: 7, pacotes: 10, separados: 2 },
  { id: 104, nome: 'Pão de Leite Embalado', validade: -2, pacotes: 4, separados: 0 },
  { id: 105, nome: 'Pão de Hambúrguer Embalado', validade: -5, pacotes: 3, separados: 0 },
  { id: 106, nome: 'Bisnaguinha Embalada', validade: -9, pacotes: 2, separados: 0 },
  { id: 107, nome: 'Pão de Hot Dog Embalado', validade: 11, pacotes: 12, separados: 4 },
];
const movimentoSemanal = [
  { entradas: 7, saidas: 3 },
  { entradas: 11, saidas: 7 },
  { entradas: 8, saidas: 5 },
  { entradas: 13, saidas: 9 },
  { entradas: 6, saidas: 4 },
  { entradas: 4, saidas: 2 },
];
const pacotesComEtiqueta = [
  { produto: 101, numero: '01' },
  { produto: 102, numero: '02' },
  { produto: 103, numero: '03' },
  { produto: 107, numero: '05' },
];
const fuso = 'America/Sao_Paulo';
const calendario = new Intl.DateTimeFormat('en-CA', {
  timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit',
});

function adicionarDias(data, dias) {
  const dia = new Date(`${data}T00:00:00Z`);
  dia.setUTCDate(dia.getUTCDate() + dias);
  return dia.toISOString().slice(0, 10);
}

function timestamp(data, segundos = '00') {
  return `${data}T03:00:${segundos}Z`; // Meia-noite de Brasília, em UTC.
}

function planejarLotes(data, produtos) {
  const prefixo = `DEMO-GRAF-${data.replaceAll('-', '')}`;
  const lotes = catalogoDemo.map(produto => {
    const validade = adicionarDias(data, produto.validade);
    const fabricacao = adicionarDias(validade, -produtos.get(produto.id).prazo_validade_dias);
    return {
      codigo_lote: `${prefixo}-P${produto.id}`,
      id_produto: produto.id,
      data_fabricacao: fabricacao,
      data_validade: validade,
      pacotes: produto.pacotes,
      separados: produto.separados,
      expedidos: 0,
      entrada: timestamp(fabricacao),
    };
  });

  for (let inicio = `${data.slice(0, 7)}-01`, semana = 0; inicio <= data; semana++) {
    const diaSemana = new Date(`${inicio}T00:00:00Z`).getUTCDay();
    const domingo = adicionarDias(inicio, (7 - diaSemana) % 7);
    const fim = domingo < data ? domingo : data;
    const produto = catalogoDemo[semana % 3];
    const { entradas, saidas } = movimentoSemanal[semana];
    lotes.push({
      codigo_lote: `${prefixo}-S${semana + 1}`,
      id_produto: produto.id,
      data_fabricacao: inicio,
      data_validade: adicionarDias(inicio, produtos.get(produto.id).prazo_validade_dias),
      pacotes: entradas,
      separados: 0,
      expedidos: saidas,
      entrada: timestamp(inicio),
      saida: timestamp(fim, '01'),
    });
    inicio = adicionarDias(fim, 1);
  }
  return lotes;
}

async function consultar(operacao, consulta) {
  const { data, error } = await consulta;
  if (error) throw new Error(`${operacao} (${error.code}): ${error.message}`);
  return data;
}

function indexarPor(registros, campo) {
  const indice = new Map();
  for (const registro of registros) {
    const chave = registro[campo];
    if (indice.has(chave)) throw new Error(`Identificador de demonstração duplicado: ${chave}.`);
    indice.set(chave, registro);
  }
  return indice;
}

async function registrarEtiquetas(db, etiquetas, pacotes) {
  const vinculos = etiquetas.map(({ epc, lote_fabricacao }) => ({
    epc,
    id_pacote: pacotes.get(lote_fabricacao).id_pacote,
    status: 'ATIVO',
  }));
  const epcs = vinculos.map(vinculo => vinculo.epc);
  const idsPacotes = vinculos.map(vinculo => vinculo.id_pacote);
  const consultarEtiquetas = () => consultar('Consultar etiquetas de demonstração', db.from('rfid_etiqueta')
    .select('epc,id_pacote').or(`epc.in.(${epcs.join(',')}),id_pacote.in.(${idsPacotes.join(',')})`));
  const existentes = await consultarEtiquetas();
  const porEpc = indexarPor(existentes, 'epc');
  const novos = vinculos.filter(vinculo => !porEpc.has(vinculo.epc));
  if (vinculos.some(vinculo => {
    const cadastro = porEpc.get(vinculo.epc);
    return cadastro && cadastro.id_pacote !== vinculo.id_pacote;
  }) || novos.some(vinculo => existentes.some(cadastro => cadastro.id_pacote === vinculo.id_pacote))) {
    throw new Error('Um EPC ou pacote de demonstração já tem uma associação diferente.');
  }
  if (novos.length) {
    await consultar('Inserir etiquetas de demonstração', db.from('rfid_etiqueta').insert(novos));
  }
  const verificados = indexarPor(await consultarEtiquetas(), 'epc');
  if (vinculos.some(vinculo => verificados.get(vinculo.epc)?.id_pacote !== vinculo.id_pacote)) {
    throw new Error('As etiquetas gravadas diferem das associações planejadas.');
  }
  return novos.length;
}

async function popular({ aplicar }) {
  const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);
  const produtos = indexarPor(await consultar('Conferir catálogo', db
    .from('produto').select('id_produto,nome,prazo_validade_dias')), 'id_produto');
  if (produtos.size !== catalogoDemo.length || catalogoDemo.some(produto => {
    const registro = produtos.get(produto.id);
    return registro?.nome !== produto.nome || registro.prazo_validade_dias < 14;
  })) {
    throw new Error('O catálogo do banco não corresponde ao catálogo de demonstração.');
  }

  const hoje = calendario.format(new Date());
  const mes = hoje.slice(0, 7).replace('-', '');
  const existentes = await consultar('Consultar lotes de demonstração', db.from('lote')
    .select('id_lote,codigo_lote,id_produto').like('codigo_lote', `DEMO-GRAF-${mes}%`));
  const datas = [...new Set(existentes.map(lote => lote.codigo_lote.match(/^DEMO-GRAF-(\d{4})(\d{2})(\d{2})-[PS]\d+$/)?.slice(1).join('-')))];
  if (datas.length > 1 || (datas.length === 1 && (!datas[0] || datas[0] > hoje))) {
    throw new Error('Os lotes de demonstração existentes têm datas incompatíveis.');
  }

  const referencia = datas[0] ?? hoje;
  const dataCompacta = referencia.replaceAll('-', '');
  const etiquetas = pacotesComEtiqueta.map(({ produto, numero }) => ({
    epc: `D3A0${dataCompacta}${String(produto).padStart(12, '0')}`,
    lote_fabricacao: `DEMO-GRAF-${dataCompacta}-P${produto}-${numero}`,
  }));
  const planos = planejarLotes(referencia, produtos);
  const codigos = new Set(planos.map(lote => lote.codigo_lote));
  const lotesPorCodigo = indexarPor(existentes, 'codigo_lote');
  if (existentes.some(lote => !codigos.has(lote.codigo_lote)) || planos.some(plano => {
    const lote = lotesPorCodigo.get(plano.codigo_lote);
    return lote && lote.id_produto !== plano.id_produto;
  })) {
    throw new Error('Há códigos de lote de demonstração vinculados a registros diferentes do plano.');
  }

  const totalPacotes = planos.reduce((total, plano) => total + plano.pacotes, 0);
  const totalSaidas = planos.reduce((total, plano) => total + plano.expedidos, 0);
  const totalSeparados = planos.reduce((total, plano) => total + plano.separados, 0);
  const previsto = {
    referencia, lotes: planos.length, pacotes: totalPacotes, ativos: totalPacotes - totalSaidas,
    separados: totalSeparados, entradas: totalPacotes, saidas: totalSaidas, epcs: etiquetas.map(etiqueta => etiqueta.epc),
  };
  if (!aplicar) {
    console.log(JSON.stringify({ prevista: previsto }, null, 2));
    return;
  }

  const lotesNovos = planos.filter(plano => !lotesPorCodigo.has(plano.codigo_lote)).map(plano => ({
    codigo_lote: plano.codigo_lote,
    id_produto: plano.id_produto,
    data_fabricacao: plano.data_fabricacao,
    data_validade: plano.data_validade,
    status: 'Ativo',
  }));
  if (lotesNovos.length) {
    const lotes = await consultar('Inserir lotes de demonstração', db.from('lote')
      .insert(lotesNovos).select('id_lote,codigo_lote'));
    lotes.forEach(lote => lotesPorCodigo.set(lote.codigo_lote, lote));
  }

  const pacotesPlanejados = planos.flatMap(plano => Array.from({ length: plano.pacotes }, (_, i) => ({
    id_lote: lotesPorCodigo.get(plano.codigo_lote).id_lote,
    lote_fabricacao: `${plano.codigo_lote}-${String(i + 1).padStart(2, '0')}`,
    data_fabricacao: plano.data_fabricacao,
    status: i < plano.expedidos ? 'EXPEDIDO' : i < plano.expedidos + plano.separados ? 'SEPARADO' : 'EM_ESTOQUE',
    quantidade: 6 + (i % 4) * 2,
    setor: 'Demonstração',
    entrada: plano.entrada,
    saida: i < plano.expedidos ? plano.saida : null,
  })));
  const idsLotes = [...lotesPorCodigo.values()].map(lote => lote.id_lote);
  const prefixo = `DEMO-GRAF-${dataCompacta}-%`;
  const consultarPacotes = () => consultar('Consultar pacotes de demonstração', db.from('pacote')
    .select('id_pacote,id_lote,lote_fabricacao,status')
    .in('id_lote', idsLotes).like('lote_fabricacao', prefixo));
  const pacotesExistentes = indexarPor(await consultarPacotes(), 'lote_fabricacao');
  const pacotesNovos = pacotesPlanejados
    .filter(pacote => !pacotesExistentes.has(pacote.lote_fabricacao))
    .map(({ entrada, saida, ...pacote }) => pacote);
  if (pacotesNovos.length) {
    await consultar('Inserir pacotes de demonstração', db.from('pacote').insert(pacotesNovos));
  }

  const pacotesCriados = indexarPor(await consultarPacotes(), 'lote_fabricacao');
  const movimentos = pacotesPlanejados.flatMap(pacote => {
    const registrado = pacotesCriados.get(pacote.lote_fabricacao);
    if (registrado?.id_lote !== pacote.id_lote) {
      throw new Error(`Pacote de demonstração não conferido: ${pacote.lote_fabricacao}.`);
    }
    const id_pacote = registrado.id_pacote;
    return [
      { id_pacote, tipo_movimentacao: 'Entrada', data_hora: pacote.entrada },
      ...(pacote.saida ? [{ id_pacote, tipo_movimentacao: 'Saída', data_hora: pacote.saida }] : []),
    ];
  });
  const idsPacotes = [...pacotesCriados.values()].map(pacote => pacote.id_pacote);
  const consultarMovimentos = () => consultar('Consultar movimentações de demonstração', db
    .from('movimentacao_estoque').select('id_pacote,tipo_movimentacao,data_hora').in('id_pacote', idsPacotes));
  // O banco devolve "...+00:00" e o seed usa "...Z": compara pelo instante, não pelo texto.
  const instante = valor => Date.parse(/(Z|[+-]\d{2}:?\d{2})$/i.test(valor) ? valor : `${valor}Z`);
  const chaveMovimento = movimento => [movimento.id_pacote, movimento.tipo_movimentacao, instante(movimento.data_hora)].join('|');
  const movimentosExistentes = new Set((await consultarMovimentos()).map(chaveMovimento));
  const movimentosNovos = movimentos.filter(movimento => !movimentosExistentes.has(chaveMovimento(movimento)));
  if (movimentosNovos.length) {
    await consultar('Inserir movimentações de demonstração', db.from('movimentacao_estoque').insert(movimentosNovos));
  }

  const chavesPlanejadas = new Set(movimentos.map(chaveMovimento));
  const movimentosVerificados = (await consultarMovimentos()).filter(movimento => chavesPlanejadas.has(chaveMovimento(movimento)));
  if (movimentosVerificados.length !== movimentos.length ||
      new Set(movimentosVerificados.map(chaveMovimento)).size !== chavesPlanejadas.size) {
    throw new Error('As movimentações gravadas diferem do conjunto planejado.');
  }
  const etiquetasInseridas = await registrarEtiquetas(db, etiquetas, pacotesCriados);
  const ativos = [...pacotesCriados.values()].filter(pacote => ['EM_ESTOQUE', 'SEPARADO'].includes(pacote.status));
  console.log(JSON.stringify({
    verificada: {
      ...previsto,
      pacotes: pacotesCriados.size,
      ativos: ativos.length,
      separados: ativos.filter(pacote => pacote.status === 'SEPARADO').length,
      entradas: movimentosVerificados.filter(movimento => movimento.tipo_movimentacao === 'Entrada').length,
      saidas: movimentosVerificados.filter(movimento => movimento.tipo_movimentacao === 'Saída').length,
    },
    inseridos: {
      lotes: lotesNovos.length, pacotes: pacotesNovos.length, movimentos: movimentosNovos.length, etiquetas: etiquetasInseridas,
    },
  }, null, 2));
}

popular({ aplicar: process.argv.includes('--aplicar') }).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
