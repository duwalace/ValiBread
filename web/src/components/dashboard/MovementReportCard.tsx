import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { MovimentacaoSemana } from "@/hooks/useDashboard";

const series = [
  { chave: "entradas", nome: "Entradas", cor: "#5bc9ac" },
  { chave: "saidas", nome: "Saídas", cor: "#f4a46b" },
] as const;
const formatar = new Intl.NumberFormat("pt-BR");
const eixo = { fill: "hsl(var(--muted-foreground))", fontSize: 12 };

export default function MovementReportCard({ semanas, filtrado }: { semanas: MovimentacaoSemana[]; filtrado: boolean }) {
  // O backend manda o mês dividido em semanas; aqui somamos tudo para mostrar o total do mês.
  const totais = series.map(({ chave, nome, cor }) => ({ nome, cor, total: semanas.reduce((soma, semana) => soma + semana[chave], 0) }));
  const temMovimentos = totais.some(item => item.total > 0);
  const mes = semanas[0]?.nome.split(" ")[1];

  return (
    <section className="min-w-0 rounded-xl border bg-card p-4 sm:p-5" aria-labelledby="titulo-movimentacao">
      <h2 id="titulo-movimentacao" className="text-lg font-semibold">Movimentação do mês</h2>
      <p className="mt-1 text-sm text-muted-foreground">{filtrado ? "Total de registros da seleção" : "Total de registros de todo o estoque"}{mes ? ` · ${mes}.` : ""}</p>
      {temMovimentos ? (
        <>
          <div className="mt-4 flex flex-wrap gap-4">
            {totais.map(({ nome, cor, total }) => (
              <div key={nome} className="flex items-center gap-2 text-sm text-muted-foreground">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: cor }} aria-hidden="true" />
                {nome} <strong className="font-semibold tabular-nums text-foreground">{formatar.format(total)}</strong>
              </div>
            ))}
          </div>
          <div className="mt-4 h-48 min-w-0" role="img" aria-label={totais.map(({ nome, total }) => `${nome}: ${formatar.format(total)}`).join(", ")}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={totais} layout="vertical" margin={{ top: 0, right: 12, bottom: 0, left: 0 }}>
                <CartesianGrid horizontal={false} stroke="hsl(var(--border))" strokeDasharray="4 4" />
                <XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false} tick={eixo} />
                <YAxis type="category" dataKey="nome" width={70} tickLine={false} axisLine={false} tick={eixo} />
                <Tooltip
                  cursor={{ fill: "hsl(var(--muted))" }}
                  contentStyle={{ background: "hsl(var(--popover))", borderColor: "hsl(var(--border))", borderRadius: 8 }}
                  formatter={valor => [formatar.format(Number(valor)), "Registros"]}
                />
                <Bar dataKey="total" name="Registros" radius={[0, 4, 4, 0]} maxBarSize={36} isAnimationActive={false}>
                  {totais.map(item => <Cell key={item.nome} fill={item.cor} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </>
      ) : <p className="mt-5 rounded-lg border border-dashed p-6 text-sm text-muted-foreground">{filtrado ? "Nenhuma entrada ou saída no mês para esta seleção." : "Nenhuma entrada ou saída registrada neste mês."}</p>}
    </section>
  );
}
