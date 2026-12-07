import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { toast } from "sonner";
import { Clock, Loader2, LogOut, RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  excluirPacoteLogico, mensagemRestauracao, registrarSaidaPeloSite, restaurarPacote, type SituacaoEtiqueta,
} from "@/lib/adminService";
import { formatarDataHora } from "@/lib/datas";

type Role = "Admin" | "Gerente" | "Operador" | null;
type Acao = "saida" | "excluir" | "restaurar";

const rotuloSituacao: Record<string, string> = {
  EM_ESTOQUE: "Em estoque", SEPARADO: "Separado", EXPEDIDO: "Expedido", EXCLUIDO: "Excluído",
};
const classeSituacao: Record<string, string> = {
  EM_ESTOQUE: "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300",
  SEPARADO: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-200",
  EXPEDIDO: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-200",
  EXCLUIDO: "border-border bg-muted text-muted-foreground",
};
const rotuloEtiqueta: Record<string, string> = { ATIVO: "Ativa", INATIVO: "Inativa", EXTRAVIADO: "Extraviada" };
const dataCurta = (data?: string | null) => data ? data.slice(0, 10).split("-").reverse().join("/") : "—";
const mensagemErro = (erro: unknown, padrao: string) =>
  (isAxiosError<{ erro?: string }>(erro) ? erro.response?.data?.erro : undefined) || padrao;

function Campo({ rotulo, valor }: { rotulo: string; valor: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{rotulo}</dt>
      <dd className="font-medium [overflow-wrap:anywhere]">{valor}</dd>
    </div>
  );
}

/**
 * Situação da etiqueta lida e as operações permitidas para quem está logado.
 * Etiqueta sem cadastro e sem envio pendente não aparece aqui: a página mostra o formulário de cadastro.
 */
