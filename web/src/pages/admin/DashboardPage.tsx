import React from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CalendarClock,
  ClipboardList,
  Package,
  PackageCheck,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import {
  Bar,
  BarChart,
  Cell,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAuth } from "@/contexts/AuthContext";
import { useQuery } from "@tanstack/react-query";
import { fetchDashboardData, type DashboardData } from "@/lib/adminService";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

const formatarDataHora = (valor?: string) => {
  if (!valor) return "Data não informada";
  const data = new Date(valor);
  return Number.isNaN(data.getTime())
    ? "Data não informada"
    : data.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
};

const formatarValidade = (valor?: string) => {
  if (!valor) return "Sem validade";
  const [ano, mes, dia] = valor.split("-");
  return ano && mes && dia ? `${dia}/${mes}/${ano}` : valor;
};

const calcularDiasValidade = (valor?: string) => {
  if (!valor) return null;
  const [ano, mes, dia] = valor.split("-").map(Number);
  if (!ano || !mes || !dia) return null;
  const hoje = new Date();
  const hojeUTC = Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  return Math.round((Date.UTC(ano, mes - 1, dia) - hojeUTC) / 86400000);
};

const formatarTipoAlerta = (tipo?: string) => ({
  VENCIMENTO_PROXIMO: "Vencimento próximo",
  VALIDADE: "Validade",
  ESTOQUE_BAIXO: "Estoque baixo",
  ETIQUETA_INATIVA: "Etiqueta RFID inativa",
}[tipo || ""] || (tipo || "Alerta").replace(/_/g, " ").toLowerCase().replace(/^./, letra => letra.toUpperCase()));

const formatarMensagemAlerta = (mensagem?: string) => {
  const texto = mensagem || "Alerta registrado.";
  const marcador = "vence em ";
  const indice = texto.toLowerCase().indexOf(marcador);
  if (indice < 0) return texto;
  const trecho = texto.slice(indice + marcador.length);
  const dias = Number.parseInt(trecho, 10);
  if (!Number.isFinite(dias) || !trecho.startsWith(String(dias) + " dia(s)")) return texto;
  const prazo = dias === 0 ? "vence hoje" : dias === 1 ? "vence amanh\u00e3" : "vence em " + dias + " dias";
  return texto.slice(0, indice) + prazo + texto.slice(indice + marcador.length + (String(dias) + " dia(s)").length);
};

const estiloUrgencia = (dias: number | null) => {
  if (dias !== null && dias < 0) return { ponto: "bg-red-500", badge: "border-red-500/30 bg-red-500/15 text-red-300 font-medium" };
  if (dias === 0) return { ponto: "bg-orange-500", badge: "border-orange-500/30 bg-orange-500/15 text-orange-300 font-medium" };
  if (dias !== null && dias <= 7) return { ponto: "bg-amber-500", badge: "border-amber-500/30 bg-amber-500/15 text-amber-300 font-medium" };
  return { ponto: "bg-stone-500", badge: "border-stone-500/30 bg-stone-500/10 text-stone-300" };
};

const tituloAlertaValidade = (dias: number | null, tipo?: string) => {
  if (dias !== null && dias < 0) return "Validade vencida";
  if (dias === 0) return "Vencimento hoje";
  if (dias === null) return formatarTipoAlerta(tipo);
  return "Vencimento próximo";
};

const mensagemAtualizada = (alerta: DashboardData["alertasRecentes"][number]) => {
  const nome = alerta.lote?.produto?.nome;
  const lote = alerta.lote?.codigo_lote;
  const dias = calcularDiasValidade(alerta.lote?.data_validade);
  const prazo = formatarPrazoValidade(dias).toLowerCase();
  return [nome, lote ? `lote ${lote}` : null, prazo].filter(Boolean).join(" · ") || prazo;
};

const formatarPrazoValidade = (dias: number | null) => {
  if (dias === null) return "Sem data";
  if (dias < 0) return `Vencido há ${Math.abs(dias)} ${Math.abs(dias) === 1 ? "dia" : "dias"}`;
  if (dias === 0) return "Vence hoje";
  if (dias === 1) return "Vence amanhã";
  return `Vence em ${dias} dias`;
};

