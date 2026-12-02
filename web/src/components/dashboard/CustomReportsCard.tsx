import { useEffect, useRef, useState } from "react";
import { isAxiosError } from "axios";
import { AlertCircle, FileDown, FileSpreadsheet, FileText, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import api from "@/lib/api";

const tipos = {
  Entrada: "Entradas",
  Saída: "Saídas",
  Transferência: "Transferências",
  Perda: "Perdas",
} as const;

type TipoRelatorio = "TODOS" | keyof typeof tipos;
type Formato = "PDF" | "EXCEL";

interface Movimentacao {
  id_movimentacao: number | string;
  tipo_movimentacao: string;
  data_hora: string;
  pacote?: {
    quantidade?: number | null;
    lote?: {
      codigo_lote: string;
      produto?: { nome: string };
    };
  };
}

interface PreviewData {
  total: number;
  totalUnidades?: number;
  resumo: Record<string, number>;
  movimentacoes: Movimentacao[];
}

const dataHoraBrasilia = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
});

const obterPeriodoAtual = () => {
  const hoje = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
  return { dataInicio: hoje.slice(0, 7) + "-01", dataFim: hoje };
};

// Pacotes antigos ficaram com 0 no banco: sem quantidade informada.
const formatarQuantidade = (quantidade?: number | null) =>
  quantidade != null && quantidade > 0 ? `${quantidade.toLocaleString("pt-BR")} un.` : "—";

const formatarDataHora = (valor: string) => {
  const data = new Date(valor);
  return valor && Number.isFinite(data.getTime()) ? dataHoraBrasilia.format(data) : "—";
};

const mensagemDaApi = async (error: unknown, fallback: string) => {
  if (!isAxiosError(error)) return fallback;
  if (error.response?.status === 403) {
    return "Seu perfil não tem permissão para acessar relatórios.";
  }

  let dados = error.response?.data;
  if (dados instanceof Blob) {
    try {
      dados = JSON.parse(await dados.text());
    } catch {
      return fallback;
    }
  }

  return typeof dados?.erro === "string" ? dados.erro : fallback;
};

