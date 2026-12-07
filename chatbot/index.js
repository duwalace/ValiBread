/**
 * index.js — Core do ValiBread Chatbot
 *
 * Refatorado para exportar a lógica da sessão de chat em vez de usar readline.
 * Cada conexão WebSocket instanciará uma ChatbotSession.
 */

import {
  getMenuPrincipal,
  getMenuQuantidade,
  getMenuRisco,
  getMenuMovimentacao,
  getMenuMovimentacaoProduto,
  getMenuTipoMovimentacao,
  getMenuPerdas,
  getMenuPerdasPeriodo,
  getMenuFormatoExportacao,
  formatosExportacao,
  getErroMessage,
  getSucessoMessage,
  getInfoMessage,
} from './menuManager.js';

import {
  listarProdutos,
  contarPacotesPorProduto,
  resumoQuantidadeTodosProdutos,
  buscarLotesEmRisco,
  contarEntradasSaidasGeral,
  buscarMovimentacoesFiltradas,
  resumoEntradasSaidasPorProduto,
  buscarPerdas,
  resumoPerdas,
} from './queries.js';

import { gerarExportacao } from './exporter.js';

// As datas vêm do banco com fuso (timestamptz). Um valor antigo sem fuso está em UTC.
// A data é sempre mostrada no horário de Brasília, seja qual for o fuso do servidor.
const dataHoraBrasilia = (valor) => {
  if (!valor) return '-';
  const texto = String(valor);
  const data = new Date(/(Z|[+-]\d{2}:?\d{2})$/i.test(texto) ? texto : `${texto}Z`);
  return Number.isNaN(data.getTime()) ? '-' : data.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
};

let produtosCached = null;
let produtosCacheTimestamp = null;
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutos

export const getProdutos = async () => {
  const agora = Date.now();
  if (!produtosCached || !produtosCacheTimestamp || (agora - produtosCacheTimestamp > CACHE_TTL_MS)) {
    produtosCached = await listarProdutos();
    produtosCacheTimestamp = agora;
  }
  return produtosCached;
};

export class ChatbotSession {
  constructor(socket, id_usuario) {
    this.socket = socket;
    this.id_usuario = id_usuario;
    this.state = {
      menu: 'principal',
      produtosDisponiveis: [],
      produtoSelecionado: null,
      tipoMovimentacao: null,
      diasRiscoSelecionado: null, // período selecionado no menu de risco (3, 5 ou 7)
    };
    this.opcoesAtuais = getMenuPrincipal().options;
    this.opcoesAntesDeExportar = null;
  }

  setMenu(menu) {
    this.state.menu = menu;
  }

  voltarMenuPrincipal() {
    this.state.menu = 'principal';
    this.state.produtosDisponiveis = [];
    this.state.produtoSelecionado = null;
    this.state.tipoMovimentacao = null;
    this.state.diasRiscoSelecionado = null;
    this.opcoesAntesDeExportar = null;
  }

  async processarEntrada(entrada) {
    try {
      let formato;
      if (this.opcoesAntesDeExportar) {
        formato = formatosExportacao.get(entrada);
        if (entrada !== '0' && !formato) {
          return { ...getErroMessage(), options: this.opcoesAtuais };
        }
        this.opcoesAtuais = this.opcoesAntesDeExportar;
        this.opcoesAntesDeExportar = null;
        if (entrada === '0') {
          return { message: 'Exportação cancelada.', options: this.opcoesAtuais };
        }
        entrada = '*';
      } else if (entrada === '*' && this.opcoesAtuais.some(({ key }) => key === '*')) {
        const menu = getMenuFormatoExportacao();
        this.opcoesAntesDeExportar = this.opcoesAtuais;
        this.opcoesAtuais = menu.options;
        return menu;
      }

      let result = null;
      switch (this.state.menu) {
        case 'principal':
          result = await this.handleMenuPrincipal(entrada);
          break;
        case 'quantidade':
          result = await this.handleMenuQuantidade(entrada, formato);
          break;
        case 'risco':
          result = await this.handleMenuRisco(entrada, formato);
          break;
        case 'movimentacao':
          result = await this.handleMenuMovimentacao(entrada, formato);
          break;
        case 'movimentacao_produto':
          result = await this.handleMenuMovimentacaoProduto(entrada);
          break;
        case 'movimentacao_tipo':
          result = await this.handleMenuMovimentacaoTipo(entrada, formato);
          break;
        case 'perdas':
          result = await this.handleMenuPerdas(entrada, formato);
          break;
        case 'perdas_periodo':
          result = await this.handleMenuPerdasPeriodo(entrada);
          break;
        default:
          this.voltarMenuPrincipal();
          result = getMenuPrincipal();
      }
      if (result.options?.length) this.opcoesAtuais = result.options;
      return { ...result, options: this.opcoesAtuais };
    } catch (err) {
      console.error('Erro na sessão:', err);
      this.voltarMenuPrincipal();
      this.opcoesAtuais = getMenuPrincipal().options;
      return {
        ...getErroMessage('Não foi possível concluir a consulta. Escolha uma opção para tentar novamente.'),
        options: this.opcoesAtuais,
      };
    }
  }

