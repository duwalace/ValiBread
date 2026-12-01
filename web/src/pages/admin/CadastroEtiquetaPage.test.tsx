import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CadastroEtiquetaPage } from "./CadastroEtiquetaPage";
import type { RfidScan } from "@/lib/adminService";

const { socket } = vi.hoisted(() => ({
  socket: {
    on: vi.fn(),
    disconnect: vi.fn(),
    io: { on: vi.fn() },
  },
}));

vi.mock("socket.io-client", () => ({ io: () => socket }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "1" } }) }));
vi.mock("@/lib/adminService", () => ({
  fetchProdutos: async () => [],
  fetchLocais: async () => [],
  fetchMeusCadastrosRfid: async () => [],
  fetchLeitoresVinculadosRfid: async () => [{ id_leitor: 1, online: true, codigo_equipamento: "RFID-ENT-001" }],
  consultarEpcAvulso: vi.fn(),
  cadastrarEtiquetaRfid: vi.fn(),
  fetchCadastrosLeitor: async () => [{
    id: "envio-do-leitor",
    epc: "04010203",
    id_produto: 1,
    produto: { nome: "Pão de forma" },
    quantidade: 2,
    lote: "01",
    recebido_em: "2026-11-30T12:00:00Z",
  }],
  confirmarCadastroLeitor: vi.fn(),
  descartarCadastroLeitor: vi.fn(),
}));

it("recebe uma etiqueta avulsa enquanto o operador está na aba do leitor de mão", async () => {
  const queryClient = new QueryClient();
  const { unmount } = render(
    <QueryClientProvider client={queryClient}>
      <CadastroEtiquetaPage />
    </QueryClientProvider>,
  );
  expect(await screen.findByRole("button", { name: /Pão de forma/ })).toBeVisible();

  const receberLeitura = socket.on.mock.calls.find(([evento]) => evento === "rfid:scan")?.[1];
  expect(receberLeitura).toBeTypeOf("function");
  const leitura: RfidScan = {
    epc: "04A1B2C3",
    id_leitura: 9,
    id_leitor: 1,
    data_hora: "2026-11-30T12:00:00Z",
    rssi: null,
    ja_cadastrado: false,
    pacote: null,
  };
  act(() => receberLeitura(leitura));

  expect(screen.getByRole("tab", { name: "Leitor de mão" })).toHaveAttribute("aria-selected", "true");
  const abaAvulsa = screen.getByRole("tab", { name: /Leitura avulsa/ });
  expect(within(abaAvulsa).getByText("Etiqueta recebida")).toBeVisible();
  fireEvent.mouseDown(abaAvulsa, { button: 0 });
  expect(await screen.findByText(leitura.epc)).toBeVisible();
  expect(socket.on.mock.calls.filter(([evento]) => evento === "rfid:scan")).toHaveLength(1);

  unmount();
  expect(socket.disconnect).toHaveBeenCalledOnce();
});