const CustomReportsCard = () => {
  const [tipo, setTipo] = useState<TipoRelatorio>("TODOS");
  const [periodo, setPeriodo] = useState(obterPeriodoAtual);
  const { dataInicio, dataFim } = periodo;
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [exportando, setExportando] = useState<Formato | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const requisicaoPreview = useRef<AbortController | null>(null);

  useEffect(() => () => requisicaoPreview.current?.abort(), []);

  const limparPreview = () => {
    requisicaoPreview.current?.abort();
    setCarregando(false);
    setPreview(null);
    setErro(null);
  };

  const obterFiltros = (tipoAtual: TipoRelatorio) => {
    if (!dataInicio || !dataFim) {
      setErro("Informe as datas de início e fim.");
      return null;
    }

    if (dataFim < dataInicio) {
      setErro("A data final deve ser igual ou posterior à data inicial.");
      return null;
    }

    return { dataInicio, dataFim, tipo: tipoAtual === "TODOS" ? undefined : tipoAtual };
  };

  const gerarPreview = async (tipoAtual = tipo) => {
    limparPreview();
    const params = obterFiltros(tipoAtual);
    if (!params) return;

    const controller = new AbortController();
    requisicaoPreview.current = controller;
    setCarregando(true);

    try {
      const { data } = await api.get<PreviewData>("/api/relatorio/preview", {
        params,
        signal: controller.signal,
      });
      if (!controller.signal.aborted) setPreview(data);
    } catch (error) {
      const mensagem = await mensagemDaApi(error, "Não foi possível gerar a prévia do relatório.");
      if (!controller.signal.aborted) setErro(mensagem);
    } finally {
      if (!controller.signal.aborted) setCarregando(false);
    }
  };

  const exportar = async (formato: Formato) => {
    if (exportando || carregando) return;

    setErro(null);
    const filtros = obterFiltros(tipo);
    if (!filtros) return;

    setExportando(formato);
    try {
      const { data } = await api.get<Blob>("/api/export/inventario", {
        params: { ...filtros, formato },
        responseType: "blob",
      });
      const tipoArquivo = formato === "PDF"
        ? "application/pdf"
        : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      if (data.type.split(";")[0] !== tipoArquivo || !data.size) {
        throw new Error("Arquivo de relatório inválido.");
      }

      const urlApi = window.URL;
      const url = urlApi.createObjectURL(data);
      const link = document.createElement("a");
      link.href = url;
      link.download = "relatorio_movimentacao." + (formato === "EXCEL" ? "xlsx" : "pdf");
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => urlApi.revokeObjectURL(url), 1000);
    } catch (error) {
      setErro(await mensagemDaApi(error, "Não foi possível baixar o relatório."));
    } finally {
      setExportando(null);
    }
  };

  return (
    <section aria-labelledby="relatorio-titulo" className="flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
          <FileText aria-hidden="true" className="size-4" />
        </span>
        <div>
          <h2 id="relatorio-titulo" className="font-semibold leading-tight">Relatórios personalizados</h2>
          <p className="mt-1 text-sm text-muted-foreground">Consulte e exporte movimentações.</p>
        </div>
      </div>

      <form onSubmit={(event) => { event.preventDefault(); void gerarPreview(); }} noValidate className="space-y-4">
        <fieldset disabled={exportando !== null} className="min-w-0 space-y-3">
          <div className="space-y-1.5">
            <label htmlFor="relatorio-tipo" className="text-sm font-medium">Tipo de movimentação</label>
            <select
              id="relatorio-tipo"
              value={tipo}
              onChange={(event) => {
                const selecionado = event.target.value as TipoRelatorio;
                setTipo(selecionado);
                if (dataInicio && dataFim) void gerarPreview(selecionado);
                else limparPreview();
              }}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="TODOS">Todos os tipos</option>
              {Object.entries(tipos).map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0 space-y-1.5">
              <label htmlFor="relatorio-data-inicio" className="text-sm font-medium">Data inicial</label>
              <Input
                id="relatorio-data-inicio"
                type="date"
                value={dataInicio}
                max={dataFim || undefined}
                onChange={(event) => { setPeriodo({ ...periodo, dataInicio: event.target.value }); limparPreview(); }}
                className="h-9 min-w-0 px-2 [color-scheme:dark]"
              />
            </div>
            <div className="min-w-0 space-y-1.5">
              <label htmlFor="relatorio-data-fim" className="text-sm font-medium">Data final</label>
              <Input
                id="relatorio-data-fim"
                type="date"
                value={dataFim}
                min={dataInicio || undefined}
                onChange={(event) => { setPeriodo({ ...periodo, dataFim: event.target.value }); limparPreview(); }}
                className="h-9 min-w-0 px-2 [color-scheme:dark]"
              />
            </div>
          </div>
        </fieldset>

        <Button type="submit" size="sm" className="w-full text-background" disabled={carregando || exportando !== null}>
          {carregando && <Loader2 aria-hidden="true" className="animate-spin" />}
          {carregando ? "Gerando prévia…" : "Gerar prévia"}
        </Button>
      </form>

      {erro && (
        <p role="alert" className="flex items-start gap-2 rounded-md bg-destructive/10 p-2.5 text-sm text-destructive">
          <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {erro}
        </p>
      )}

      {preview && (
        <div className="overflow-hidden rounded-lg border border-border text-xs">
          <p role="status" className="border-b border-border bg-muted/50 px-3 py-2 text-sm font-medium">
            {preview.total.toLocaleString("pt-BR")} {preview.total === 1 ? "movimentação" : "movimentações"}
            {preview.totalUnidades != null && preview.total > 0 && (
              <span className="font-normal text-muted-foreground"> · {preview.totalUnidades.toLocaleString("pt-BR")} unidades</span>
            )}
          </p>

          {preview.total === 0 ? (
            <p className="px-3 py-4 text-sm text-muted-foreground">Nenhuma movimentação no período selecionado.</p>
          ) : (
            <>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-2 border-b border-border px-3 py-2">
                {Object.entries(tipos).map(([valor, rotulo]) => (
                  <div key={valor} className="flex justify-between gap-1.5">
                    <dt className="text-muted-foreground">{rotulo}</dt>
                    <dd className="font-semibold tabular-nums">{(preview.resumo[valor] ?? 0).toLocaleString("pt-BR")}</dd>
                  </div>
                ))}
              </dl>

              <div className="max-h-56 overflow-auto">
                <table className="w-full text-left" aria-label="Prévia das movimentações">
                  <thead className="sticky top-0 bg-card text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-3 py-2 font-medium">Tipo e data</th>
                      <th scope="col" className="px-3 py-2 font-medium">Produto / lote</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">Qtd.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {preview.movimentacoes.map((movimentacao) => (
                      <tr key={movimentacao.id_movimentacao} className="align-top">
                        <td className="px-3 py-2">
                          <div className="font-medium">{movimentacao.tipo_movimentacao}</div>
                          <time dateTime={movimentacao.data_hora} className="whitespace-nowrap text-muted-foreground">
                            {formatarDataHora(movimentacao.data_hora)}
                          </time>
                        </td>
                        <td className="break-words px-3 py-2">
                          <div className="font-medium">{movimentacao.pacote?.lote?.produto?.nome ?? "—"}</div>
                          {movimentacao.pacote?.lote?.codigo_lote && (
                            <div className="text-muted-foreground">{movimentacao.pacote.lote.codigo_lote}</div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                          {formatarQuantidade(movimentacao.pacote?.quantidade)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {preview.total > preview.movimentacoes.length && (
                <p className="border-t border-border px-3 py-2 text-muted-foreground">
                  {preview.movimentacoes.length} registros mais recentes. Exporte para consultar todos.
                </p>
              )}
            </>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 border-t border-border pt-4">
        <Button type="button" variant="outline" size="sm" disabled={carregando || exportando !== null} onClick={() => exportar("PDF")}>
          {exportando === "PDF" ? <Loader2 aria-hidden="true" className="animate-spin" /> : <FileDown aria-hidden="true" />}
          Baixar PDF
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={carregando || exportando !== null} onClick={() => exportar("EXCEL")}>
          {exportando === "EXCEL" ? <Loader2 aria-hidden="true" className="animate-spin" /> : <FileSpreadsheet aria-hidden="true" />}
          Baixar Excel
        </Button>
      </div>
    </section>
  );
};

export default CustomReportsCard;