  iniciar() {
    return getMenuPrincipal();
  }

  async exportarRelatorio(dados, nomeArquivo, titulo, formato) {
    const exportacao = await gerarExportacao(dados, nomeArquivo, titulo, this.id_usuario, formato);
    return {
      ...getSucessoMessage(`Relatório em ${formato} gerado com sucesso!`),
      exportacao,
    };
  }

  async handleMenuPrincipal(entrada) {
    switch (entrada) {
      case '0':
        this.voltarMenuPrincipal();
        return { message: 'Sessão reiniciada.', options: getMenuPrincipal().options };
      case '1':
        this.state.produtosDisponiveis = await getProdutos();
        this.setMenu('quantidade');
        return getMenuQuantidade(this.state.produtosDisponiveis);
      case '2':
        this.setMenu('risco');
        return getMenuRisco();
      case '3':
        this.setMenu('movimentacao');
        return getMenuMovimentacao();
      case '4':
        this.setMenu('perdas');
        return getMenuPerdas();
      default:
        return getErroMessage();
    }
  }

  async handleMenuQuantidade(entrada, formato) {
    const produtos = this.state.produtosDisponiveis;

    if (entrada === '0') {
      this.voltarMenuPrincipal();
      return getMenuPrincipal();
    }

    if (entrada === '*') {
      const dados = await resumoQuantidadeTodosProdutos();
      if (dados.length === 0) {
        return getInfoMessage('Nenhum produto com estoque ativo encontrado.');
      }
      return this.exportarRelatorio(dados, 'quantidade_todos_produtos', 'Quantidade por Produto', formato);
    }

    const indice = parseInt(entrada, 10) - 1;
    if (isNaN(indice) || indice < 0 || indice >= produtos.length) {
      return getErroMessage();
    }

    const produto = produtos[indice];
    const resultado = await contarPacotesPorProduto(produto.id_produto);
    
    let msg = `📦 ${produto.nome}\n`;
    msg += `Total em estoque (ativo): ${resultado.total} pacotes\n`;
    msg += `├─ EM_ESTOQUE : ${resultado.em_estoque} pacotes\n`;
    msg += `└─ SEPARADO   : ${resultado.separado} pacotes`;

    return { message: msg, options: getMenuQuantidade(produtos).options };
  }

  async handleMenuRisco(entrada, formato) {
    const faixasMap = { '1': 3, '2': 5, '3': 7 };

    if (entrada === '0') {
      this.voltarMenuPrincipal();
      return getMenuPrincipal();
    }

    if (entrada === '*') {
      // Usa o período que o usuário escolheu; se ainda não escolheu, usa 7 como padrão
      const diasParaExportar = this.state.diasRiscoSelecionado ?? 7;
      const dados = await buscarLotesEmRisco(diasParaExportar);
      if (dados.length === 0) {
        return getInfoMessage(`Nenhum lote em risco nos próximos ${diasParaExportar} dias.`);
      }
      return this.exportarRelatorio(
        dados,
        `risco_vencimento_${diasParaExportar}_dias`,
        `Produtos em Risco (${diasParaExportar} dias)`,
        formato,
      );
    }

    const dias = faixasMap[entrada];
    if (!dias) return getErroMessage();

    // Salva o período selecionado para uso na exportação
    this.state.diasRiscoSelecionado = dias;

    const dados = await buscarLotesEmRisco(dias);

    if (dados.length === 0) {
      return { message: `ℹ️ Nenhum lote vencendo nos próximos ${dias} dias. ✨`, options: getMenuRisco(dias).options };
    }

    let msg = `⚠️ Lotes Vencendo em até ${dias} dias (${dados.length} lote(s))\n\n`;
    dados.forEach((d) => {
      const flag = d.dias_restantes <= 1 ? '🔴' : d.dias_restantes <= 3 ? '🟠' : '🟡';
      msg += `${flag} ${d.produto} | Lote: ${d.codigo_lote} | Validade: ${d.data_validade} | ${d.dias_restantes} dias restantes\n`;
    });

    return { message: msg.trim(), options: getMenuRisco(dias).options };
  }

