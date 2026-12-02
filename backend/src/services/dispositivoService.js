/**
 * Operações RFID do leitor físico executadas no PostgreSQL por funções transacionais.
 * O cliente Supabase apenas invoca a RPC; não há sequência de writes no Node.
 */
import { escolherEtiquetaAtual } from './etiquetaAtual.js';

export const criarDispositivoService = (supabase) => ({
  async cadastrar({ epc, produto, quantidade, setor, lote }) {
    const { data, error } = await supabase.rpc("rfid_dispositivo_cadastrar", {
      p_epc: epc,
      p_produto: produto,
      p_quantidade: quantidade,
      p_setor: setor,
      p_lote: lote,
    });
    if (error) throw error;
    return data;
  },

  async consultar(epc) {
    const { data, error } = await supabase
      .from("rfid_etiqueta")
      .select(`
        id_rfid,
        epc,
        pacote (
          id_pacote,
          status,
          quantidade,
          setor,
          lote_fabricacao,
          local_armazenamento ( codigo, localizacao ),
          lote (
            codigo_lote,
            data_validade,
            produto ( nome )
          ),
          movimentacao_estoque ( data_hora )
        )
      `)
      .eq("epc", epc)
      .ilike("pacote.movimentacao_estoque.tipo_movimentacao", "Entrada")
      .order("data_hora", { referencedTable: "pacote.movimentacao_estoque", ascending: true })
      .limit(1, { referencedTable: "pacote.movimentacao_estoque" });

    if (error) throw error;
    // Etiqueta reutilizada: mostra o pacote atual, não um que já saiu do estoque.
    return escolherEtiquetaAtual(data);
  },

  /** Envio do leitor aguardando confirmação no painel (a etiqueta ainda não tem pacote). */
  async buscarEnvioPendente(epc) {
    const { data, error } = await supabase.from("cadastro_rfid_pendente")
      .select("id,id_leitor").eq("epc", epc).maybeSingle();
    if (error) throw error;
    return data;
  },

  /**
   * Associação vigente do leitor, com o perfil atual do funcionário e a autorização
   * de exclusão do dispositivo. A decisão final é sempre refeita na transação.
   */
  async buscarUsoAtivo(idLeitor) {
    const { data, error } = await supabase.from("rfid_uso_leitor")
      .select("id_uso,id_usuario,operador,setor,funcionario:usuario!rfid_uso_leitor_id_usuario_fkey(ativo,perfil!fk_usuario_perfil(nome))")
      .eq("id_leitor", idLeitor).is("encerrado_em", null).maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const { funcionario, ...uso } = data;
    return { ...uso, funcionario_ativo: funcionario?.ativo === true, perfil: funcionario?.perfil?.nome ?? null };
  },

  async buscarPermissaoExclusao(idLeitor) {
    const { data, error } = await supabase.from("rfid_dispositivo_credencial")
      .select("permite_exclusao").eq("id_leitor", idLeitor).maybeSingle();
    if (error) throw error;
    return data?.permite_exclusao === true;
  },

  async registrarSaida({ epc, idRfid, idPacote, idUso }, leitor) {
    const { data, error } = await supabase.rpc("rfid_dispositivo_registrar_saida", {
      p_epc: epc, p_id_rfid: idRfid, p_id_pacote: idPacote, p_id_leitor: leitor.id, p_id_uso: idUso,
    });
    if (error) throw error;
    return data;
  },

  async excluirPacote({ epc, idRfid, idPacote, idUso }, leitor, contexto) {
    const { data, error } = await supabase.rpc("rfid_dispositivo_excluir_pacote", {
      p_epc: epc, p_id_rfid: idRfid, p_id_pacote: idPacote, p_id_leitor: leitor.id, p_id_uso: idUso,
      p_contexto: contexto,
    });
    if (error) throw error;
    return data;
  },

  async excluir(epc) {
    const { data, error } = await supabase.rpc("rfid_etiqueta_excluir_segura", {
      p_epc: epc,
    });
    if (error) throw error;
    return data;
  },
});

export const obterStatusErroRfid = (error) => {
  if (error?.code === "P0002") return 404;
  if (error?.code === "42501") return 403;
  if (error?.code === "23505" || error?.code === "55000") return 409;
  if (error?.code === "22023" || error?.code === "23514") return 400;
  return 500;
};

// Código estável enviado pelo banco no HINT (ex.: SEM_ASSOCIACAO). O firmware usa esse valor no LCD.
export const obterCodigoErroRfid = (error) =>
  typeof error?.hint === "string" && /^[A-Z_]{3,40}$/.test(error.hint) ? error.hint : undefined;

/** Contexto da requisição gravado pela auditoria transacional do banco. */
export const contextoRequisicao = (req) => ({
  ip: req.ip ?? null,
  user_agent: req.get?.("user-agent")?.slice(0, 500) ?? null,
  rota: (req.originalUrl || req.path || "").split("?")[0].slice(0, 500),
  metodo: req.method,
});