export function SituacaoEtiquetaPanel({ situacao, carregando, erro, recarregar, idLeitura, role, onIrParaFila }: {
  situacao: SituacaoEtiqueta | undefined;
  carregando: boolean;
  erro: boolean;
  recarregar: () => void;
  idLeitura: number;
  role: Role;
  onIrParaFila: () => void;
}) {
  const queryClient = useQueryClient();
  const [acao, setAcao] = useState<Acao | null>(null);
  const [motivo, setMotivo] = useState("");
  const gestao = role === "Admin" || role === "Gerente";
  const motivoValido = [...motivo.trim()].length >= 8 && [...motivo.trim()].length <= 500;

  const operar = useMutation({
    mutationFn: async (escolhida: Acao) => {
      const pacote = situacao?.pacote;
      if (!situacao || !pacote) return undefined;
      if (escolhida === "saida") {
        await registrarSaidaPeloSite({ epc: situacao.epc, id_pacote: pacote.id_pacote, id_leitura: idLeitura });
      } else if (escolhida === "excluir") {
        await excluirPacoteLogico({ id: pacote.id_pacote, motivo: motivo.trim() });
      } else {
        return restaurarPacote({ id: pacote.id_pacote, motivo: motivo.trim() });
      }
      return undefined;
    },
    onSuccess: (resultado, escolhida) => {
      toast.success(escolhida === "saida" ? "Saída registrada." : escolhida === "excluir"
        ? "Pacote excluído. A etiqueta fica livre para um produto novo." : mensagemRestauracao(resultado));
      setAcao(null);
      setMotivo("");
      recarregar();
      void queryClient.invalidateQueries({ queryKey: ["pacotes"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      void queryClient.invalidateQueries({ queryKey: ["movimentacoes"] });
      void queryClient.invalidateQueries({ queryKey: ["etiquetas-rfid"] });
      void queryClient.invalidateQueries({ queryKey: ["locais", "historico"] });
    },
    onError: (falha) => toast.error(mensagemErro(falha, "Não foi possível concluir a operação.")),
  });

  if (carregando) {
    return <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Consultando a etiqueta…</p>;
  }
  if (erro || !situacao) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm" role="alert">
        <span>Não foi possível consultar a etiqueta.</span>
        <Button type="button" size="sm" variant="outline" onClick={recarregar}><RefreshCw className="mr-1 h-3 w-3" />Tentar novamente</Button>
      </div>
    );
  }

  if (situacao.envio_pendente) {
    const envio = situacao.envio_pendente;
    return (
      <div className="space-y-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
        <p className="font-medium text-amber-700 dark:text-amber-300">Esta etiqueta tem um envio do leitor aguardando confirmação.</p>
        <p className="text-muted-foreground">
          {envio.produto ?? "Produto"} · {envio.quantidade} un.
          {envio.id_leitor ? ` · Leitor #${envio.id_leitor}` : ""} · recebido em {formatarDataHora(envio.recebido_em)}
        </p>
        <Button type="button" size="sm" onClick={onIrParaFila}>Confirmar na fila do leitor</Button>
      </div>
    );
  }

  const pacote = situacao.pacote;
  if (!situacao.ja_cadastrado || !pacote) return null;
  const emEstoque = pacote.status === "EM_ESTOQUE" || pacote.status === "SEPARADO";
  const etiquetaAtiva = situacao.etiqueta?.status === "ATIVO";
  const local = [pacote.local_armazenamento?.codigo, pacote.local_armazenamento?.localizacao ?? pacote.setor].filter(Boolean).join(" — ");

  const excluido = pacote.status === "EXCLUIDO";

  return (
    <div className="space-y-4">
      {excluido ? (
        // Pacote excluído não é mais um produto do estoque: a leitura não o apresenta como tal.
        <div className="space-y-1 rounded-lg border border-border bg-muted/40 p-4 text-sm" role="status">
          <p className="font-medium">Nenhum produto em estoque com esta etiqueta.</p>
          <p className="text-muted-foreground">
            O pacote #{pacote.id_pacote} ({pacote.lote?.produto?.nome ?? "produto"}) foi excluído
            {pacote.excluido_em ? ` em ${new Date(pacote.excluido_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}` : ""}.
            {role === "Admin" ? " Você pode restaurá-lo, se a exclusão foi um engano." : " Só o Administrador pode restaurar."}
          </p>
        </div>
      ) : (
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        <Campo rotulo="Produto" valor={pacote.lote?.produto?.nome ?? "—"} />
        <Campo rotulo="Pacote" valor={`#${pacote.id_pacote}`} />
        <Campo rotulo="Quantidade" valor={pacote.quantidade ?? "—"} />
        <Campo rotulo="Local" valor={local || "—"} />
        <Campo rotulo="Validade" valor={dataCurta(pacote.lote?.data_validade)} />
        <Campo rotulo="Situação" valor={
          <Badge variant="outline" className={classeSituacao[pacote.status] ?? ""}>{rotuloSituacao[pacote.status] ?? pacote.status}</Badge>
        } />
        <Campo rotulo="Etiqueta" valor={rotuloEtiqueta[situacao.etiqueta?.status ?? ""] ?? "—"} />
      </dl>
      )}

      <div className="flex flex-wrap gap-2" role="group" aria-label="Operações da etiqueta">
        {emEstoque && etiquetaAtiva && (
          <Button type="button" className="gap-2 text-background" disabled={operar.isPending} onClick={() => setAcao("saida")}>
            <LogOut className="h-4 w-4" aria-hidden="true" /> Registrar saída
          </Button>
        )}
        {emEstoque && gestao && (
          <Button type="button" variant="outline" className="gap-2 text-destructive" disabled={operar.isPending} onClick={() => setAcao("excluir")}>
            <Trash2 className="h-4 w-4" aria-hidden="true" /> Excluir pacote
          </Button>
        )}
        {pacote.status === "EXCLUIDO" && role === "Admin" && (
          <Button type="button" variant="outline" className="gap-2" disabled={operar.isPending} onClick={() => setAcao("restaurar")}>
            <RotateCcw className="h-4 w-4" aria-hidden="true" /> Restaurar pacote
          </Button>
        )}
      </div>
      {pacote.status === "EXPEDIDO" && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Clock className="h-4 w-4" aria-hidden="true" />Este pacote já saiu do estoque.</p>}
      {situacao.pode_cadastrar && (
        <p className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
          Este era o último produto desta etiqueta. Ela está livre: cadastre um produto novo abaixo.
          O pacote anterior continua no histórico.
        </p>
      )}
      {emEstoque && !etiquetaAtiva && <p className="text-sm text-muted-foreground">A etiqueta está {rotuloEtiqueta[situacao.etiqueta?.status ?? ""]?.toLowerCase() ?? "inativa"}: reative-a em Gestão de Etiquetas para registrar a saída.</p>}

      <AlertDialog open={acao !== null} onOpenChange={(aberto) => { if (!aberto && !operar.isPending) { setAcao(null); setMotivo(""); } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {acao === "saida" && `Registrar a saída do pacote #${pacote.id_pacote}?`}
              {acao === "excluir" && `Excluir o pacote #${pacote.id_pacote}?`}
              {acao === "restaurar" && `Restaurar o pacote #${pacote.id_pacote}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pacote.lote?.produto?.nome ?? "Produto"} · {pacote.quantidade ?? "—"} un. · etiqueta {situacao.epc}.{" "}
              {acao === "saida" && "O pacote passa para Expedido e a movimentação fica registrada em seu nome."}
              {acao === "excluir" && "O pacote sai do estoque e a etiqueta fica inativa. O registro e o histórico continuam preservados."}
              {acao === "restaurar" && "O pacote volta à situação anterior à exclusão e a etiqueta inativada é reativada."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {(acao === "excluir" || acao === "restaurar") && (
            <div className="space-y-2">
              <Label htmlFor="motivo-acao-etiqueta">Motivo</Label>
              <Textarea id="motivo-acao-etiqueta" maxLength={500} value={motivo} disabled={operar.isPending}
                placeholder="Entre 8 e 500 caracteres" onChange={(evento) => setMotivo(evento.target.value)} />
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={operar.isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction disabled={operar.isPending || (acao !== "saida" && !motivoValido)}
              onClick={(evento) => { evento.preventDefault(); if (acao) operar.mutate(acao); }}>
              {operar.isPending ? "Enviando…" : "Confirmar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