  async handleMenuMovimentacao(entrada, formato) {
    if (entrada === '0') {
      this.voltarMenuPrincipal();
      return getMenuPrincipal();
    }

    if (entrada === '*') {
      const dados = await resumoEntradasSaidasPorProduto();
      if (dados.length === 0) return getInfoMessage('Nenhuma movimentação registrada.');
      return this.exportarRelatorio(dados, 'entradas_saidas_por_produto', 'Entradas e Saídas', formato);
    }

    if (entrada === '1') {
      const totais = await contarEntradasSaidasGeral();
      let msg = `🔄 Movimentações — Totais Gerais\n\n`;
      msg += `Total de Entradas: ${totais.total_entradas}\n`;
      msg += `Total de Saídas: ${totais.total_saidas}\n`;
      msg += `Total Geral: ${totais.total_geral}`;
      return { message: msg, options: getMenuMovimentacao().options };
    }

    if (entrada === '2') {
      this.state.produtosDisponiveis = await getProdutos();
      this.setMenu('movimentacao_produto');
      return getMenuMovimentacaoProduto(this.state.produtosDisponiveis);
    }

    return getErroMessage();
  }

  async handleMenuMovimentacaoProduto(entrada) {
    const produtos = this.state.produtosDisponiveis;

    if (entrada === '0') {
      this.setMenu('movimentacao');
      return getMenuMovimentacao();
    }

    const indice = parseInt(entrada, 10) - 1;
    if (isNaN(indice) || indice < 0 || indice >= produtos.length) {
      return getErroMessage();
    }

    const produto = produtos[indice];
    this.state.produtoSelecionado = produto;
    this.state.tipoMovimentacao = null;
    this.setMenu('movimentacao_tipo');
    return getMenuTipoMovimentacao(produto.nome);
  }

  async handleMenuMovimentacaoTipo(entrada, formato) {
    const produto = this.state.produtoSelecionado;
    const tiposMap = { '1': 'ENTRADA', '2': 'SAÍDA', '3': 'TODOS' };

    if (entrada === '0') {
      this.setMenu('movimentacao_produto');
      return getMenuMovimentacaoProduto(this.state.produtosDisponiveis);
    }

    if (entrada === '*') {
      const tipo = this.state.tipoMovimentacao || 'TODOS';
      const dados = await buscarMovimentacoesFiltradas(produto.id_produto, tipo);
      const dadosFlat = dados.map((m) => ({
        produto: m.pacote?.lote?.produto?.nome ?? produto.nome,
        lote: m.pacote?.lote?.codigo_lote ?? '-',
        tipo: m.tipo_movimentacao,
        data_hora: dataHoraBrasilia(m.data_hora),
      }));

      if (dadosFlat.length === 0) return getInfoMessage('Nenhuma movimentação encontrada para este filtro.');
      
      return this.exportarRelatorio(dadosFlat, `movimentacao_${produto.nome}_${tipo}`, `${produto.nome} - ${tipo}`, formato);
    }

    const tipo = tiposMap[entrada];
    if (!tipo) return getErroMessage();

    this.state.tipoMovimentacao = tipo;
    const dados = await buscarMovimentacoesFiltradas(produto.id_produto, tipo);

    let msg = `🔄 ${produto.nome} — ${tipo} (${dados.length} registros)\n\n`;
    if (dados.length === 0) {
      msg = `ℹ️ Nenhuma movimentação encontrada.`;
    } else {
      dados.slice(0, 10).forEach((m) => {
        msg += `${dataHoraBrasilia(m.data_hora)} | Lote: ${m.pacote?.lote?.codigo_lote ?? '-'} | ${m.tipo_movimentacao}\n`;
      });
      if (dados.length > 10) {
        msg += `... e mais ${dados.length - 10} registros. Use [*] para exportar tudo.`;
      }
    }

    return { message: msg.trim(), options: getMenuTipoMovimentacao(produto.nome).options };
  }

