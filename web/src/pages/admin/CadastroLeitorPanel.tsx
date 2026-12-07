import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { DataCadastroRfid, fabricacaoOpcionalValida } from "./DataCadastroRfid";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  confirmarCadastroLeitor, descartarCadastroLeitor, fetchCadastrosLeitor,
  type CadastroLeitorPendente, type LocalArmazenamento,
} from "@/lib/adminService";
import { formatarDataHora } from "@/lib/datas";

export const chaveFilaLeitor = (idUsuario: string) => ["rfid", "cadastros-leitor", idUsuario];
const normalizar = (texto: string) => texto.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
const nomeProduto = (envio: CadastroLeitorPendente) => envio.produto?.nome ?? `Produto #${envio.id_produto}`;
const codigoLoteLocal = (envio: CadastroLeitorPendente) => envio.local_armazenamento?.codigo ?? `#${envio.id_local}`;

function RevisarEnvio({ envio, locais, idUsuario, recarregar }: {
  envio: CadastroLeitorPendente;
  locais: LocalArmazenamento[];
  idUsuario: string;
  recarregar: () => void;
}) {
  const queryClient = useQueryClient();
  const [localEscolhido, setLocalEscolhido] = useState<string | null>(null);
  const [validade, setValidade] = useState("");
  const [fabricacao, setFabricacao] = useState("");
  const prazo = envio.produto?.prazo_validade_dias;
  const loteLocalFixo = envio.id_local != null;
  const localDoLeitor = envio.local_armazenamento;
  const setor = normalizar(envio.setor ?? "");
  const locaisCorrespondentes = locais.filter((item) => setor && (
    normalizar(item.codigo) === setor || normalizar(item.localizacao) === setor));
  const local = localEscolhido ?? (locaisCorrespondentes.length === 1 ? String(locaisCorrespondentes[0].id_local) : "");
  const localValido = loteLocalFixo
    ? localDoLeitor?.ativo === true
    : locais.some((item) => String(item.id_local) === local);
  const validadeValida = /^\d{4}-\d{2}-\d{2}$/.test(validade) && !validade.startsWith("0000-")
    && (!!prazo || fabricacaoOpcionalValida(fabricacao, validade));

  const acao = useMutation({
    mutationFn: async (tipo: "confirmar" | "descartar") => {
      if (tipo === "descartar") {
        await descartarCadastroLeitor(envio.id);
        return null;
      }
      return confirmarCadastroLeitor(envio.id, {
        id_local: envio.id_local ?? Number(local),
        ...(prazo ? { data_fabricacao: validade } : { data_validade: validade, ...(fabricacao ? { data_fabricacao: fabricacao } : {}) }),
      });
    },
    onSuccess: (resultado) => {
      if (resultado) {
        for (const chave of [["pacotes"], ["dashboard"], ["movimentacoes"], ["locais", "historico"], ["etiquetas-rfid"]]) {
          void queryClient.invalidateQueries({ queryKey: chave });
        }
        toast.success(`Cadastro concluído. Pacote #${resultado.pacote.id_pacote} criado.`);
      } else {
        toast.success("Envio descartado.");
      }
      recarregar();
    },
    onError: (erro) => {
      const falha = erro as { response?: { status?: number; data?: { erro?: string } } };
      toast.error(falha.response?.data?.erro ?? "Não foi possível concluir a operação. Tente novamente.");
      if (falha.response?.status === 404) void queryClient.invalidateQueries({ queryKey: chaveFilaLeitor(idUsuario) });
    },
  });

  return (
    <form className="space-y-4 rounded-xl border border-border bg-card p-5" onSubmit={(event) => {
      event.preventDefault();
      if (localValido && validadeValida && !acao.isPending) acao.mutate("confirmar");
    }}>
      <div>
        <h3 className="text-sm font-semibold">Revisar envio do leitor</h3>
        <p className="mt-1 break-all font-mono text-sm text-muted-foreground">{envio.epc}</p>
      </div>
      <dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted/50 p-3 text-sm sm:grid-cols-4">
        <div><dt className="text-xs text-muted-foreground">Produto</dt><dd>{nomeProduto(envio)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Quantidade</dt><dd>{envio.quantidade} un.</dd></div>
        <div><dt className="text-xs text-muted-foreground">Origem</dt><dd>Leitor #{envio.id_leitor}</dd></div>
        {!loteLocalFixo && envio.setor && <div><dt className="text-xs text-muted-foreground">Setor no leitor</dt><dd className="break-words">{envio.setor}</dd></div>}
        {!loteLocalFixo && envio.lote && <div><dt className="text-xs text-muted-foreground">Lote de fabricação</dt><dd className="font-mono">{envio.lote}</dd></div>}
      </dl>
      <div className="grid gap-4 sm:grid-cols-2">
        {loteLocalFixo ? (
          <div className="space-y-2 text-sm">
            <p className="font-medium">Lote/local escolhido no leitor</p>
            <p className="break-words">{[codigoLoteLocal(envio), localDoLeitor?.localizacao].filter(Boolean).join(" — ")}</p>
            {!localValido && (
              <p role="alert" className="text-sm text-destructive">
                {localDoLeitor ? "Este lote/local está desativado." : "Este lote/local está indisponível."} Descarte o envio e selecione um lote/local ativo no leitor.
              </p>
            )}
          </div>
        ) : <div className="space-y-2">
          <Label htmlFor="local-leitor">Local de armazenamento</Label>
          <Select value={localValido ? local : ""} onValueChange={setLocalEscolhido} disabled={!locais.length || acao.isPending}>
            <SelectTrigger id="local-leitor"><SelectValue placeholder={locais.length ? "Selecione o local" : "Nenhum local disponível"} /></SelectTrigger>
            <SelectContent>
              {locais.map((item) => <SelectItem key={item.id_local} value={String(item.id_local)}>{item.codigo} — {item.localizacao}</SelectItem>)}
            </SelectContent>
          </Select>
          {!local && locais.length > 0 && <p className="text-xs text-muted-foreground">Escolha o local que corresponde ao setor enviado.</p>}
        </div>}
        <DataCadastroRfid id="data-leitor" prazo={prazo} data={validade} onChange={setValidade}
          fabricacao={fabricacao} onFabricacaoChange={setFabricacao} disabled={acao.isPending} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!localValido || !validadeValida || acao.isPending}>
          {acao.isPending && acao.variables === "confirmar" ? "Cadastrando..." : "Confirmar cadastro"}
        </Button>
        <AlertDialog>
          <AlertDialogTrigger asChild><Button type="button" variant="outline" disabled={acao.isPending}>Descartar envio</Button></AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Descartar este envio?</AlertDialogTitle>
              <AlertDialogDescription>O envio sairá da fila. Você poderá ler a etiqueta novamente no ESP32.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction onClick={() => acao.mutate("descartar")}>Descartar</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </form>
  );
}

