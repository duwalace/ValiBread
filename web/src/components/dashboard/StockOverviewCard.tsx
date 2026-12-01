import { Boxes, CalendarClock, PackageCheck, ShieldAlert } from "lucide-react";
import type { DashboardData } from "@/hooks/useDashboard";

const numero = new Intl.NumberFormat("pt-BR");

export default function StockOverviewCard({ data }: { data: DashboardData }) {
  const indicadores = [
    { rotulo: "Pacotes em estoque", valor: data.visaoGeral.totalItens, detalhe: "Inclui pacotes separados", icone: Boxes, cor: "bg-primary/10 text-primary" },
    { rotulo: "Para entrega", valor: data.visaoGeral.marcadosEntrega, detalhe: "Separados para expedição", icone: PackageCheck, cor: "bg-teal-500/10 text-teal-300" },
    { rotulo: "A vencer", valor: data.alertaValidade.totalCriticos, detalhe: "Vencem hoje ou em até 7 dias", icone: CalendarClock, cor: "bg-amber-500/10 text-amber-300" },
    { rotulo: "Vencidos", valor: data.itensVencidos.totalVencidos, detalhe: "Ainda em estoque", icone: ShieldAlert, cor: "bg-red-500/10 text-red-300" },
  ];

  return (
    <section className="grid gap-3 min-[360px]:grid-cols-2 lg:grid-cols-4" aria-label="Indicadores de estoque">
      {indicadores.map(({ rotulo, valor, detalhe, icone: Icone, cor }) => (
        <article key={rotulo} className="rounded-xl border bg-card p-4 sm:p-5">
          <div className="flex items-center gap-2 sm:gap-3">
            <span className={`shrink-0 rounded-lg p-2 ${cor}`}><Icone className="h-4 w-4" aria-hidden="true" /></span>
            <h2 className="text-sm font-medium">{rotulo}</h2>
          </div>
          <p className="mt-3 text-3xl font-semibold tabular-nums tracking-tight">{numero.format(valor)}</p>
          <p className="mt-1 text-sm text-muted-foreground">{detalhe}</p>
        </article>
      ))}
    </section>
  );
}
