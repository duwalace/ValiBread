import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { fetchEtiquetasRfid, type EtiquetaRfid } from "@/lib/adminService";
import { EtiquetasRfidPage } from "./EtiquetasRfidPage";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ role: "Admin" }) }));
vi.mock("@/lib/adminService", () => ({
  fetchEtiquetasRfid: vi.fn(),
  atualizarStatusEtiquetaRfid: vi.fn(),
  excluirEtiquetaRfid: vi.fn(),
}));

const etiqueta = (epc: string, status: EtiquetaRfid["status"], statusPacote: EtiquetaRfid["pacote"] extends infer P ? P extends { status?: infer S } ? S : never : never, id: number): EtiquetaRfid => ({
  id_rfid: id, epc, status, pacote: { id_pacote: id, status: statusPacote, lote: { codigo_lote: "LT-07", produto: { nome: "Pão" } } },
});

beforeEach(() => {
  vi.mocked(fetchEtiquetasRfid).mockResolvedValue([
    etiqueta("04A1F00B", "ATIVO", "EM_ESTOQUE", 1),
    etiqueta("B3591A14", "INATIVO", "EXCLUIDO", 2),
    etiqueta("13DDC12F", "INATIVO", "EXPEDIDO", 3),
  ]);
});

const renderizar = () => render(
  <QueryClientProvider client={new QueryClient()}>
    <EtiquetasRfidPage />
  </QueryClientProvider>,
);

it("esconde a etiqueta do pacote excluído da lista normal, igual ao estoque", async () => {
  renderizar();
  expect(await screen.findByText("04A1F00B")).toBeVisible();
  expect(screen.queryByText("B3591A14")).toBeNull();
  expect(screen.queryByText("13DDC12F")).toBeNull();
  expect(screen.getByText("Exibindo 1 de 3 etiqueta(s).", { exact: false })).toBeVisible();
});

it("mostra a etiqueta do pacote excluído no filtro próprio, com o status travado", async () => {
  renderizar();
  await screen.findByText("04A1F00B");
  Element.prototype.scrollIntoView ??= vi.fn();
  Element.prototype.hasPointerCapture ??= vi.fn(() => false);
  Element.prototype.releasePointerCapture ??= vi.fn();
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Filtrar por status" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: /Pacote excluído \(1\)/ }));
  const linha = (await screen.findByText("B3591A14")).closest("tr")!;
  expect(within(linha).getByText("Pacote excluído")).toBeVisible();
  expect(within(linha).getByRole("combobox")).toBeDisabled();
  expect(within(linha).getByRole("button", { name: "Remover etiqueta B3591A14" })).toBeEnabled();
  expect(screen.getByText(/Se o Administrador restaurar o pacote/)).toBeVisible();
});

it("guarda a etiqueta de pacote expedido em um filtro de histórico, sem permitir reativar", async () => {
  renderizar();
  await screen.findByText("04A1F00B");
  Element.prototype.scrollIntoView ??= vi.fn();
  Element.prototype.hasPointerCapture ??= vi.fn(() => false);
  Element.prototype.releasePointerCapture ??= vi.fn();
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Filtrar por status" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: /Pacote expedido \(1\)/ }));
  const linha = (await screen.findByText("13DDC12F")).closest("tr")!;
  expect(within(linha).getByText("Pacote expedido")).toBeVisible();
  expect(within(linha).getByRole("combobox")).toBeDisabled();
  expect(screen.queryByText("04A1F00B")).toBeNull();
});
