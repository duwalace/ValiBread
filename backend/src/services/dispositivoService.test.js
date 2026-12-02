import { describe, expect, it, vi } from "vitest";
import { criarDispositivoService, obterCodigoErroRfid, obterStatusErroRfid } from "./dispositivoService.js";

const createSupabaseMock = () => ({
  rpc: vi.fn(),
  from: vi.fn(),
});
const selecao = { epc: "04A1F00B", idRfid: 8, idPacote: 10 };
const leitor = { id: 3 };

describe("dispositivoService", () => {
  it("delegates registration to one atomic database RPC", async () => {
    const supabase = createSupabaseMock();
    const resultado = { epc: "ABC", id_pacote: 10 };
    supabase.rpc.mockResolvedValue({ data: resultado, error: null });

    const service = criarDispositivoService(supabase);
    await expect(service.cadastrar({
      epc: "ABC",
      produto: "Farinha",
      quantidade: 4,
      setor: "A1",
      lote: "02",
    })).resolves.toEqual(resultado);

    expect(supabase.rpc).toHaveBeenCalledTimes(1);
    expect(supabase.rpc).toHaveBeenCalledWith("rfid_dispositivo_cadastrar", {
      p_epc: "ABC",
      p_produto: "Farinha",
      p_quantidade: 4,
      p_setor: "A1",
      p_lote: "02",
    });
  });

  it("propagates database errors instead of reporting success", async () => {
    const supabase = createSupabaseMock();
    const dbError = { message: "Falha ao inserir movimentação", code: "23514" };
    supabase.rpc.mockResolvedValue({ data: null, error: dbError });

    await expect(criarDispositivoService(supabase).registrarSaida({ ...selecao, idUso: 12 }, leitor))
      .rejects.toBe(dbError);
  });

  it("registra a saída em uma RPC com o pacote, o leitor e a associação", async () => {
    const supabase = createSupabaseMock();
    supabase.rpc.mockResolvedValue({ data: { ok: true }, error: null });
    await criarDispositivoService(supabase).registrarSaida({ ...selecao, idUso: 12 }, leitor);
    expect(supabase.rpc).toHaveBeenCalledExactlyOnceWith("rfid_dispositivo_registrar_saida", {
      p_epc: selecao.epc, p_id_rfid: 8, p_id_pacote: 10, p_id_leitor: 3, p_id_uso: 12,
    });
  });

  it("exclui o pacote logicamente em uma RPC que também grava a auditoria", async () => {
    const supabase = createSupabaseMock();
    supabase.rpc.mockResolvedValue({ data: { ok: true }, error: null });
    const contexto = { ip: "10.0.0.2", rota: "/api/rfid/dispositivo/excluir", metodo: "POST", user_agent: null };
    await criarDispositivoService(supabase).excluirPacote({ ...selecao, idUso: 12 }, leitor, contexto);
    expect(supabase.rpc).toHaveBeenCalledExactlyOnceWith("rfid_dispositivo_excluir_pacote", {
      p_epc: selecao.epc, p_id_rfid: 8, p_id_pacote: 10, p_id_leitor: 3, p_id_uso: 12, p_contexto: contexto,
    });
  });

  it("aceita apenas códigos de recusa conhecidos vindos do banco", () => {
    expect(obterCodigoErroRfid({ hint: "SEM_ASSOCIACAO" })).toBe("SEM_ASSOCIACAO");
    expect(obterCodigoErroRfid({ hint: "texto livre com detalhes" })).toBeUndefined();
    expect(obterCodigoErroRfid(null)).toBeUndefined();
  });

  it("maps expected database errors to HTTP statuses", () => {
    expect(obterStatusErroRfid({ code: "P0002" })).toBe(404);
    expect(obterStatusErroRfid({ code: "23505" })).toBe(409);
    expect(obterStatusErroRfid({ code: "55000" })).toBe(409);
    expect(obterStatusErroRfid({ code: "42501" })).toBe(403);
    expect(obterStatusErroRfid({ code: "22023" })).toBe(400);
    expect(obterStatusErroRfid({ code: "XX000" })).toBe(500);
  });
});
