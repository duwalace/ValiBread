import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import api from "@/lib/api";
import CustomReportsCard from "./CustomReportsCard";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));

const requisicao = vi.mocked(api.get);
const periodo = { dataInicio: "2025-04-01", dataFim: "2025-04-30" };

const preencherPeriodo = () => {
  fireEvent.change(screen.getByLabelText("Data inicial"), { target: { value: periodo.dataInicio } });
  fireEvent.change(screen.getByLabelText("Data final"), { target: { value: periodo.dataFim } });
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  requisicao.mockReset();
});

it.each([
  ["PDF", "PDF", "pdf", "application/pdf"],
  ["Excel", "EXCEL", "xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
])("baixa o %s pela API configurada com o período e tipo selecionados", async (rotulo, formato, extensao, mime) => {
  const arquivo = new Blob(["conteúdo do relatório"], { type: mime });
  const gerarUrl = vi.fn(() => "blob:relatorio");
  const baixar = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    expect(this.download).toBe(`relatorio_movimentacao.${extensao}`);
    expect(this.href).toBe("blob:relatorio");
  });
  vi.stubGlobal("URL", Object.assign(class extends URL {}, {
    createObjectURL: gerarUrl,
    revokeObjectURL: vi.fn(),
  }));
  requisicao.mockImplementation(async (url) => ({
    data: url === "/api/relatorio/preview" ? { total: 0, resumo: {}, movimentacoes: [] } : arquivo,
  }));

  render(<CustomReportsCard />);
  preencherPeriodo();
  fireEvent.change(screen.getByLabelText("Tipo de movimentação"), { target: { value: "Saída" } });
  const botao = screen.getByRole("button", { name: `Baixar ${rotulo}` });
  await waitFor(() => expect(botao).toBeEnabled());
  fireEvent.click(botao);

  await waitFor(() => expect(baixar).toHaveBeenCalledOnce());
  expect(requisicao).toHaveBeenCalledWith("/api/export/inventario", {
    params: { ...periodo, tipo: "Saída", formato },
    responseType: "blob",
  });
  expect(gerarUrl).toHaveBeenCalledWith(arquivo);
});

it("descarta uma prévia pendente ao alterar o período", async () => {
  let responder: (data: { total: number; resumo: object; movimentacoes: unknown[] }) => void;
  requisicao.mockImplementationOnce(() => new Promise(resolve => {
    responder = data => resolve({ data });
  }));

  render(<CustomReportsCard />);
  preencherPeriodo();
  fireEvent.click(screen.getByRole("button", { name: "Gerar prévia" }));
  const [, configuracao] = requisicao.mock.calls[0];

  fireEvent.change(screen.getByLabelText("Data final"), { target: { value: "2025-05-01" } });
  expect(configuracao?.signal?.aborted).toBe(true);
  await act(async () => responder({ total: 2, resumo: {}, movimentacoes: [] }));
  expect(screen.queryByText("2 movimentações")).toBeNull();
});

it("mostra a quantidade de cada pacote e o total de unidades na prévia", async () => {
  requisicao.mockResolvedValue({ data: {
    total: 2, totalUnidades: 12, resumo: { Entrada: 2 },
    movimentacoes: [
      { id_movimentacao: 1, tipo_movimentacao: "Entrada", data_hora: "2025-04-10T13:00:00Z", pacote: { quantidade: 12, lote: { codigo_lote: "L1", produto: { nome: "Pão" } } } },
      { id_movimentacao: 2, tipo_movimentacao: "Entrada", data_hora: "2025-04-11T13:00:00Z", pacote: { quantidade: 0, lote: { codigo_lote: "L2", produto: { nome: "Bolo" } } } },
    ],
  } });

  render(<CustomReportsCard />);
  preencherPeriodo();
  fireEvent.click(screen.getByRole("button", { name: "Gerar prévia" }));

  expect(await screen.findByText("12 un.")).toBeVisible();
  expect(screen.getByRole("columnheader", { name: "Qtd." })).toBeVisible();
  expect(screen.getByText(/12 unidades/)).toBeVisible();
});