export function DashboardPage() {
  const { user } = useAuth();
  const [animacaoInicialAtiva, setAnimacaoInicialAtiva] = React.useState(true);
  const barrasAnimadas = React.useRef(0);
  const [indiceSemanaAtiva, setIndiceSemanaAtiva] = React.useState<number | null>(null);

  const concluirAnimacaoInicial = () => {
    barrasAnimadas.current += 1;
    if (barrasAnimadas.current >= 2) setAnimacaoInicialAtiva(false);
  };

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["adminDashboard"],
    queryFn: fetchDashboardData,
  });

  const totalItens = data?.visaoGeral?.totalItens ?? 0;
  const paraEntrega = data?.visaoGeral?.marcadosEntrega ?? 0;
  const alertasValidade = data?.alertaValidade?.totalCriticos ?? 0;
  const itensVencidos = data?.itensVencidos?.totalVencidos ?? 0;
  const movimentacoes = data?.movimentacaoMes ?? [];
  const alertasAgrupados = Object.values((data?.alertasRecentes ?? []).reduce((grupos, alerta) => {
    const chave = alerta.lote?.id_lote ? String(alerta.lote.id_lote) : `alerta-${alerta.id_alerta}`;
    const atual = grupos[chave];
    if (!atual) grupos[chave] = { ...alerta, quantidadeRegistros: 1 };
    else {
      atual.quantidadeRegistros += 1;
      if (new Date(alerta.data_hora).getTime() > new Date(atual.data_hora).getTime()) {
        grupos[chave] = { ...alerta, quantidadeRegistros: atual.quantidadeRegistros };
      }
    }
    return grupos;
  }, {} as Record<string, DashboardData["alertasRecentes"][number] & { quantidadeRegistros: number }>));
  const alertasRecentes = alertasAgrupados.sort((a, b) => {
    const diasA = calcularDiasValidade(a.lote?.data_validade);
    const diasB = calcularDiasValidade(b.lote?.data_validade);
    const gravidadeA = diasA === null ? 3 : diasA < 0 ? 0 : diasA === 0 ? 1 : 2;
    const gravidadeB = diasB === null ? 3 : diasB < 0 ? 0 : diasB === 0 ? 1 : 2;
    if (gravidadeA !== gravidadeB) return gravidadeA - gravidadeB;
    return new Date(b.data_hora).getTime() - new Date(a.data_hora).getTime();
  });
  const inventarioFEFO = data?.inventarioAtivoFEFO ?? [];

  const totalEntradas = movimentacoes.reduce((total, item) => total + (item.entradas ?? 0), 0);
  const totalSaidas = movimentacoes.reduce((total, item) => total + (item.saidas ?? 0), 0);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="space-y-2">
          <div className="h-8 w-56 rounded-md bg-muted animate-pulse" />
          <div className="h-4 w-80 max-w-full rounded-md bg-muted animate-pulse" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="h-32 rounded-xl border border-border bg-card animate-pulse" />
          ))}
        </div>
        <div className="grid gap-4 xl:grid-cols-5">
          <div className="h-80 rounded-xl border border-border bg-card animate-pulse xl:col-span-3" />
          <div className="h-80 rounded-xl border border-border bg-card animate-pulse xl:col-span-2" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-[320px] flex-col items-center justify-center rounded-xl border border-destructive/20 bg-destructive/5 p-8 text-center">
        <ShieldAlert className="mb-3 h-10 w-10 text-destructive" />
        <h2 className="text-lg font-semibold">Não foi possível carregar o dashboard</h2>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">
          Verifique a conexão com o servidor e tente carregar os indicadores novamente.
        </p>
        <Button variant="outline" className="mt-5 gap-2" onClick={() => refetch()}>
          <RefreshCw className="h-4 w-4" /> Tentar novamente
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-7">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">Dashboard de Gestão</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Olá, {user?.name || "usuário"}. Acompanhe a situação do estoque e as atividades recentes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs text-muted-foreground">
            Atualizado em {formatarDataHora(data?.geradoEm)}
          </span>
          <Button variant="outline" size="sm" className="gap-2 border-stone-700 text-stone-200 hover:border-stone-500 hover:bg-stone-800 hover:text-stone-50" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
            Atualizar
          </Button>
        </div>
      </div>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="relative overflow-hidden border-border/80">
          <CardContent className="flex items-start justify-between p-5">
            <div>
              <p className="text-sm font-medium text-muted-foreground">Pacotes ativos</p>
              <p className="mt-3 text-3xl font-semibold tracking-tight tabular-nums">{totalItens}</p>
              <p className="mt-1 text-xs text-muted-foreground">Em estoque ou separados</p>
            </div>
            <div className="rounded-lg bg-primary/10 p-3 text-primary"><Package className="h-5 w-5" /></div>
          </CardContent>
          <div className="absolute inset-x-0 bottom-0 h-1 bg-primary/70" />
        </Card>

        <Card className="relative overflow-hidden border-border/80">
          <CardContent className="flex items-start justify-between p-5">
            <div>
              <p className="text-sm font-medium text-muted-foreground">Aguardando expedição</p>
              <p className="mt-3 text-3xl font-semibold tracking-tight tabular-nums">{paraEntrega}</p>
              <p className="mt-1 text-xs text-muted-foreground">Pacotes com status separado</p>
            </div>
            <div className="rounded-lg bg-blue-500/10 p-3 text-blue-400"><PackageCheck className="h-5 w-5" /></div>
          </CardContent>
          <div className="absolute inset-x-0 bottom-0 h-1 bg-blue-500/70" />
        </Card>

        <Card className="relative overflow-hidden border-border/80">
          <CardContent className="flex items-start justify-between p-5">
            <div>
              <p className="text-sm font-medium text-muted-foreground">Validade próxima</p>
              <p className="mt-3 text-3xl font-semibold tracking-tight tabular-nums">{alertasValidade}</p>
              <p className="mt-1 text-xs text-muted-foreground">Pacotes não expedidos com vencimento em até 7 dias</p>
            </div>
            <div className="rounded-lg bg-amber-500/10 p-3 text-amber-600 dark:text-amber-400"><CalendarClock className="h-5 w-5" /></div>
          </CardContent>
          <div className="absolute inset-x-0 bottom-0 h-1 bg-amber-500/70" />
        </Card>

        <Card className="relative overflow-hidden border-border/80">
          <CardContent className="flex items-start justify-between p-5">
            <div>
              <p className="text-sm font-medium text-muted-foreground">Itens vencidos</p>
              <p className="mt-3 text-3xl font-semibold tracking-tight tabular-nums">{itensVencidos}</p>
              <p className="mt-1 text-xs text-muted-foreground">Pacotes não expedidos com lote vencido</p>
            </div>
            <div className="rounded-lg bg-destructive/10 p-3 text-destructive"><AlertTriangle className="h-5 w-5" /></div>
          </CardContent>
          <div className="absolute inset-x-0 bottom-0 h-1 bg-destructive/70" />
        </Card>
      </section>

      <section className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
            <div className="min-w-0">
              <CardTitle className="text-base">Alertas recentes</CardTitle>
              <CardDescription>Exibindo até 5 de {data?.totalAlertasRegistrados ?? alertasRecentes.length} registros</CardDescription>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <Link to="/admin/alertas" className="text-xs font-medium text-primary hover:text-primary/80">Ver todos</Link>
              <ShieldAlert className="h-5 w-5 text-muted-foreground" />
            </div>
          </CardHeader>
          <CardContent>
            {alertasRecentes.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center">
                <ClipboardList className="mx-auto mb-2 h-7 w-7 text-muted-foreground" />
                <p className="text-sm font-medium">Nenhum alerta recente</p>
                <p className="mt-1 text-xs text-muted-foreground">Quando houver novos alertas, eles aparecerão aqui.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {alertasRecentes.slice(0, 5).map((alerta) => (
                  <div key={alerta.id_alerta} className="flex gap-3 border-b border-border/70 pb-3 last:border-0 last:pb-0">
                    <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${estiloUrgencia(calcularDiasValidade(alerta.lote?.data_validade)).ponto}`} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-medium">{tituloAlertaValidade(calcularDiasValidade(alerta.lote?.data_validade), alerta.tipo_alerta)}</p>
                        <span className="text-xs text-muted-foreground">{formatarDataHora(alerta.data_hora)}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{mensagemAtualizada(alerta)}</p>
                        {alerta.quantidadeRegistros > 1 && <Badge variant="outline" className="border-stone-500/30 bg-stone-500/10 text-stone-300">{alerta.quantidadeRegistros} registros</Badge>}
                        {alerta.lote?.data_validade && (() => {
                          const dias = calcularDiasValidade(alerta.lote.data_validade);
                          return <Badge variant="outline" className={estiloUrgencia(dias).badge}>{formatarPrazoValidade(dias)}</Badge>;
                        })()}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
            <div className="min-w-0">
              <CardTitle className="text-base">Prioridade FEFO</CardTitle>
              <CardDescription>Pacotes ativos ordenados pela validade mais próxima</CardDescription>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <Link to="/admin/estoque" className="text-xs font-medium text-primary hover:text-primary/80">Ver todos</Link>
              <Badge variant="outline">{inventarioFEFO.length} itens</Badge>
            </div>
          </CardHeader>
          <CardContent>
            {inventarioFEFO.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                Nenhum item disponível para exibir.
              </div>
            ) : (
              <div className="space-y-3">
                {inventarioFEFO.slice(0, 5).map((item, index) => (
                  <div key={`${item.lote}-${item.tagRfid}-${index}`} className="flex items-center justify-between gap-3 border-b border-border/70 pb-3 last:border-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{item.nome}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground [overflow-wrap:anywhere]">Lote {item.lote || "—"} · {item.tagRfid || "—"}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-sm font-medium">{formatarValidade(item.dataValidade)}</p>
                      <Badge variant="outline" className={estiloUrgencia(item.diasRestantes).badge}>
                        {formatarPrazoValidade(item.diasRestantes)}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-4">
        <Card className="min-w-0">
          <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-2">
            <div>
              <CardTitle className="text-base">Movimentação do mês</CardTitle>
              <CardDescription>Intervalos semanais do mês (segunda a domingo)</CardDescription>
            </div>
            <Badge variant="outline">Mês atual</Badge>
          </CardHeader>
          <CardContent>
            <div className="mb-4 flex flex-wrap gap-x-5 gap-y-2 text-sm">
              <span className="flex items-center gap-2 text-muted-foreground"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />Entradas <strong className="text-foreground">{totalEntradas}</strong></span>
              <span className="flex items-center gap-2 text-muted-foreground"><span className="h-2.5 w-2.5 rounded-sm bg-orange-500" />Saídas <strong className="text-foreground">{totalSaidas}</strong></span>
              <span className={`ml-auto flex items-center gap-1 text-sm font-medium ${totalEntradas - totalSaidas > 0 ? "text-emerald-500" : totalEntradas - totalSaidas === 0 ? "text-muted-foreground" : "text-orange-500"}`}>
                {totalEntradas - totalSaidas >= 0 ? <ArrowUpRight className="h-4 w-4" /> : <ArrowDownRight className="h-4 w-4" />}
                Saldo {totalEntradas - totalSaidas >= 0 ? "+" : ""}{totalEntradas - totalSaidas}
              </span>
            </div>
            <div className="h-[220px] w-full">
              {movimentacoes.length === 0 ? (
                <div className="flex h-full items-center justify-center rounded-lg bg-muted/30 text-sm text-muted-foreground">
                  Nenhuma movimentação registrada neste mês.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={movimentacoes}
                    margin={{ top: 12, right: 8, left: -18, bottom: 0 }}
                    barGap={4}
                    barCategoryGap="12%"
                    onMouseMove={(estado) => setIndiceSemanaAtiva(typeof estado?.activeTooltipIndex === "number" ? estado.activeTooltipIndex : null)}
                    onMouseLeave={() => setIndiceSemanaAtiva(null)}
                  >
                    <CartesianGrid vertical={false} stroke="hsl(var(--border) / 0.55)" strokeDasharray="3 5" />
                    <XAxis
                      dataKey="nome"
                      tickLine={false}
                      axisLine={false}
                      tick={({ x, y, payload, index }) => (
                        <text x={x} y={y + 12} textAnchor="middle" fill="hsl(var(--muted-foreground))" opacity={index === 0 || index === movimentacoes.length - 1 ? 0.55 : 1} fontSize={12}>
                          {payload.value}
                        </text>
                      )}
                    />
                    <YAxis domain={[0, (max: number) => Math.max(2, max + 1)]} allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} />
                    <Tooltip
                      position={{ y: 0 }}
                      separator=": "
                      isAnimationActive={false}
                      cursor={{ fill: "rgba(255,255,255,0.03)", stroke: "none" }}
                      contentStyle={{ borderRadius: 10, border: "1px solid hsl(var(--border))", background: "hsl(var(--card))", fontSize: 12 }}
                    />
                    <Bar dataKey="entradas" name="Entradas" fill="#16a34a" radius={[4, 4, 0, 0]} barSize={28} isAnimationActive={animacaoInicialAtiva} animationDuration={700} onAnimationEnd={concluirAnimacaoInicial}>
                      {movimentacoes.map((item, index) => <Cell key={`entrada-${index}`} fillOpacity={indiceSemanaAtiva === null || indiceSemanaAtiva === index ? 1 : 0.85} style={{ transition: "fill-opacity 150ms ease" }} />)}
                    </Bar>
                    <Bar dataKey="saidas" name="Saídas" fill="#f97316" radius={[4, 4, 0, 0]} barSize={28} isAnimationActive={animacaoInicialAtiva} animationDuration={700} onAnimationEnd={concluirAnimacaoInicial}>
                      {movimentacoes.map((item, index) => <Cell key={`saida-${index}`} fillOpacity={indiceSemanaAtiva === null || indiceSemanaAtiva === index ? 1 : 0.85} style={{ transition: "fill-opacity 150ms ease" }} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </CardContent>
        </Card>


      </section>


    </div>
  );
}
