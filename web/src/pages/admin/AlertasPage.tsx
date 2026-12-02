import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowLeft, RefreshCw, ShieldAlert } from "lucide-react";
import { fetchDashboardData, type DashboardData } from "@/lib/adminService";
import { alertaDeValidade, formatarTipoAlerta } from "@/lib/alertas";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

const diasAteValidade = (valor?: string) => {
  if (!valor) return null;
  const [ano, mes, dia] = valor.split("-").map(Number);
  if (!ano || !mes || !dia) return null;
  const hoje = new Date();
  const hojeUTC = Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  return Math.round((Date.UTC(ano, mes - 1, dia) - hojeUTC) / 86400000);
};

const prazoValidade = (dias: number | null) => {
  if (dias === null) return "Sem data";
  if (dias < 0) return `Vencido há ${Math.abs(dias)} ${Math.abs(dias) === 1 ? "dia" : "dias"}`;
  if (dias === 0) return "Vence hoje";
  if (dias === 1) return "Vence amanhã";
  return `Vence em ${dias} dias`;
};

const coresUrgencia = (dias: number | null) => {
  if (dias !== null && dias < 0) return { ponto: "bg-red-500", badge: "border-red-500/30 bg-red-500/15 text-red-300" };
  if (dias === 0) return { ponto: "bg-orange-500", badge: "border-orange-500/30 bg-orange-500/15 text-orange-300" };
  if (dias !== null && dias <= 7) return { ponto: "bg-amber-500", badge: "border-amber-500/30 bg-amber-500/15 text-amber-300" };
  return { ponto: "bg-stone-500", badge: "border-stone-500/30 bg-stone-500/10 text-stone-300" };
};

const agruparAlertas = (alertas: DashboardData["alertasRecentes"]) => {
  const grupos = alertas.reduce((resultado, alerta) => {
    const chave = alerta.lote?.id_lote ? String(alerta.lote.id_lote) : `alerta-${alerta.id_alerta}`;
    const existente = resultado[chave];
    if (!existente) resultado[chave] = { ...alerta, quantidadeRegistros: 1 };
    else {
      existente.quantidadeRegistros += 1;
      if (new Date(alerta.data_hora).getTime() > new Date(existente.data_hora).getTime()) {
        resultado[chave] = { ...alerta, quantidadeRegistros: existente.quantidadeRegistros };
      }
    }
    return resultado;
  }, {} as Record<string, DashboardData["alertasRecentes"][number] & { quantidadeRegistros: number }>);
  return Object.values(grupos).sort((a, b) => new Date(b.data_hora).getTime() - new Date(a.data_hora).getTime());
};

export function AlertasPage() {
  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ["adminDashboard"],
    queryFn: fetchDashboardData,
  });
  const alertas = agruparAlertas(data?.alertasRecentes ?? []);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link to="/admin" className="mb-2 inline-flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" />Voltar ao dashboard</Link>
          <h2 className="text-2xl font-semibold tracking-tight">Todos os alertas</h2>
          <p className="mt-1 text-sm text-muted-foreground">Alertas agrupados por lote e ordenados do mais recente para o mais antigo.</p>
        </div>
        <Button variant="outline" size="sm" className="gap-2 border-stone-700 text-stone-200 hover:border-stone-500 hover:bg-stone-800 hover:text-stone-50" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />Atualizar
        </Button>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Histórico de alertas</CardTitle>
          <CardDescription>{data?.totalAlertasRegistrados ?? 0} registros no total · {alertas.length} grupos exibidos</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? <p className="py-8 text-center text-sm text-muted-foreground">Carregando alertas...</p>
            : isError ? <p className="py-8 text-center text-sm text-destructive">Não foi possível carregar os alertas.</p>
            : alertas.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">Nenhum alerta registrado.</p>
            : <div className="space-y-4">
              {alertas.map((alerta) => {
                const validade = alertaDeValidade(alerta.tipo_alerta);
                const dias = validade ? diasAteValidade(alerta.lote?.data_validade) : null;
                const cores = coresUrgencia(dias);
                const titulo = dias === null ? formatarTipoAlerta(alerta.tipo_alerta)
                  : dias < 0 ? "Validade vencida" : dias === 0 ? "Vencimento hoje" : "Vencimento próximo";
                const detalhes = validade
                  ? [alerta.lote?.produto?.nome, alerta.lote?.codigo_lote ? `Lote ${alerta.lote.codigo_lote}` : null].filter(Boolean).join(" · ")
                  : alerta.mensagem;
                return <div key={alerta.id_alerta} className="flex gap-3 border-b border-border/70 pb-4 last:border-0 last:pb-0">
                  <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${cores.ponto}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium text-stone-100">{titulo}</p>
                      <span className="text-xs text-muted-foreground">{new Date(alerta.data_hora).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <p className="text-sm text-muted-foreground">{detalhes || "Alerta de estoque"}</p>
                      {alerta.quantidadeRegistros > 1 && <Badge variant="outline" className="border-stone-500/30 bg-stone-500/10 text-stone-300">{alerta.quantidadeRegistros} registros agrupados</Badge>}
                      {validade && alerta.lote?.data_validade && <Badge variant="outline" className={cores.badge}>{prazoValidade(dias)}</Badge>}
                    </div>
                  </div>
                </div>;
              })}
            </div>}
        </CardContent>
      </Card>
    </div>
  );
}
