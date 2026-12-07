import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, Search, Tag, Trash2, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuth } from "@/contexts/AuthContext";
import {
  atualizarStatusEtiquetaRfid, excluirEtiquetaRfid, fetchEtiquetasRfid,
  type EtiquetaRfid,
} from "@/lib/adminService";
import { formatarDiaDoInstante } from "@/lib/datas";

const STATUS_LABEL: Record<string, string> = {
  ATIVO: "Ativa",
  INATIVO: "Inativa",
  EXTRAVIADO: "Extraviada",
};

const STATUS_CLASS: Record<string, string> = {
  ATIVO: "border-emerald-500/30 bg-emerald-500/10 text-emerald-600",
  INATIVO: "border-muted-foreground/30 bg-muted text-muted-foreground",
  EXTRAVIADO: "border-amber-500/30 bg-amber-500/10 text-amber-600",
};

export function EtiquetasRfidPage() {
  const { role } = useAuth();
  const podeExcluir = role === "Admin";
  const queryClient = useQueryClient();
  const [busca, setBusca] = useState("");
  const [filtroStatus, setFiltroStatus] = useState("TODOS");
  const [etiquetaSelecionada, setEtiquetaSelecionada] = useState<EtiquetaRfid | null>(null);

  const { data: etiquetas = [], isLoading, isError, refetch } = useQuery<EtiquetaRfid[]>({
    queryKey: ["etiquetas-rfid"],
    queryFn: () => fetchEtiquetasRfid(),
  });

  const invalidarEtiquetas = () => {
    queryClient.invalidateQueries({ queryKey: ["etiquetas-rfid"] });
    queryClient.invalidateQueries({ queryKey: ["pacotes"] });
  };

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: "ATIVO" | "INATIVO" | "EXTRAVIADO" }) =>
      atualizarStatusEtiquetaRfid(id, status),
    onSuccess: () => {
      invalidarEtiquetas();
      toast.success("Status da etiqueta atualizado.");
    },
    onError: (error: any) => toast.error(error.response?.data?.erro || "Não foi possível atualizar a etiqueta."),
  });

  const deleteMutation = useMutation({
    mutationFn: (epc: string) => excluirEtiquetaRfid(epc),
    onSuccess: () => {
      invalidarEtiquetas();
      setEtiquetaSelecionada(null);
      toast.success("Etiqueta removida. O pacote e o histórico foram preservados.");
    },
    onError: (error: any) => toast.error(error.response?.data?.erro || "Não foi possível excluir a etiqueta."),
  });

  // A lista normal mostra só etiquetas de pacotes no estoque, igual ao inventário.
  // Uma etiqueta reutilizada guarda uma linha por pacote antigo: as de pacotes excluídos ou
  // expedidos ficam em filtros próprios, como histórico.
  const doPacoteExcluido = (etiqueta: EtiquetaRfid) => etiqueta.pacote?.status === "EXCLUIDO";
  const doPacoteExpedido = (etiqueta: EtiquetaRfid) => etiqueta.pacote?.status === "EXPEDIDO";
  const saiuDoEstoque = (etiqueta: EtiquetaRfid) => doPacoteExcluido(etiqueta) || doPacoteExpedido(etiqueta);
  const filtradas = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return etiquetas.filter((etiqueta) => {
      const correspondeStatus = filtroStatus === "PACOTE_EXCLUIDO" ? doPacoteExcluido(etiqueta)
        : filtroStatus === "PACOTE_EXPEDIDO" ? doPacoteExpedido(etiqueta)
        : !saiuDoEstoque(etiqueta) && (filtroStatus === "TODOS" || etiqueta.status === filtroStatus);
      const texto = [
        etiqueta.epc,
        etiqueta.pacote?.id_pacote,
        etiqueta.pacote?.lote?.codigo_lote,
        etiqueta.pacote?.lote?.produto?.nome,
      ].join(" ").toLowerCase();
      return correspondeStatus && (!termo || texto.includes(termo));
    });
  }, [etiquetas, busca, filtroStatus]);

  const totais = useMemo(() => {
    const emUso = etiquetas.filter((item) => !saiuDoEstoque(item));
    return {
      total: emUso.length,
      ativas: emUso.filter((item) => item.status === "ATIVO").length,
      inativas: emUso.filter((item) => item.status === "INATIVO").length,
      extraviadas: emUso.filter((item) => item.status === "EXTRAVIADO").length,
      deExcluidos: etiquetas.filter(doPacoteExcluido).length,
      deExpedidos: etiquetas.filter(doPacoteExpedido).length,
    };
  }, [etiquetas]);

  if (role !== "Admin" && role !== "Gerente") {
    return (
      <div className="rounded-lg border border-border bg-card p-8 text-center space-y-2">
        <AlertTriangle className="mx-auto h-8 w-8 text-amber-500" />
        <h2 className="font-semibold">Acesso restrito</h2>
        <p className="text-sm text-muted-foreground">Somente Administradores e Gerentes podem gerenciar etiquetas RFID.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Tag className="h-6 w-6 text-primary" />
            <h2 className="text-2xl font-semibold tracking-tight">Gerenciamento de Etiquetas RFID</h2>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Pesquise etiquetas e gerencie a situação de cada uma no estoque.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isLoading}>
          <RefreshCw className={`mr-2 h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
          Atualizar
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Total de etiquetas</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{totais.total}</p>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Ativas</p>
          <p className="mt-1 flex items-center gap-2 text-2xl font-semibold tabular-nums"><CheckCircle2 className="h-5 w-5 text-emerald-500" />{totais.ativas}</p>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Inativas</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{totais.inativas}</p>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Extraviadas</p>
          <p className="mt-1 flex items-center gap-2 text-2xl font-semibold tabular-nums"><XCircle className="h-5 w-5 text-amber-500" />{totais.extraviadas}</p>
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={busca} onChange={(event) => setBusca(event.target.value)} placeholder="Pesquisar por EPC, produto, lote ou pacote..." className="pl-9" />
        </div>
        <Select value={filtroStatus} onValueChange={setFiltroStatus}>
          <SelectTrigger className="w-full sm:w-[190px]" aria-label="Filtrar por status"><SelectValue placeholder="Filtrar por status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="TODOS">Todos os status</SelectItem>
            <SelectItem value="ATIVO">Ativas</SelectItem>
            <SelectItem value="INATIVO">Inativas</SelectItem>
            <SelectItem value="EXTRAVIADO">Extraviadas</SelectItem>
            <SelectItem value="PACOTE_EXCLUIDO">Pacote excluído ({totais.deExcluidos})</SelectItem>
            <SelectItem value="PACOTE_EXPEDIDO">Pacote expedido ({totais.deExpedidos})</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {filtroStatus === "PACOTE_EXCLUIDO" && (
        <p className="rounded-lg border border-border bg-secondary/20 px-4 py-3 text-sm text-muted-foreground" role="status">
          Estas etiquetas ficaram inativas porque o pacote foi excluído. Se o Administrador restaurar o pacote, a etiqueta volta a funcionar.
          Para usar a etiqueta física em outro produto, remova-a aqui: o pacote, se restaurado depois, volta sem etiqueta.
        </p>
      )}

      {filtroStatus === "PACOTE_EXPEDIDO" && (
        <p className="rounded-lg border border-border bg-secondary/20 px-4 py-3 text-sm text-muted-foreground" role="status">
          Estas etiquetas eram de pacotes que já saíram do estoque e ficam aqui só como histórico.
          A etiqueta física pode receber um produto novo pelo Cadastro RFID.
        </p>
      )}

      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-secondary/50 text-left">
              <tr className="border-b border-border">
                <th className="px-4 py-3 font-medium">EPC</th>
                <th className="px-4 py-3 font-medium">Produto / Lote</th>
                <th className="px-4 py-3 font-medium">Pacote</th>
                <th className="px-4 py-3 font-medium">Associada em</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Ações</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr><td colSpan={6} className="px-4 py-12 text-center"><Loader2 className="mx-auto h-6 w-6 animate-spin text-primary" /></td></tr>
              ) : isError ? (
                <tr><td colSpan={6} className="px-4 py-12 text-center text-destructive">Erro ao carregar etiquetas. Tente atualizar a página.</td></tr>
              ) : filtradas.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-12 text-center text-muted-foreground">Nenhuma etiqueta encontrada.</td></tr>
              ) : filtradas.map((etiqueta) => (
                <tr key={etiqueta.id_rfid} className="border-b border-border last:border-0 hover:bg-secondary/20">
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-xs">{etiqueta.epc}</td>
                  <td className="px-4 py-3">
                    <div className="font-medium">{etiqueta.pacote?.lote?.produto?.nome ?? "—"}</div>
                    <div className="text-xs text-muted-foreground">{etiqueta.pacote?.lote?.codigo_lote ?? "Lote não informado"}</div>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{etiqueta.pacote?.id_pacote ? `#${etiqueta.pacote.id_pacote}` : "—"}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                    {etiqueta.data_associacao ? formatarDiaDoInstante(etiqueta.data_associacao) : "—"}
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant="outline" className={STATUS_CLASS[etiqueta.status] ?? ""}>{STATUS_LABEL[etiqueta.status] ?? etiqueta.status}</Badge>
                    {doPacoteExcluido(etiqueta) && <span className="mt-1 block text-xs text-muted-foreground">Pacote excluído</span>}
                    {doPacoteExpedido(etiqueta) && <span className="mt-1 block text-xs text-muted-foreground">Pacote expedido</span>}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      <Select
                        value={etiqueta.status}
                        onValueChange={(status) => statusMutation.mutate({ id: etiqueta.id_rfid, status: status as "ATIVO" | "INATIVO" | "EXTRAVIADO" })}
                        disabled={statusMutation.isPending || deleteMutation.isPending || saiuDoEstoque(etiqueta)}
                      >
                        <SelectTrigger className="h-8 w-[130px] text-xs"
                          title={doPacoteExcluido(etiqueta) ? "Restaure o pacote para reativar a etiqueta"
                            : doPacoteExpedido(etiqueta) ? "O pacote já saiu do estoque" : undefined}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ATIVO">Ativa</SelectItem>
                          <SelectItem value="INATIVO">Inativa</SelectItem>
                          <SelectItem value="EXTRAVIADO">Extraviada</SelectItem>
                        </SelectContent>
                      </Select>
                      {podeExcluir && <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-muted-foreground hover:text-destructive"
                        title={etiqueta.status === "ATIVO" ? "Desative a etiqueta antes de removê-la" : "Remover etiqueta"}
                        aria-label={`Remover etiqueta ${etiqueta.epc}`}
                        disabled={etiqueta.status === "ATIVO" || deleteMutation.isPending}
                        onClick={() => setEtiquetaSelecionada(etiqueta)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="border-t border-border bg-secondary/10 px-4 py-3 text-xs text-muted-foreground">
          Exibindo {filtradas.length} de {etiquetas.length} etiqueta(s).
          {podeExcluir && " Etiquetas ativas precisam ser inativadas ou marcadas como extraviadas antes da remoção."}
        </div>
      </div>

      <AlertDialog open={podeExcluir && !!etiquetaSelecionada} onOpenChange={(open) => !open && setEtiquetaSelecionada(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover etiqueta RFID?</AlertDialogTitle>
            <AlertDialogDescription>
              A etiqueta <strong className="font-mono text-foreground">{etiquetaSelecionada?.epc}</strong> será removida do cadastro.
              O pacote #{etiquetaSelecionada?.pacote?.id_pacote ?? "—"} e todo o histórico de movimentações serão preservados.
              {etiquetaSelecionada && doPacoteExcluido(etiquetaSelecionada) &&
                " A etiqueta fica livre para um novo cadastro; se o pacote for restaurado, ele volta sem etiqueta."}
              {" "}Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteMutation.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(event) => {
                event.preventDefault();
                if (etiquetaSelecionada) deleteMutation.mutate(etiquetaSelecionada.epc);
              }}
            >
              {deleteMutation.isPending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Removendo...</> : "Confirmar remoção"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
