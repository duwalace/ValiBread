import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { fetchHistoricoLocais, type EventoArmazenamento } from "@/lib/adminService";
import { LotesPage } from "./LotesPage";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "7" }, role: "Admin" }) }));
vi.mock("@/lib/adminService", () => ({
  fetchLocais: async () => [],
  fetchHistoricoLocais: vi.fn(),
  restaurarPacote: vi.fn(),
}));

it("volta à primeira página ao filtrar exclusões e exibe quem usou o leitor e seu setor", async () => {
  const exclusao: EventoArmazenamento = {
    id_evento: 1, id_leitor: 15, id_pacote: 42, id_rfid: 31, acao: "EXCLUSAO", epc: "04010203",
    produto: "Pão", quantidade: 2, data_validade: null, codigo_local: null, localizacao: null,
    codigo_local_origem: null, localizacao_origem: null, operador: "Maria", setor_leitor: "Expedição",
    data_hora: "2026-12-01T12:00:00Z", situacao_pacote: "EXCLUIDO",
  };
  vi.mocked(fetchHistoricoLocais)
    .mockResolvedValueOnce(Array.from({ length: 50 }, (_, indice) => ({ ...exclusao, id_evento: indice + 1, acao: "CADASTRO" })))
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([exclusao]);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LotesPage />
    </QueryClientProvider>,
  );

  fireEvent.mouseDown(screen.getByRole("tab", { name: "Histórico RFID" }), { button: 0 });
  const proxima = screen.getByRole("button", { name: "Próxima" });
  await waitFor(() => expect(proxima).toBeEnabled());
  fireEvent.click(proxima);
  await waitFor(() => expect(fetchHistoricoLocais).toHaveBeenCalledWith(50, undefined));
  fireEvent.click(screen.getByRole("button", { name: "Exclusões" }));

  expect(await screen.findByRole("cell", { name: "Exclusão" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Restaurar pacote #42" })).toBeVisible();
  expect(fetchHistoricoLocais).toHaveBeenLastCalledWith(0, "EXCLUSAO");
  expect(screen.getByText("Página 1")).toBeVisible();
  expect(screen.getByRole("columnheader", { name: "Setor do leitor" })).toBeVisible();
  expect(screen.getByRole("cell", { name: "Maria" })).toBeVisible();
  expect(screen.getByRole("cell", { name: "Expedição" })).toBeVisible();
  expect(screen.getByRole("cell", { name: "#15" })).toBeVisible();
  expect(screen.getByRole("cell", { name: "#42" })).toBeVisible();
  expect(screen.getByRole("cell", { name: /04010203.*Etiqueta #31/ })).toBeVisible();
});
