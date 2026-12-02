import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ItemInventario } from "@/hooks/useDashboard";

const POR_PAGINA = 10;
const ordens = [
  ["validade_asc", "Validade mais próxima"],
  ["validade_desc", "Validade mais distante"],
  ["fabricacao_asc", "Fabricação mais antiga"],
  ["fabricacao_desc", "Fabricação mais recente"],
  ["nome_asc", "Produto de A a Z"],
  ["nome_desc", "Produto de Z a A"],
] as const;
type Ordem = typeof ordens[number][0];

function ordenar(a: ItemInventario, b: ItemInventario, ordem: Ordem) {
  if (ordem === "nome_asc" || ordem === "nome_desc") {
    const comparacao = a.nome.localeCompare(b.nome, "pt-BR");
    return ordem === "nome_asc" ? comparacao : -comparacao;
  }
  const valor = (item: ItemInventario) => ordem.startsWith("validade")
    ? item.diasRestantes
    : item.dataFabricacao ? Number(item.dataFabricacao.split("/").reverse().join("")) : null;
  const primeiro = valor(a);
  const segundo = valor(b);
  if (primeiro === null || segundo === null) return Number(primeiro === null) - Number(segundo === null);
  return ordem.endsWith("_asc") ? primeiro - segundo : segundo - primeiro;
}

function validade(dias: number | null) {
  if (dias === null) return { texto: "Sem validade", classe: "bg-muted text-muted-foreground" };
  if (dias < 0) return { texto: `Vencido há ${-dias} d`, classe: "bg-red-500/10 text-red-300" };
  const texto = dias === 0 ? "Vence hoje" : `Vence em ${dias} d`;
  return { texto, classe: dias <= 7 ? "bg-amber-500/10 text-amber-300" : "bg-muted text-muted-foreground" };
}

export default function InventoryTableCard({ itens }: { itens: ItemInventario[] }) {
  const [ordem, setOrdem] = useState<Ordem>("validade_asc");
  const [pagina, setPagina] = useState(1);
  const ordenados = useMemo(() => [...itens].sort((a, b) => ordenar(a, b, ordem)), [itens, ordem]);
  const totalPaginas = Math.max(1, Math.ceil(ordenados.length / POR_PAGINA));
  const paginaAtual = Math.min(pagina, totalPaginas);
  const inicio = (paginaAtual - 1) * POR_PAGINA;

  return (
    <section className="min-w-0 overflow-hidden rounded-xl border bg-card" aria-labelledby="titulo-inventario">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
        <div>
          <h2 id="titulo-inventario" className="text-lg font-semibold">Inventário ativo</h2>
          <p className="mt-1 text-sm text-muted-foreground">Vencimentos mais próximos primeiro por padrão (FEFO)</p>
          {itens.length > 0 && <p className="mt-1 text-xs text-muted-foreground md:hidden">Deslize a tabela para ver quantidade, lote, RFID e datas.</p>}
        </div>
        {itens.length > 0 && (
          <div className="relative">
            <select aria-label="Ordenar inventário" value={ordem} onChange={e => { setOrdem(e.target.value as Ordem); setPagina(1); }} className="h-10 max-w-full appearance-none rounded-md border bg-background pl-3 pr-8 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {ordens.map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 top-3 h-4 w-4 text-muted-foreground" aria-hidden="true" />
          </div>
        )}
      </div>
      {itens.length === 0 ? <p className="border-t p-5 text-sm text-muted-foreground">Nenhum pacote encontrado. Ajuste os filtros para ampliar a busca.</p> : (
        <>
          <div role="region" aria-label="Tabela do inventário ativo" tabIndex={0} className="overflow-x-auto border-t focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted/50 text-muted-foreground">
                <tr>{["Produto", "Quantidade", "Situação", "Lote", "Etiqueta RFID", "Fabricação", "Validade"].map(rotulo => <th key={rotulo} scope="col" className="whitespace-nowrap px-4 py-3 font-medium">{rotulo}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-border">
                {ordenados.slice(inicio, inicio + POR_PAGINA).map(item => {
                  const situacao = validade(item.diasRestantes);
                  return (
                    <tr key={item.idPacote} className="hover:bg-muted/50">
                      <th scope="row" className="min-w-36 px-4 py-3 font-medium">{item.nome}</th>
                      <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                        {item.quantidade != null ? `${item.quantidade.toLocaleString("pt-BR")} un.` : "—"}
                      </td>
                      <td className="px-4 py-3"><span className={`whitespace-nowrap rounded-full px-2 py-1 text-xs font-medium ${situacao.classe}`}>{situacao.texto}</span></td>
                      <td className="whitespace-nowrap px-4 py-3">{item.lote || "—"}</td>
                      <td className="max-w-48 break-all px-4 py-3 font-mono text-muted-foreground">{item.tagRfid || "—"}</td>
                      <td className="whitespace-nowrap px-4 py-3 tabular-nums">{item.dataFabricacao || "—"}</td>
                      <td className="whitespace-nowrap px-4 py-3 tabular-nums">{item.dataValidade || "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t p-4">
            <p className="text-sm text-muted-foreground">{inicio + 1}–{Math.min(inicio + POR_PAGINA, itens.length)} de {itens.length} pacotes</p>
            {totalPaginas > 1 && <div className="flex gap-2">
              <Button size="sm" variant="outline" type="button" disabled={paginaAtual === 1} onClick={() => setPagina(paginaAtual - 1)}>Anterior</Button>
              <Button size="sm" variant="outline" type="button" disabled={paginaAtual === totalPaginas} onClick={() => setPagina(paginaAtual + 1)}>Próxima</Button>
            </div>}
          </div>
        </>
      )}
    </section>
  );
}
