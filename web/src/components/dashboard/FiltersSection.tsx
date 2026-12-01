import { useState } from "react";
import { ChevronDown, Search, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useDashboardContext } from "@/contexts/DashboardContext";
import { useProdutos } from "@/hooks/useProdutos";
import type { FiltrosDashboard } from "@/hooks/useDashboard";

const datas = [
  ["Fabricação", "dataFabricacaoInicio", "dataFabricacaoFim"],
  ["Validade", "dataValidadeInicio", "dataValidadeFim"],
] as const;

export default function FiltersSection() {
  const { filtros, setFiltros } = useDashboardContext();
  const { data: produtos = [], isError, isPending, refetch } = useProdutos();
  const [rascunho, setRascunho] = useState<FiltrosDashboard>(filtros);
  const [erro, setErro] = useState("");
  const [mostrarCampos, setMostrarCampos] = useState(false);
  const editar = (campo: keyof FiltrosDashboard, valor: string) => {
    setErro("");
    setRascunho(atual => ({ ...atual, [campo]: valor }));
  };
  const ativos = Object.keys(filtros).length;

  return (
    <form className="space-y-4 rounded-xl border bg-card p-4 sm:p-5" onSubmit={event => {
      event.preventDefault();
      for (const [rotulo, inicio, fim] of datas) {
        if (rascunho[inicio] && rascunho[fim] && rascunho[inicio] > rascunho[fim]) {
          setErro(`Em ${rotulo.toLowerCase()}, a data final deve ser igual ou posterior à inicial.`);
          return;
        }
      }
      setFiltros(Object.fromEntries(Object.entries(rascunho).flatMap(([campo, valor]) =>
        valor.trim() ? [[campo, valor.trim()]] : []
      )));
    }}>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="flex items-center gap-2 font-semibold"><SlidersHorizontal className="h-4 w-4 text-primary" aria-hidden="true" /> Filtros do estoque</h2>
        {ativos > 0 && <span role="status" className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">{ativos} {ativos === 1 ? "filtro aplicado" : "filtros aplicados"}</span>}
        <Button type="button" variant="ghost" size="sm" className="ml-auto px-2 sm:hidden" aria-expanded={mostrarCampos} aria-controls="campos-filtros-estoque" onClick={() => setMostrarCampos(atual => !atual)}>
          {mostrarCampos ? "Recolher" : "Mostrar"}
          <ChevronDown className={mostrarCampos ? "rotate-180" : ""} aria-hidden="true" />
        </Button>
      </div>
      <div id="campos-filtros-estoque" className={mostrarCampos ? "space-y-4" : "hidden space-y-4 sm:block"}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-2">
            <Label htmlFor="filtro-categoria">Produto</Label>
            <div className="relative">
              <select id="filtro-categoria" value={rascunho.categoria ?? ""} onChange={e => editar("categoria", e.target.value)} className="h-10 w-full appearance-none rounded-md border border-input bg-background px-3 pr-9 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <option value="">{isPending ? "Carregando produtos…" : "Todos os produtos"}</option>
                {produtos.map(produto => <option key={produto.id_produto} value={produto.nome}>{produto.nome}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-muted-foreground" aria-hidden="true" />
            </div>
            {isError && <button type="button" onClick={() => void refetch()} className="text-sm text-primary underline">Recarregar produtos</button>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="filtro-lote">Lote</Label>
            <Input id="filtro-lote" value={rascunho.lote ?? ""} maxLength={150} placeholder="Código do lote" onChange={e => editar("lote", e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="filtro-rfid">Etiqueta RFID</Label>
            <Input id="filtro-rfid" value={rascunho.tagRfid ?? ""} maxLength={64} placeholder="Código da etiqueta" onChange={e => editar("tagRfid", e.target.value)} />
          </div>
        </div>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
          <details className="min-w-0 flex-1 rounded-md border bg-background/40 px-3 py-2.5">
            <summary className="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground">Filtrar por fabricação ou validade</summary>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              {datas.map(([rotulo, inicio, fim]) => (
                <fieldset key={rotulo} className="min-w-0 space-y-2">
                  <legend className="text-sm font-medium">{rotulo}</legend>
                  <div className="grid grid-cols-2 gap-2 [color-scheme:dark]">
                    <div className="min-w-0">
                      <Label htmlFor={inicio} className="mb-1 block text-xs text-muted-foreground">De</Label>
                      <Input className="min-w-0 px-2" id={inicio} type="date" aria-label={rotulo + " inicial"} max="9999-12-31" value={rascunho[inicio] ?? ""} onChange={e => editar(inicio, e.target.value)} />
                    </div>
                    <div className="min-w-0">
                      <Label htmlFor={fim} className="mb-1 block text-xs text-muted-foreground">Até</Label>
                      <Input className="min-w-0 px-2" id={fim} type="date" aria-label={rotulo + " final"} max="9999-12-31" value={rascunho[fim] ?? ""} onChange={e => editar(fim, e.target.value)} />
                    </div>
                  </div>
                </fieldset>
              ))}
            </div>
          </details>
          <div className="flex flex-wrap gap-2 lg:justify-end">
            <Button type="button" variant="outline" onClick={() => {
              setRascunho({});
              setFiltros({});
              setErro("");
            }}>Limpar</Button>
            <Button id="btn-aplicar-filtros" type="submit" className="gap-2 text-background"><Search className="h-4 w-4" aria-hidden="true" /> Aplicar filtros</Button>
          </div>
        </div>
        {erro && <p className="text-sm text-red-400" role="alert">{erro}</p>}
      </div>
    </form>
  );
}
