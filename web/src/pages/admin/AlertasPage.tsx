import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowLeft, CalendarClock, ChevronRight, RefreshCw, ShieldAlert } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { chaveNotificacoes, fetchNotificacoes, plural, tempoRelativo, type Notificacao } from "@/lib/notificacoes";
import { formatarDia } from "@/lib/datas";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

// Os alertas são calculados na hora pelo backend, com a mesma regra dos cards
// "A vencer" e "Vencidos" do dashboard. Por isso os números batem.

type Filtro = "todos" | "vencido" | "vencendo" | "outros";
const FILTROS: { valor: Filtro; rotulo: string }[] = [
  { valor: "todos", rotulo: "Todos" },
  { valor: "vencido", rotulo: "Vencidos" },
  { valor: "vencendo", rotulo: "A vencer" },
  { valor: "outros", rotulo: "Leitores, estoque e cadastros" },
];

const passaNoFiltro = (item: Notificacao, filtro: Filtro) =>
  filtro === "todos" || (filtro === "outros" ? !["vencido", "vencendo"].includes(item.tipo) : item.tipo === filtro);

const prazo = (dias?: number) => {
  if (dias === undefined) return null;
  if (dias < 0) return `Vencido há ${plural(Math.abs(dias), "dia", "dias")}`;
  if (dias === 0) return "Vence hoje";
  if (dias === 1) return "Vence amanhã";
  return `Vence em ${dias} dias`;
};

const cores = (item: Notificacao) => {
  if (item.tipo === "vencido") return { ponto: "bg-red-500", badge: "border-red-500/30 bg-red-500/15 text-red-300" };
  if (item.tipo === "vencendo" && (item.dias ?? 99) <= 3) return { ponto: "bg-orange-500", badge: "border-orange-500/30 bg-orange-500/15 text-orange-300" };
  if (item.tipo === "vencendo") return { ponto: "bg-amber-500", badge: "border-amber-500/30 bg-amber-500/15 text-amber-300" };
  if (item.tipo === "leitor") return { ponto: "bg-sky-500", badge: "" };
  if (item.tipo === "cadastro") return { ponto: "bg-emerald-500", badge: "" };
  return { ponto: "bg-stone-500", badge: "" };
};

function CardResumo({ titulo, valor, detalhe, icone, cor }: { titulo: string; valor: number; detalhe: string; icone: ReactNode; cor: string }) {
  return (
    <Card>
      <CardContent className="flex items-start gap-3 p-5">
        <div className={`rounded-lg p-2 ${cor}`}>{icone}</div>
        <div>
          <p className="text-sm text-muted-foreground">{titulo}</p>
          <p className="text-2xl font-semibold tabular-nums">{valor}</p>
          <p className="text-xs text-muted-foreground">{detalhe}</p>
        </div>
      </CardContent>
    </Card>
  );
}

export function AlertasPage() {
  const { user } = useAuth();
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: chaveNotificacoes(user?.id ?? "anonimo", true),
    queryFn: () => fetchNotificacoes(true),
    refetchInterval: 60_000,
  });

  const itens = data?.notificacoes ?? [];
  const resumo = data?.resumo;
  const outros = itens.filter((item) => passaNoFiltro(item, "outros")).length;
  const visiveis = itens.filter((item) => passaNoFiltro(item, filtro));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link to="/admin" className="mb-2 inline-flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" />Voltar ao dashboard</Link>
          <h2 className="text-2xl font-semibold tracking-tight">Alertas</h2>
          <p className="mt-1 text-sm text-muted-foreground">Situação atual do estoque, dos leitores e dos cadastros. Some sozinho quando o problema é resolvido.</p>
        </div>
        <Button variant="outline" size="sm" className="gap-2 border-stone-700 text-stone-200 hover:border-stone-500 hover:bg-stone-800 hover:text-stone-50" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />Atualizar
        </Button>
      </div>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <CardResumo titulo="Vencidos" valor={resumo?.pacotes_vencidos ?? 0} detalhe={`pacotes ainda no estoque · ${plural(resumo?.lotes_vencidos ?? 0, "lote", "lotes")}`}
          icone={<AlertTriangle className="h-5 w-5" />} cor="bg-red-500/10 text-red-400" />
        <CardResumo titulo="A vencer" valor={resumo?.pacotes_a_vencer ?? 0} detalhe={`pacotes que vencem hoje ou em até 7 dias · ${plural(resumo?.lotes_a_vencer ?? 0, "lote", "lotes")}`}
          icone={<CalendarClock className="h-5 w-5" />} cor="bg-amber-500/10 text-amber-400" />
        <CardResumo titulo="Outros alertas" valor={outros} detalhe="leitores sem sinal, estoque baixo e cadastros pendentes"
          icone={<ShieldAlert className="h-5 w-5" />} cor="bg-sky-500/10 text-sky-400" />
      </section>

      <Card>
        <CardHeader className="space-y-3">
          <div>
            <CardTitle className="text-base">Lista de alertas</CardTitle>
            <CardDescription>Validade agrupada por lote, do mais urgente para o menos urgente · {plural(itens.length, "alerta", "alertas")}</CardDescription>
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar alertas">
            {FILTROS.map(({ valor, rotulo }) => (
              <button key={valor} type="button" onClick={() => setFiltro(valor)} aria-pressed={filtro === valor}
                className={`rounded-full border px-3 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${filtro === valor ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}>
                {rotulo}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? <p className="py-8 text-center text-sm text-muted-foreground">Carregando alertas...</p>
            : isError ? <p className="py-8 text-center text-sm text-destructive">Não foi possível carregar os alertas.</p>
            : visiveis.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">Nenhum alerta {filtro === "todos" ? "no momento" : "neste filtro"}.</p>
            : <div className="space-y-4">
              {visiveis.map((item) => {
                const cor = cores(item);
                const textoPrazo = prazo(item.dias);
                return (
                  <Link key={item.id} to={item.link} className="group flex gap-3 rounded-md border-b border-border/70 pb-4 last:border-0 last:pb-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                    <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${cor.ponto}`} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-medium text-stone-100">{item.titulo}</p>
                        <span className="text-xs text-muted-foreground">
                          {item.data_validade ? `Validade ${formatarDia(item.data_validade)}` : item.data ? tempoRelativo(item.data) : ""}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{item.descricao}</p>
                        {textoPrazo && <Badge variant="outline" className={cor.badge}>{textoPrazo}</Badge>}
                        {item.pacotes !== undefined && <Badge variant="outline" className="border-stone-500/30 bg-stone-500/10 text-stone-300">{plural(item.pacotes, "pacote", "pacotes")}</Badge>}
                      </div>
                    </div>
                    <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                  </Link>
                );
              })}
            </div>}
        </CardContent>
      </Card>
    </div>
  );
}
