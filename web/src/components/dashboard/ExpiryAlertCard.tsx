import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Text, Tooltip, XAxis, YAxis } from "recharts";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { AlertaValidade, GrupoValidade, ItensVencidos } from "@/hooks/useDashboard";

const numero = new Intl.NumberFormat("pt-BR");
const COR_VENCIDOS_MES = "hsl(0, 72%, 58%)";
const eixo = { fill: "hsl(var(--muted-foreground))", fontSize: 12 };

type PropsRotulo = { x?: number; y?: number; width?: number; visibleTicksCount?: number; payload?: { value: string } };

// Quebra o nome da faixa em mais de uma linha quando não cabe embaixo da barra.
function RotuloFaixa({ x = 0, y = 0, width = 0, visibleTicksCount = 1, payload }: PropsRotulo) {
  return (
    <Text x={x} y={y + 6} width={Math.max(width / visibleTicksCount - 2, 40)} textAnchor="middle" verticalAnchor="start" {...eixo}>
      {payload?.value ?? ""}
    </Text>
  );
}

function FaixasValidade({ grupos, vazio }: { grupos: GrupoValidade[]; vazio: string }) {
  if (grupos.every(grupo => grupo.quantidade === 0)) {
    return <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">{vazio}</p>;
  }

  return (
    <div className="h-56 min-w-0" role="img" aria-label={grupos.map(grupo => `${grupo.nome}: ${numero.format(grupo.quantidade)} pacotes`).join(", ")}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={grupos} margin={{ top: 20, right: 6, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeDasharray="4 4" />
          <XAxis dataKey="nome" interval={0} height={48} tickLine={false} axisLine={false} tick={<RotuloFaixa />} />
          <YAxis allowDecimals={false} width={35} tickLine={false} axisLine={false} tick={eixo} />
          <Tooltip
            cursor={{ fill: "hsl(var(--muted))" }}
            contentStyle={{ background: "hsl(var(--popover))", borderColor: "hsl(var(--border))", borderRadius: 8 }}
            formatter={valor => [numero.format(Number(valor)), "Pacotes"]}
          />
          <Bar dataKey="quantidade" name="Pacotes" radius={[4, 4, 0, 0]} maxBarSize={56} isAnimationActive={false}>
            {grupos.map(grupo => <Cell key={grupo.nome} fill={grupo.cor} />)}
            <LabelList dataKey="quantidade" position="top" formatter={(valor: number) => numero.format(valor)} fill="hsl(var(--foreground))" fontSize={12} fontWeight={600} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export default function ExpiryAlertCard({ proximos, vencidos }: { proximos: AlertaValidade; vencidos: ItensVencidos }) {
  const [aba, setAba] = useState("proximos");
  // Quarta barra da aba "A vencer". Só aparece se o backend já envia o campo.
  const gruposProximos = proximos.vencidosMes === undefined
    ? proximos.grupos
    : [...proximos.grupos, { nome: "Vencidos no mês", quantidade: proximos.vencidosMes, cor: COR_VENCIDOS_MES }];
  return (
    <section className="min-w-0 rounded-xl border bg-card p-4 sm:p-5" aria-labelledby="titulo-validade">
      <h2 id="titulo-validade" className="text-lg font-semibold">Validade do estoque</h2>
      <p className="mt-1 text-sm text-muted-foreground">Pacotes por faixa de vencimento</p>
      <Tabs value={aba} onValueChange={setAba} className="mt-4">
        <TabsList aria-label="Faixas de validade">
          <TabsTrigger value="proximos">A vencer <span className="ml-2 tabular-nums text-muted-foreground">{proximos.totalCriticos}</span></TabsTrigger>
          <TabsTrigger value="vencidos">Vencidos <span className="ml-2 tabular-nums text-muted-foreground">{vencidos.totalVencidos}</span></TabsTrigger>
        </TabsList>
        <TabsContent value="proximos" className="mt-5"><FaixasValidade grupos={gruposProximos} vazio="Nenhum pacote vence nos próximos 7 dias nesta seleção." /></TabsContent>
        <TabsContent value="vencidos" className="mt-5"><FaixasValidade grupos={vencidos.grupos} vazio="Nenhum pacote vencido nesta seleção." /></TabsContent>
      </Tabs>
    </section>
  );
}
