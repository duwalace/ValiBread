import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { MovimentacaoSemana } from "@/hooks/useDashboard";

const series = [
  { chave: "entradas", nome: "Entradas", cor: "#5bc9ac" },
  { chave: "saidas", nome: "Saídas", cor: "#f4a46b" },
] as const;
const formatar = new Intl.NumberFormat("pt-BR");

export default function MovementReportCard({ semanas, filtrado }: { semanas: MovimentacaoSemana[]; filtrado: boolean }) {
  const temMovimentos = semanas.some(semana => semana.entradas > 0 || semana.saidas > 0);
  const mes = semanas[0]?.nome.split(" ")[1];

  return (
    <section className="min-w-0 rounded-xl border bg-card p-4 sm:p-5" aria-labelledby="titulo-movimentacao">
      <h2 id="titulo-movimentacao" className="text-lg font-semibold">Movimentação do mês</h2>
      <p className="mt-1 text-sm text-muted-foreground">{filtrado ? "Registros semanais da seleção" : "Registros semanais de todo o estoque"}{mes ? ` · ${mes}.` : ""}</p>
      {temMovimentos ? (
        <>
          <div className="mt-4 flex flex-wrap gap-4">
            {series.map(({ chave, nome, cor }) => (
              <div key={chave} className="flex items-center gap-2 text-sm text-muted-foreground">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: cor }} aria-hidden="true" />
                {nome} <strong className="font-semibold tabular-nums text-foreground">{formatar.format(semanas.reduce((total, semana) => total + semana[chave], 0))}</strong>
              </div>
            ))}
          </div>
          <div className="mt-2 h-56 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={semanas} margin={{ top: 10, right: 6, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeDasharray="4 4" />
                <XAxis dataKey="nome" tickFormatter={rotulo => rotulo.split(" ")[0]} tickLine={false} axisLine={false} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12 }} />
                <YAxis allowDecimals={false} width={35} tickLine={false} axisLine={false} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12 }} />
                <Tooltip cursor={{ fill: "hsl(var(--muted))" }} contentStyle={{ background: "hsl(var(--popover))", borderColor: "hsl(var(--border))", borderRadius: 8 }} />
                {series.map(({ chave, nome, cor }) => <Bar key={chave} dataKey={chave} name={nome} fill={cor} radius={[4, 4, 0, 0]} maxBarSize={30} isAnimationActive={false} />)}
              </BarChart>
            </ResponsiveContainer>
          </div>
          <details className="mt-2 text-sm">
            <summary className="w-fit cursor-pointer text-muted-foreground hover:text-foreground">Ver valores por semana</summary>
            <table className="mt-3 w-full text-left">
              <thead><tr className="text-muted-foreground"><th scope="col">Semana</th><th scope="col">Entradas</th><th scope="col">Saídas</th></tr></thead>
              <tbody>{semanas.map(semana => <tr key={semana.nome} className="border-t"><th scope="row" className="py-1 font-medium">{semana.nome}</th><td>{semana.entradas}</td><td>{semana.saidas}</td></tr>)}</tbody>
            </table>
          </details>
        </>
      ) : <p className="mt-5 rounded-lg border border-dashed p-6 text-sm text-muted-foreground">{filtrado ? "Nenhuma entrada ou saída no mês para esta seleção." : "Nenhuma entrada ou saída registrada neste mês."}</p>}
    </section>
  );
}