  async handleMenuPerdas(entrada, formato) {
    if (entrada === '0') {
      this.voltarMenuPrincipal();
      return getMenuPrincipal();
    }

    if (entrada === '1') {
      const resumo = await resumoPerdas();
      const perdas = await buscarPerdas();

      if (perdas.length === 0) {
        return getInfoMessage('Nenhuma perda registrada. 🎉');
      }

      let msg = `🗑️ Perdas — Resumo por Produto\n\n`;
      resumo.forEach((r) => {
        const ultima = new Date(r.ultima_perda).toLocaleDateString('pt-BR');
        msg += `${r.produto} | ${r.total_perdas} pacote(s) | Última: ${ultima}\n`;
      });
      msg += `\nTOTAL GERAL: ${perdas.length} pacotes perdidos`;

      return { message: msg, options: getMenuPerdas().options };
    }

    if (entrada === '2') {
      this.setMenu('perdas_periodo');
      return getMenuPerdasPeriodo();
    }

    if (entrada === '*') {
      const perdas = await buscarPerdas();
      if (perdas.length === 0) {
        return getInfoMessage('Nenhuma perda registrada para exportar. 🎉');
      }

      const dadosFlat = perdas.map((a) => ({
        produto: a.lote?.produto?.nome ?? 'Desconhecido',
        lote: a.lote?.codigo_lote ?? '-',
        data_validade: a.lote?.data_validade ?? '-',
        status_pacote: a.status_pacote ?? '-',
        mensagem: a.mensagem ?? '-',
        data_perda: new Date(a.data_hora).toLocaleDateString('pt-BR'),
      }));
      return this.exportarRelatorio(dadosFlat, 'perdas', 'Perdas', formato);
    }

    return getErroMessage();
  }

  async handleMenuPerdasPeriodo(entrada) {
    const periodosMap = { '1': 7, '2': 30, '3': null };

    if (entrada === '0') {
      this.setMenu('perdas');
      return getMenuPerdas();
    }

    const dias = periodosMap[entrada];
    if (dias === undefined) return getErroMessage();

    const todasPerdas = await buscarPerdas();
    
    let perdasFiltradas = todasPerdas;
    if (dias !== null) {
      const limite = new Date();
      limite.setDate(limite.getDate() - dias);
      perdasFiltradas = todasPerdas.filter(p => new Date(p.data_hora) >= limite);
    }

    if (perdasFiltradas.length === 0) {
      const msgDias = dias ? `nos últimos ${dias} dias` : 'no total';
      return { message: `ℹ️ Nenhuma perda registrada ${msgDias}. 🎉`, options: getMenuPerdasPeriodo().options };
    }

    const periodoStr = dias ? `Últimos ${dias} dias` : 'Todas';
    let msg = `📅 Perdas Detalhadas — ${periodoStr} (${perdasFiltradas.length} pacotes)\n\n`;
    
    // Mostra os 10 mais recentes
    perdasFiltradas.slice(0, 10).forEach((p) => {
      const dataStr = new Date(p.data_hora).toLocaleDateString('pt-BR');
      msg += `${dataStr} | ${p.lote?.produto?.nome ?? 'Desconhecido'} | Lote: ${p.lote?.codigo_lote ?? '-'}\n`;
    });
    
    if (perdasFiltradas.length > 10) {
      msg += `... e mais ${perdasFiltradas.length - 10} pacotes. Volte ao menu de perdas para exportar todas as perdas.`;
    }

    return { message: msg.trim(), options: getMenuPerdasPeriodo().options };
  }
}
