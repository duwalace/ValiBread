import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import {
  associarLeitorRfid, definirExclusaoLeitorRfid, definirStatusLeitorRfid, emitirCredencialLeitorRfid, excluirLeitorRfid, fetchFuncionariosAssociaveis, fetchLeitoresGestao, type LeitorGestao,
} from "@/lib/adminService";
import { useAuth } from "@/contexts/AuthContext";
import { LeitoresRfidPage } from "./LeitoresRfidPage";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/lib/adminService", () => ({
  fetchLeitoresGestao: vi.fn(),
  fetchFuncionariosAssociaveis: vi.fn(),
  fetchHistoricoUsoLeitor: vi.fn(async () => ({ usos: [], tem_mais: false })),
  associarLeitorRfid: vi.fn(),
  definirExclusaoLeitorRfid: vi.fn(),
  definirStatusLeitorRfid: vi.fn(),
  emitirCredencialLeitorRfid: vi.fn(),
  excluirLeitorRfid: vi.fn(),
  encerrarUsoLeitorRfid: vi.fn(),
  revogarCredencialLeitorRfid: vi.fn(),
  salvarLeitorRfid: vi.fn(),
}));

const livre: LeitorGestao = {
  id_leitor: 2, codigo_equipamento: "ESP32-02", localizacao: "Expedição", status: "ATIVO", tipo_operacao: "Entrada",
  ultimo_sinal_em: null, conexao: "OFFLINE", credencial_configurada: true, permite_exclusao: false, associacao: null,
};
const emUso: LeitorGestao = {
  ...livre, id_leitor: 1, codigo_equipamento: "ESP32-01", conexao: "ONLINE", permite_exclusao: true,
  ultimo_sinal_em: "2026-12-02T17:00:00Z",
  associacao: { id_uso: 4, id_usuario: 8, operador: "Otto", setor: "Câmara fria", iniciado_em: "2026-12-02T12:00:00Z", responsavel_associacao: "Gil" },
};

const autenticar = (role: "Admin" | "Gerente") =>
  vi.mocked(useAuth).mockReturnValue({ user: { id: "5", name: "Gil", role }, role, logout: vi.fn() } as never);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchLeitoresGestao).mockResolvedValue({ limite_offline_segundos: 45, leitores: [emUso, livre] });
  vi.mocked(fetchFuncionariosAssociaveis).mockResolvedValue([{ id_usuario: 8, nome: "Otto", perfil: "Operador" }]);
  vi.mocked(associarLeitorRfid).mockResolvedValue({ id_uso: 9 });
});

const renderizar = () => render(
  <QueryClientProvider client={new QueryClient()}>
    <LeitoresRfidPage />
  </QueryClientProvider>,
);

it("separa status administrativo, conexão, credencial e associação de cada leitor", async () => {
  autenticar("Gerente");
  renderizar();
  const linha = within(await screen.findByRole("row", { name: "Leitor ESP32-01" }));
  expect(linha.getByText("Ativo")).toBeVisible();
  expect(linha.getByText("Online")).toBeVisible();
  expect(linha.getByText("Configurada")).toBeVisible();
  expect(linha.getByText("Otto")).toBeVisible();
  expect(linha.getByText("Setor · Câmara fria")).toBeVisible();
  expect(linha.getByText(/por Gil/)).toBeVisible();
  expect(within(screen.getByRole("row", { name: "Leitor ESP32-02" })).getByText("Offline")).toBeVisible();
  // O gerente não gerencia cadastro nem credenciais.
  expect(screen.queryByRole("button", { name: /Cadastrar leitor/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /Gerar chave|Nova chave/ })).toBeNull();
});

it("associa um leitor livre a um funcionário e setor", async () => {
  autenticar("Gerente");
  renderizar();
  const linha = within(await screen.findByRole("row", { name: "Leitor ESP32-02" }));
  fireEvent.click(linha.getByRole("button", { name: "Associar" }));
  const dialogo = within(await screen.findByRole("dialog"));
  await waitFor(() => expect(dialogo.getByRole("option", { name: "Otto (Operador)" })).toBeInTheDocument());
  const associar = dialogo.getByRole("button", { name: "Associar" });
  expect(associar).toBeDisabled();
  fireEvent.change(dialogo.getByLabelText("Funcionário"), { target: { value: "8" } });
  fireEvent.change(dialogo.getByLabelText("Setor"), { target: { value: " Expedição " } });
  fireEvent.click(associar);
  await waitFor(() => expect(associarLeitorRfid).toHaveBeenCalledWith({ idLeitor: 2, idUsuario: 8, setor: "Expedição" }));
});

it("mostra a chave nova uma única vez, no formato do arquivo local do ESP32", async () => {
  autenticar("Admin");
  vi.mocked(emitirCredencialLeitorRfid).mockResolvedValue({ id_leitor: 2, codigo_equipamento: "ESP32-02", chave: "f".repeat(64) });
  renderizar();
  const linha = within(await screen.findByRole("row", { name: "Leitor ESP32-02" }));
  fireEvent.click(linha.getByRole("button", { name: /Nova chave/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
  expect(await screen.findByText(/constexpr char RFID_API_KEY\[\] = "f{64}";/)).toBeVisible();
  expect(screen.getByText(/constexpr int ID_LEITOR_RFID = 2;/)).toBeVisible();
});

it("o Administrador exclui um leitor e o aviso diz se ele foi apagado ou descartado", async () => {
  autenticar("Admin");
  vi.mocked(excluirLeitorRfid).mockResolvedValue({ resultado: "EXCLUIDO", codigo_equipamento: "ESP32-02" });
  renderizar();
  fireEvent.click(await screen.findByRole("button", { name: "Excluir ESP32-02" }));
  expect(await screen.findByText(/Se o leitor nunca registrou nada/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
  await waitFor(() => expect(excluirLeitorRfid).toHaveBeenCalledWith(2));
});

it("o Gerente não vê o botão de excluir leitor", async () => {
  autenticar("Gerente");
  renderizar();
  await screen.findByRole("row", { name: "Leitor ESP32-02" });
  expect(screen.queryByRole("button", { name: /^Excluir / })).toBeNull();
});

it("o Administrador libera e bloqueia a exclusão e muda o status, enviando o valor escolhido", async () => {
  autenticar("Admin");
  vi.mocked(definirExclusaoLeitorRfid).mockResolvedValue(undefined);
  vi.mocked(definirStatusLeitorRfid).mockResolvedValue(undefined);
  renderizar();
  const livreLinha = within(await screen.findByRole("row", { name: "Leitor ESP32-02" }));
  fireEvent.click(livreLinha.getByRole("checkbox"));  // Bloqueada -> Permitida
  await waitFor(() => expect(definirExclusaoLeitorRfid).toHaveBeenCalledWith({ id: 2, permite: true }));
  const emUsoLinha = within(screen.getByRole("row", { name: "Leitor ESP32-01" }));
  fireEvent.click(emUsoLinha.getByRole("checkbox"));  // Permitida -> Bloqueada
  await waitFor(() => expect(definirExclusaoLeitorRfid).toHaveBeenLastCalledWith({ id: 1, permite: false }));
  fireEvent.change(livreLinha.getByLabelText("Status de ESP32-02"), { target: { value: "INATIVO" } });
  await waitFor(() => expect(definirStatusLeitorRfid).toHaveBeenCalledWith({ id: 2, status: "INATIVO" }));
});

