import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { CadastroEtiquetaPage } from "./CadastroEtiquetaPage";
import { MemoryRouter } from "react-router-dom";
import { confirmarCadastroLeitor, consultarEpcAvulso, fetchMeusCadastrosRfid, encerrarUsoLeitorRfid, excluirPacoteLogico, fetchCadastrosLeitor, fetchUsosAtivosLeitorRfid, registrarSaidaPeloSite, restaurarPacote, type CadastroLeitorPendente, type RfidScan, type SituacaoEtiqueta } from "@/lib/adminService";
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
    emit: vi.fn(),
    disconnect: vi.fn(),
    io: { on: vi.fn() },
  },
}));

vi.mock("socket.io-client", () => ({ io: () => socket }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/lib/adminService", () => ({
  fetchProdutos: async () => [],
  fetchLocais: async () => [local],
  fetchMeusCadastrosRfid: vi.fn(async () => []),
  fetchLeitoresDisponiveisRfid: async () => [{ id_leitor: 1, online: true, codigo_equipamento: "RFID-ENT-001", status_cadastro: "ATIVO" }],
  fetchUsosAtivosLeitorRfid: vi.fn(),
  encerrarUsoLeitorRfid: vi.fn(),
  consultarEpcAvulso: vi.fn(),
  cadastrarEtiquetaRfid: vi.fn(),
  fetchCadastrosLeitor: vi.fn(),
  confirmarCadastroLeitor: vi.fn(),
  descartarCadastroLeitor: vi.fn(),
  registrarSaidaPeloSite: vi.fn(),
  excluirPacoteLogico: vi.fn(),
  restaurarPacote: vi.fn(),
  mensagemRestauracao: () => "Pacote restaurado ao estoque.",
}));