export function CadastroLeitorPanel({ locais, idUsuario }: { locais: LocalArmazenamento[]; idUsuario: string }) {
  const [selecionado, setSelecionado] = useState<string | null>(null);
  const { data: fila = [], isPending, isError, refetch } = useQuery({
    queryKey: chaveFilaLeitor(idUsuario),
    queryFn: fetchCadastrosLeitor,
    refetchInterval: 3000,
    retry: 1,
  });
  const envioAtual = fila.find((envio) => envio.id === selecionado);

  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">Fila dos leitores de mão</h3>
            <p className="mt-1 text-sm text-muted-foreground">Escolha o lote/local no ESP32 e confirme o envio. Selecione o envio aqui para registrar a entrada.</p>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>Atualizar fila</Button>
        </div>
        {isError && <p role="alert" className="text-sm text-destructive">Não foi possível carregar a fila do leitor.</p>}
        {isPending && <p role="status" className="text-sm text-muted-foreground">Carregando envios...</p>}
        {!isPending && !isError && fila.length === 0 && <p role="status" className="text-sm text-muted-foreground">Aguardando o primeiro envio do ESP32.</p>}
        {fila.length > 0 && (
          <ul className="max-h-72 space-y-2 overflow-y-auto" aria-label="Cadastros recebidos">
            {fila.map((envio) => (
              <li key={envio.id}>
                <button type="button" aria-pressed={envio.id === selecionado} onClick={() => setSelecionado(envio.id)}
                  className="w-full rounded-lg border px-3 py-2 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:bg-primary/5">
                  <span className="block text-sm font-medium">{nomeProduto(envio)} · {envio.quantidade} un.</span>
                  <span className="block break-words text-xs text-muted-foreground">
                    Leitor #{envio.id_leitor}
                    {envio.id_local != null ? ` · Lote/local ${codigoLoteLocal(envio)}` : envio.lote && ` · Lote de fabricação ${envio.lote}`}
                  </span>
                  <span className="block break-words text-xs text-muted-foreground">{envio.epc} · {formatarDataHora(envio.recebido_em)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {envioAtual && <RevisarEnvio key={envioAtual.id} envio={envioAtual} locais={locais} idUsuario={idUsuario} recarregar={() => {
        setSelecionado((id) => id === envioAtual.id ? null : id);
        void refetch();
      }} />}
    </div>
  );
}
