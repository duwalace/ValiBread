import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { AlertaValidade, GrupoValidade, ItensVencidos } from "@/hooks/useDashboard";

const numero = new Intl.NumberFormat("pt-BR");

function FaixasValidade({ grupos, vazio }: { grupos: GrupoValidade[]; vazio: string }) {
  if (grupos.every(grupo => grupo.quantidade === 0)) {
    return <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">{vazio}</p>;
  }

  const maior = Math.max(...grupos.map(grupo => grupo.quantidade));
  return (
    <ul className="space-y-5">
      {grupos.map(grupo => (
        <li key={grupo.nome}>
          <div className="mb-2 flex justify-between gap-2 text-sm">
            <span>{grupo.nome}</span><span className="font-semibold tabular-nums">{numero.format(grupo.quantidade)}</span>
          </div>
          <div className="h-2 rounded-full bg-muted" aria-hidden="true">
            <div className="h-full rounded-full" style={{ width: `${100 * grupo.quantidade / maior}%`, backgroundColor: grupo.cor }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function ExpiryAlertCard({ proximos, vencidos }: { proximos: AlertaValidade; vencidos: ItensVencidos }) {
  const [aba, setAba] = useState("proximos");
  return (
    <section className="min-w-0 rounded-xl border bg-card p-4 sm:p-5" aria-labelledby="titulo-validade">
      <h2 id="titulo-validade" className="text-lg font-semibold">Validade do estoque</h2>
      <p className="mt-1 text-sm text-muted-foreground">Pacotes por faixa de vencimento</p>
      <Tabs value={aba} onValueChange={setAba} className="mt-4">
        <TabsList aria-label="Faixas de validade">
          <TabsTrigger value="proximos">A vencer <span className="ml-2 tabular-nums text-muted-foreground">{proximos.totalCriticos}</span></TabsTrigger>
          <TabsTrigger value="vencidos">Vencidos <span className="ml-2 tabular-nums text-muted-foreground">{vencidos.totalVencidos}</span></TabsTrigger>
        </TabsList>
        <TabsContent value="proximos" className="mt-5"><FaixasValidade grupos={proximos.grupos} vazio="Nenhum pacote vence nos próximos 7 dias nesta seleção." /></TabsContent>
        <TabsContent value="vencidos" className="mt-5"><FaixasValidade grupos={vencidos.grupos} vazio="Nenhum pacote vencido nesta seleção." /></TabsContent>
      </Tabs>
    </section>
  );
}
