/**
 * Operações RFID compostas executadas no PostgreSQL por funções transacionais.
 * O cliente Supabase apenas invoca a RPC; não há sequência de writes no Node.
 */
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
        epc,
        status,
        pacote (
          id_pacote,
          status,
          quantidade,
          setor,
          local_armazenamento ( codigo, localizacao ),
          lote (
            id_lote,
            codigo_lote,
            produto ( id_produto, nome )
          )
        )
      `)
      .eq("epc", epc)
      .maybeSingle();

    if (error) throw error;
    return data;
  },

  async registrarSaida(epc) {
    const { data, error } = await supabase.rpc("rfid_dispositivo_saida", {
      p_epc: epc,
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
  if (error?.code === "23505") return 409;
  if (error?.code === "22023" || error?.code === "23514") return 400;
  return 500;
};