const autenticar = (role: "Operador" | "Gerente" | "Admin") => {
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

it("produto sem prazo envia a validade e a fabricação informada", async () => {
  vi.mocked(fetchCadastrosLeitor).mockResolvedValue([{
    ...envioLegado, id_leitor: 2, setor: null, lote: null, id_local: local.id_local, local_armazenamento: local,
    produto: { nome: "Bolo", prazo_validade_dias: null },
  }]);
  renderizarPagina();

  fireEvent.click(await screen.findByRole("button", { name: /Leitor #2 · Lote\/local LT-07/ }));
  fireEvent.change(screen.getByLabelText("Data de validade"), { target: { value: "2099-12-10" } });
  fireEvent.change(screen.getByLabelText("Data de fabricação (opcional)"), { target: { value: "2026-11-28" } });
  fireEvent.click(screen.getByRole("button", { name: "Confirmar cadastro" }));

  await waitFor(() => expect(confirmarCadastroLeitor).toHaveBeenCalledWith(envioLegado.id, {
    id_local: local.id_local,
    data_validade: "2099-12-10",
    data_fabricacao: "2026-11-28",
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

// ── Leitura Avulsa: situação da etiqueta e operações ───────────────

const situacaoEmEstoque = (status: "EM_ESTOQUE" | "EXCLUIDO" = "EM_ESTOQUE"): SituacaoEtiqueta => ({
  epc: "B3591A14",
  ja_cadastrado: true,
  etiqueta: { id_rfid: 3, status: status === "EXCLUIDO" ? "INATIVO" : "ATIVO" },
  pacote: {
    id_pacote: 10, status, quantidade: 4, setor: "Expedição",
    excluido_em: status === "EXCLUIDO" ? "2026-12-02T10:00:00Z" : null,
    lote: { codigo_lote: "L1", data_validade: "2026-12-10", produto: { nome: "Pão francês" } },
  },
  envio_pendente: null,
});

async function receberEtiqueta(epc = "B3591A14", origem: RfidScan["origem"] = "menu") {
  // Usa o socket da página montada por último.
  const receber = socket.on.mock.calls.filter(([evento]) => evento === "rfid:scan").at(-1)?.[1];
  act(() => receber({ epc, id_leitura: 0, id_leitor: 1, data_hora: "2026-12-02T12:00:00Z", rssi: null, ja_cadastrado: true, pacote: null, origem }));
  fireEvent.mouseDown(screen.getByRole("tab", { name: /Leitura avulsa/ }), { button: 0 });
}

it("o Operador registra a saída de uma etiqueta lida no menu do leitor", async () => {
  vi.mocked(consultarEpcAvulso).mockResolvedValue(situacaoEmEstoque());
  vi.mocked(registrarSaidaPeloSite).mockResolvedValue(undefined);
  renderizarPagina();
  await screen.findByRole("button", { name: /Pão de forma/ });
  await receberEtiqueta();

  expect(await screen.findByText("Pão francês")).toBeVisible();
  expect(screen.getByText("Lida no menu do leitor")).toBeVisible();
  expect(screen.queryByRole("button", { name: /Excluir pacote/ })).toBeNull();
  expect(screen.queryByText(/Associar ao Estoque/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Registrar saída/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
  await waitFor(() => expect(registrarSaidaPeloSite).toHaveBeenCalledWith({ epc: "B3591A14", id_pacote: 10, id_leitura: 0 }));
});

it("o Gerente exclui com motivo e só o Administrador vê a restauração", async () => {
  autenticar("Gerente");
  vi.mocked(consultarEpcAvulso).mockResolvedValue(situacaoEmEstoque());
  vi.mocked(excluirPacoteLogico).mockResolvedValue(undefined as never);
  const { unmount } = renderizarPagina();
  await screen.findByRole("link", { name: "Associar leitores" });
  await receberEtiqueta();

  fireEvent.click(await screen.findByRole("button", { name: /Excluir pacote/ }));
  const confirmar = await screen.findByRole("button", { name: "Confirmar" });
  expect(confirmar).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "Embalagem violada" } });
  fireEvent.click(confirmar);
  await waitFor(() => expect(excluirPacoteLogico).toHaveBeenCalledWith({ id: 10, motivo: "Embalagem violada" }));
  unmount();

  vi.mocked(consultarEpcAvulso).mockResolvedValue(situacaoEmEstoque("EXCLUIDO"));
  renderizarPagina();
  await screen.findByRole("link", { name: "Associar leitores" });
  await receberEtiqueta();
  expect(await screen.findByText(/Só o Administrador pode restaurar/)).toBeVisible();
  expect(screen.queryByRole("button", { name: /Restaurar pacote/ })).toBeNull();
});

it("o Administrador restaura um pacote excluído", async () => {
  autenticar("Admin");
  vi.mocked(consultarEpcAvulso).mockResolvedValue(situacaoEmEstoque("EXCLUIDO"));
  vi.mocked(restaurarPacote).mockResolvedValue(undefined as never);
  renderizarPagina();
  await screen.findByRole("link", { name: "Associar leitores" });
  await receberEtiqueta();

  expect(screen.queryByRole("button", { name: /Registrar saída/ })).toBeNull();
  // A leitura não apresenta o pacote excluído como produto do estoque.
  expect(await screen.findByText("Nenhum produto em estoque com esta etiqueta.")).toBeVisible();
  expect(screen.queryByText("Quantidade")).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: /Restaurar pacote/ }));
  fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "Excluído por engano" } });
  fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
  await waitFor(() => expect(restaurarPacote).toHaveBeenCalledWith({ id: 10, motivo: "Excluído por engano" }));
});

it("uma etiqueta na fila do leitor não abre o cadastro pelo site", async () => {
  vi.mocked(consultarEpcAvulso).mockResolvedValue({
    epc: "04A1B2C3", ja_cadastrado: false, etiqueta: null, pacote: null,
    envio_pendente: { id: "e1", id_leitor: 1, quantidade: 2, recebido_em: "2026-12-02T12:00:00Z", produto: "Pão de forma" },
  });
  renderizarPagina();
  await screen.findByRole("button", { name: /Pão de forma/ });
  await receberEtiqueta("04A1B2C3", "cadastro");

  expect(await screen.findByText(/aguardando confirmação/)).toBeVisible();
  expect(screen.queryByText(/Associar ao Estoque/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Confirmar na fila do leitor" }));
  expect(screen.getByRole("tab", { name: "Leitor de mão" })).toHaveAttribute("aria-selected", "true");
});

it("uma nova etiqueta substitui a anterior, mas não apaga um cadastro em preenchimento", async () => {
  vi.mocked(consultarEpcAvulso).mockImplementation(async (epc) => epc === "B3591A14"
    ? situacaoEmEstoque()
    : { epc, ja_cadastrado: false, etiqueta: null, pacote: null, envio_pendente: null });
  renderizarPagina();
  await screen.findByRole("button", { name: /Pão de forma/ });
  await receberEtiqueta("04A1B2C3");
  expect(await screen.findByText(/Associar ao Estoque/)).toBeVisible();

  await receberEtiqueta("B3591A14");
  expect(await screen.findByText("Pão francês")).toBeVisible();

  await receberEtiqueta("04A1B2C3");
  fireEvent.change(await screen.findByLabelText(/Quantidade/), { target: { value: "3" } });
  await receberEtiqueta("B3591A14");
  expect(screen.getByText("04A1B2C3")).toBeVisible();
  expect(screen.queryByText("Pão francês")).toBeNull();
});

it("a gestão escolhe qual leitor acompanhar; o Operador vê só o leitor associado", async () => {
  // O jsdom não implementa estas APIs usadas pelo Select.
  Element.prototype.scrollIntoView ??= vi.fn();
  Element.prototype.hasPointerCapture ??= vi.fn(() => false);
  const { unmount } = renderizarPagina();
  fireEvent.mouseDown(screen.getByRole("tab", { name: /Leitura avulsa/ }), { button: 0 });
  expect(await screen.findByText("Mostrando as leituras do leitor associado a você.")).toBeVisible();
  expect(screen.queryByRole("combobox", { name: "Acompanhar leitor" })).toBeNull();
  unmount();

  autenticar("Gerente");
  renderizarPagina();
  fireEvent.mouseDown(screen.getByRole("tab", { name: /Leitura avulsa/ }), { button: 0 });
  const seletor = await screen.findByRole("combobox", { name: "Acompanhar leitor" });
  fireEvent.click(seletor);
  fireEvent.click(await screen.findByRole("option", { name: /#1 · RFID-ENT-001/ }));
  expect(socket.emit).toHaveBeenCalledWith("rfid:acompanhar", 1, expect.any(Function));
});

it("uma etiqueta de pacote excluído fica livre para um produto novo", async () => {
  vi.mocked(consultarEpcAvulso).mockResolvedValue({ ...situacaoEmEstoque("EXCLUIDO"), pode_cadastrar: true });
  renderizarPagina();
  await screen.findByRole("button", { name: /Pão de forma/ });
  await receberEtiqueta();

  expect(await screen.findByText("Livre para reutilizar")).toBeVisible();
  expect(screen.getByText(/Ela está livre: cadastre um produto novo abaixo/)).toBeVisible();
  expect(screen.getByText(/Associar ao Estoque/)).toBeVisible();
  expect(screen.getByText(/O pacote anterior continua no histórico\./, { selector: "p.pl-6" })).toBeVisible();
  expect(screen.queryByText("Já cadastrada")).toBeNull();
});

it("Meus cadastros recentes mostra a situação atual e esconde a validade fora do estoque", async () => {
  vi.mocked(fetchMeusCadastrosRfid).mockResolvedValue([
    { id_evento: 2, id_leitor: 1, acao: "CADASTRO", epc: "13DDC12F", produto: "Biscoito Amanteigado", quantidade: 909,
      data_validade: "2099-03-02", codigo_local: "P01", localizacao: "Prateleira A", codigo_local_origem: null,
      localizacao_origem: null, operador: "Joana", data_hora: "2026-12-02T20:25:31Z", situacao_pacote: "EXCLUIDO" },
    { id_evento: 1, id_leitor: 1, acao: "CADASTRO", epc: "AABBCCDD", produto: "Pão francês", quantidade: 4,
      data_validade: "2099-03-30", codigo_local: "P01", localizacao: "Prateleira A", codigo_local_origem: null,
      localizacao_origem: null, operador: "Joana", data_hora: "2026-12-02T18:57:01Z", situacao_pacote: "EM_ESTOQUE" },
  ]);
  renderizarPagina();

  const excluido = (await screen.findByText(/Biscoito Amanteigado/)).closest("div") as HTMLElement;
  expect(within(excluido).getByText("Excluído")).toBeVisible();
  expect(within(excluido).queryByText(/restantes/)).toBeNull();
  expect(within(excluido).queryByText(/Validade/)).toBeNull();
  expect(within(excluido).getByText(/Cadastrado em/)).toBeVisible();

  const ativo = screen.getByText(/Pão francês · 4 un\./).closest("div") as HTMLElement;
  expect(within(ativo).getByText("Em estoque")).toBeVisible();
  expect(within(ativo).getByText(/restantes/)).toBeVisible();
});

