import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { CadastroEtiquetaPage } from "./CadastroEtiquetaPage";
import { MemoryRouter } from "react-router-dom";
import { confirmarCadastroLeitor, encerrarUsoLeitorRfid, fetchCadastrosLeitor, fetchUsosAtivosLeitorRfid, type CadastroLeitorPendente, type RfidScan } from "@/lib/adminService";
import { useAuth } from "@/contexts/AuthContext";

const local = { id_local: 7, codigo: "LT-07", localizacao: "Estoque seco", ativo: true };
const envioLegado: CadastroLeitorPendente = {
  id: "envio-do-leitor",
  epc: "04010203",
  id_leitor: 1,
  id_produto: 1,
  produto: { nome: "Pão de forma", prazo_validade_dias: 5 },
  quantidade: 2,
  setor: "Estoque seco",
  id_local: null,
  local_armazenamento: null,
  lote: "01",
  recebido_em: "2026-11-30T12:00:00Z",
};

const { socket } = vi.hoisted(() => ({
  socket: {
    on: vi.fn(),
    disconnect: vi.fn(),
    io: { on: vi.fn() },
  },
}));

vi.mock("socket.io-client", () => ({ io: () => socket }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/lib/adminService", () => ({
  fetchProdutos: async () => [],
  fetchLocais: async () => [local],
  fetchMeusCadastrosRfid: async () => [],
  fetchLeitoresDisponiveisRfid: async () => [{ id_leitor: 1, online: true, codigo_equipamento: "RFID-ENT-001", status_cadastro: "ATIVO" }],
  fetchUsosAtivosLeitorRfid: vi.fn(),
  encerrarUsoLeitorRfid: vi.fn(),
  consultarEpcAvulso: vi.fn(),
  cadastrarEtiquetaRfid: vi.fn(),
  fetchCadastrosLeitor: vi.fn(),
  confirmarCadastroLeitor: vi.fn(),
  descartarCadastroLeitor: vi.fn(),
}));

const autenticar = (role: "Operador" | "Gerente") => {
  vi.mocked(useAuth).mockReturnValue({ user: { id: "1", name: "Joana", role }, role, logout: vi.fn() });
};

beforeEach(() => {
  vi.clearAllMocks();
  autenticar("Operador");
  vi.mocked(fetchUsosAtivosLeitorRfid).mockReset().mockResolvedValue([]);
  vi.mocked(encerrarUsoLeitorRfid).mockResolvedValue(undefined);
  vi.mocked(fetchCadastrosLeitor).mockResolvedValue([envioLegado]);
  vi.mocked(confirmarCadastroLeitor).mockResolvedValue({
    pacote: { id_pacote: 12, status: "EM_ESTOQUE" },
    etiqueta: { id_rfid: 1, epc: envioLegado.epc, status: "ATIVO" },
  });
});

function renderizarPagina() {
  const queryClient = new QueryClient();
  return render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <CadastroEtiquetaPage />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

it("mostra o leitor associado ao operador e permite devolvê-lo; a associação é feita pela gestão", async () => {
  const uso = { id_uso: 5, id_leitor: 1, em_meu_nome: true, operador: "Joana", setor: "Expedição", iniciado_em: envioLegado.recebido_em };
  vi.mocked(fetchUsosAtivosLeitorRfid).mockResolvedValue([uso]);
  renderizarPagina();

  expect(await screen.findByText("Setor · Expedição")).toBeVisible();
  expect(screen.getByText(/Peça a um gerente/)).toBeVisible();
  expect(screen.queryByRole("link", { name: "Associar leitores" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Encerrar uso do leitor #1" }));
  await waitFor(() => expect(encerrarUsoLeitorRfid).toHaveBeenCalledWith(1, 5));
});

it("leva a gestão para a página de leitores para associar", async () => {
  autenticar("Gerente");
  renderizarPagina();
  expect(await screen.findByRole("link", { name: "Associar leitores" })).toHaveAttribute("href", "/admin/leitores");
});

it.each(["Operador", "Gerente"] as const)("controla a visibilidade do uso de outro funcionário para %s", async (role) => {
  autenticar(role);
  vi.mocked(fetchUsosAtivosLeitorRfid).mockResolvedValue([
    { id_uso: 9, id_leitor: 2, em_meu_nome: false, operador: "Maria", setor: "Embalagem", iniciado_em: envioLegado.recebido_em },
  ]);
  renderizarPagina();

  const usos = within(await screen.findByRole("list", { name: "Leitores em uso" }));
  if (role === "Gerente") {
    expect(usos.getByText(/Maria/)).toBeVisible();
    expect(usos.getByText("Setor · Embalagem")).toBeVisible();
    expect(usos.getByRole("button", { name: "Encerrar uso do leitor #2" })).toBeEnabled();
  } else {
    expect(usos.getByText(/Em uso/)).toBeVisible();
    expect(usos.queryByText(/Maria|Embalagem/)).toBeNull();
    expect(usos.queryByRole("button", { name: "Encerrar uso do leitor #2" })).toBeNull();
  }
});

it("recebe uma etiqueta avulsa enquanto o operador está na aba do leitor de mão", async () => {
  const { unmount } = renderizarPagina();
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
  expect(await screen.findByText("Leitor #1 online")).toBeVisible();
  expect(socket.on.mock.calls.filter(([evento]) => evento === "rfid:scan")).toHaveLength(1);

  unmount();
  expect(socket.disconnect).toHaveBeenCalledOnce();
});

it("confirma a data e preserva o lote/local escolhido no leitor", async () => {
  vi.mocked(fetchCadastrosLeitor).mockResolvedValue([{
    ...envioLegado, id_leitor: 2, setor: null, lote: null, id_local: local.id_local, local_armazenamento: local,
  }]);
  renderizarPagina();

  fireEvent.click(await screen.findByRole("button", { name: /Leitor #2 · Lote\/local LT-07/ }));
  expect(screen.getByText("LT-07 — Estoque seco")).toBeVisible();
  expect(screen.queryByRole("combobox")).toBeNull();
  fireEvent.change(screen.getByLabelText("Data de fabricação"), { target: { value: "2026-11-30" } });
  fireEvent.click(screen.getByRole("button", { name: "Confirmar cadastro" }));

  await waitFor(() => expect(confirmarCadastroLeitor).toHaveBeenCalledWith(envioLegado.id, {
    id_local: local.id_local,
    data_fabricacao: "2026-11-30",
  }));
});

it("impede a confirmação de um lote/local desativado e mantém o descarte disponível", async () => {
  vi.mocked(fetchCadastrosLeitor).mockResolvedValue([{
    ...envioLegado, lote: null, id_local: local.id_local, local_armazenamento: { ...local, ativo: false },
  }]);
  renderizarPagina();

  fireEvent.click(await screen.findByRole("button", { name: /Lote\/local LT-07/ }));
  fireEvent.change(screen.getByLabelText("Data de fabricação"), { target: { value: "2026-11-30" } });
  expect(screen.getByRole("alert")).toHaveTextContent("Este lote/local está desativado.");
  expect(screen.getByRole("button", { name: "Confirmar cadastro" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Descartar envio" })).toBeEnabled();
});

it("permite selecionar um local para um envio legado e mostra o lote de fabricação", async () => {
  renderizarPagina();

  fireEvent.click(await screen.findByRole("button", { name: /Lote de fabricação 01/ }));
  expect(screen.getByText("01", { exact: true })).toBeVisible();
  expect(await screen.findByRole("combobox", { name: "Local de armazenamento" })).toHaveTextContent("LT-07 — Estoque seco");
});
