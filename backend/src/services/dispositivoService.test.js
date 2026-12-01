import { describe, expect, it, vi } from "vitest";
import { criarDispositivoService, obterStatusErroRfid } from "./dispositivoService.js";

const createSupabaseMock = () => ({
  rpc: vi.fn(),
  from: vi.fn(),
});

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

    await expect(criarDispositivoService(supabase).registrarSaida("ABC"))
      .rejects.toBe(dbError);
  });

  it("uses one RPC for exit and one RPC for deletion", async () => {
    const supabase = createSupabaseMock();
    supabase.rpc.mockResolvedValue({ data: { ok: true }, error: null });
    const service = criarDispositivoService(supabase);

    await service.registrarSaida("ABC");
    await service.excluir("ABC");

    expect(supabase.rpc).toHaveBeenNthCalledWith(1, "rfid_dispositivo_saida", { p_epc: "ABC" });
    expect(supabase.rpc).toHaveBeenNthCalledWith(2, "rfid_etiqueta_excluir_segura", { p_epc: "ABC" });
  });

  it("maps expected database errors to HTTP statuses", () => {
    expect(obterStatusErroRfid({ code: "P0002" })).toBe(404);
    expect(obterStatusErroRfid({ code: "23505" })).toBe(409);
    expect(obterStatusErroRfid({ code: "22023" })).toBe(400);
    expect(obterStatusErroRfid({ code: "XX000" })).toBe(500);
  });
});
