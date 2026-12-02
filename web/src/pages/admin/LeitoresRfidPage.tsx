import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { toast } from "sonner";
import { Copy, History, KeyRound, Plus, Radio, RefreshCw, Trash2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  associarLeitorRfid, definirExclusaoLeitorRfid, definirStatusLeitorRfid, emitirCredencialLeitorRfid,
  encerrarUsoLeitorRfid, excluirLeitorRfid, fetchFuncionariosAssociaveis, fetchHistoricoUsoLeitor, fetchLeitoresGestao,
  revogarCredencialLeitorRfid, salvarLeitorRfid,
  type CredencialEmitida, type LeitorGestao, type StatusAdministrativoLeitor,
} from "@/lib/adminService";

const dataHora = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });
const formatarData = (data?: string | null) => data ? dataHora.format(new Date(data)) : "—";
const campo = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const rotuloStatus: Record<StatusAdministrativoLeitor, string> = { ATIVO: "Ativo", INATIVO: "Inativo", "MANUTENÇÃO": "Em manutenção" };
const formularioVazio = { codigo_equipamento: "", localizacao: "" };

const mensagemErro = (erro: unknown, padrao: string) =>
  (isAxiosError<{ erro?: string }>(erro) ? erro.response?.data?.erro : undefined) || padrao;

type Confirmacao =
  | { tipo: "credencial"; leitor: LeitorGestao }
  | { tipo: "revogar"; leitor: LeitorGestao }
  | { tipo: "encerrar"; leitor: LeitorGestao }
  | { tipo: "excluir"; leitor: LeitorGestao };

export function LeitoresRfidPage() {
  const { role } = useAuth();
  const administrador = role === "Admin";
  const queryClient = useQueryClient();
  const [formulario, setFormulario] = useState<{ id: number | null; dados: typeof formularioVazio } | null>(null);
  const [associando, setAssociando] = useState<LeitorGestao | null>(null);
  const [associacao, setAssociacao] = useState({ idUsuario: "", setor: "" });
  const [historico, setHistorico] = useState<LeitorGestao | null>(null);
  const [confirmacao, setConfirmacao] = useState<Confirmacao | null>(null);
  const [credencial, setCredencial] = useState<CredencialEmitida | null>(null);

  const leitores = useQuery({ queryKey: ["leitores-rfid", "gestao"], queryFn: fetchLeitoresGestao, refetchInterval: 15_000 });
  const funcionarios = useQuery({
    queryKey: ["leitores-rfid", "funcionarios"], queryFn: fetchFuncionariosAssociaveis, enabled: associando !== null,
  });
  const usos = useQuery({
    queryKey: ["leitores-rfid", "historico", historico?.id_leitor],
    queryFn: () => fetchHistoricoUsoLeitor(historico!.id_leitor),
    enabled: historico !== null,
  });
  const atualizar = () => queryClient.invalidateQueries({ queryKey: ["leitores-rfid"] });

  const operacao = useMutation({
    mutationFn: async (acao: () => Promise<unknown>) => acao(),
    onSettled: () => atualizar(),
  });
  const executar = (acao: () => Promise<unknown>, sucesso: string, falha: string, aoConcluir?: () => void) =>
    operacao.mutate(acao, {
      onSuccess: () => { toast.success(sucesso); aoConcluir?.(); },
      onError: (erro) => toast.error(mensagemErro(erro, falha)),
    });

  const salvar = (evento: FormEvent) => {
    evento.preventDefault();
    if (!formulario) return;
    const dados = {
      codigo_equipamento: formulario.dados.codigo_equipamento.trim().toUpperCase(),
      localizacao: formulario.dados.localizacao.trim(),
    };
    executar(() => salvarLeitorRfid({ id: formulario.id, dados }), "Leitor salvo.", "Não foi possível salvar o leitor.", () => setFormulario(null));
  };

  const associar = (evento: FormEvent) => {
    evento.preventDefault();
    if (!associando) return;
    executar(
      () => associarLeitorRfid({ idLeitor: associando.id_leitor, idUsuario: Number(associacao.idUsuario), setor: associacao.setor.trim() }),
      `Leitor ${associando.codigo_equipamento} associado.`, "Não foi possível associar o leitor.",
      () => { setAssociando(null); setAssociacao({ idUsuario: "", setor: "" }); },
    );
  };

  const confirmar = () => {
    if (!confirmacao) return;
    const { leitor } = confirmacao;
    if (confirmacao.tipo === "credencial") {
      operacao.mutate(() => emitirCredencialLeitorRfid(leitor.id_leitor), {
        onSuccess: (dados) => { setCredencial(dados as CredencialEmitida); setConfirmacao(null); },
        onError: (erro) => toast.error(mensagemErro(erro, "Não foi possível gerar a credencial.")),
      });
    } else if (confirmacao.tipo === "excluir") {
      operacao.mutate(() => excluirLeitorRfid(leitor.id_leitor), {
        onSuccess: (dados) => {
          const { resultado } = dados as Awaited<ReturnType<typeof excluirLeitorRfid>>;
          toast.success(resultado === "EXCLUIDO"
            ? `${leitor.codigo_equipamento} foi excluído.`
            : `${leitor.codigo_equipamento} tinha histórico e foi descartado. O histórico continua guardado.`);
          setConfirmacao(null);
        },
        onError: (erro) => toast.error(mensagemErro(erro, "Não foi possível excluir o leitor.")),
      });
    } else if (confirmacao.tipo === "revogar") {
      executar(() => revogarCredencialLeitorRfid(leitor.id_leitor), "Credencial revogada. O leitor deixa de se comunicar.", "Não foi possível revogar a credencial.", () => setConfirmacao(null));
    } else if (leitor.associacao) {
      const idUso = leitor.associacao.id_uso;
      executar(() => encerrarUsoLeitorRfid(leitor.id_leitor, idUso), "Associação encerrada.", "Não foi possível encerrar a associação.", () => setConfirmacao(null));
    }
  };

  const copiarChave = async () => {
    if (!credencial) return;
    try {
      await navigator.clipboard.writeText(credencial.chave);
      toast.success("Chave copiada.");
    } catch {
      toast.error("Copie a chave manualmente.");
    }
  };

  const lista = leitores.data?.leitores ?? [];
  const funcionarioValido = /^\d+$/.test(associacao.idUsuario);
  const setorValido = associacao.setor.trim().length > 0 && associacao.setor.trim().length <= 80;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-5">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-semibold tracking-tight sm:text-3xl">
            <Radio className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" /> Leitores RFID
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Cadastre os ESP32, controle as credenciais e associe cada leitor a um funcionário e a um setor.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="gap-2" disabled={leitores.isFetching} onClick={() => void leitores.refetch()}>
            <RefreshCw className={`h-4 w-4 ${leitores.isFetching ? "animate-spin" : ""}`} aria-hidden="true" /> Atualizar
          </Button>
          {administrador && (
            <Button className="gap-2 text-background" onClick={() => setFormulario({ id: null, dados: formularioVazio })}>
              <Plus className="h-4 w-4" aria-hidden="true" /> Cadastrar leitor
            </Button>
          )}
        </div>
      </header>

      <p className="text-sm text-muted-foreground">
        <strong className="text-foreground">Status</strong> é a decisão administrativa (ativo, inativo, manutenção).{" "}
        <strong className="text-foreground">Conexão</strong> vem do sinal do próprio ESP32: fica offline após{" "}
        {leitores.data?.limite_offline_segundos ?? 45} s sem comunicação.
      </p>

      <section className="overflow-hidden rounded-xl border bg-card" aria-labelledby="titulo-leitores">
        <h3 id="titulo-leitores" className="border-b px-4 py-3 text-sm font-semibold">Dispositivos cadastrados</h3>
        {leitores.isPending && <p role="status" className="p-5 text-sm text-muted-foreground">Carregando leitores…</p>}
        {leitores.isError && (
          <div role="alert" className="flex flex-wrap items-center gap-3 p-5 text-sm">
            <span>Não foi possível carregar os leitores.</span>
            <Button size="sm" variant="outline" onClick={() => void leitores.refetch()}>Tentar novamente</Button>
          </div>
        )}
        {leitores.isSuccess && lista.length === 0 && <p className="p-5 text-sm text-muted-foreground">Nenhum leitor cadastrado.</p>}
        {lista.length > 0 && (
          <Table>
            <TableHeader className="bg-muted">
              <TableRow>
                <TableHead scope="col">Leitor</TableHead>
                <TableHead scope="col">Status</TableHead>
                <TableHead scope="col">Conexão</TableHead>
                <TableHead scope="col">Credencial</TableHead>
                <TableHead scope="col">Exclusão</TableHead>
                <TableHead scope="col">Associação</TableHead>
                <TableHead scope="col"><span className="sr-only">Ações</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lista.map((leitor) => {
                const podeAssociar = leitor.status === "ATIVO" && leitor.credencial_configurada && !leitor.associacao;
                return (
                  <TableRow key={leitor.id_leitor} aria-label={`Leitor ${leitor.codigo_equipamento}`}>
                    <TableCell>
                      <span className="block font-mono font-medium">{leitor.codigo_equipamento}</span>
                      <span className="block text-xs text-muted-foreground">#{leitor.id_leitor} · {leitor.localizacao}</span>
                    </TableCell>
                    <TableCell>
                      {administrador ? (
                        <select aria-label={`Status de ${leitor.codigo_equipamento}`} className={`${campo} h-9 w-auto`} value={leitor.status}
                          disabled={operacao.isPending}
                          onChange={(evento) => {
                            // Lê o valor no clique: o React devolve o campo controlado ao valor anterior logo depois.
                            const status = evento.target.value as StatusAdministrativoLeitor;
                            executar(
                              () => definirStatusLeitorRfid({ id: leitor.id_leitor, status }),
                              "Status do leitor atualizado.", "Não foi possível alterar o status.",
                            );
                          }}>
                          {Object.entries(rotuloStatus).map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
                        </select>
                      ) : (
                        <Badge variant={leitor.status === "ATIVO" ? "secondary" : "outline"}>{rotuloStatus[leitor.status] ?? leitor.status}</Badge>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <span className={leitor.conexao === "ONLINE" ? "font-medium text-emerald-300" : "font-medium text-amber-300"}>
                        {leitor.conexao === "ONLINE" ? "Online" : "Offline"}
                      </span>
                      <span className="block text-xs text-muted-foreground">Último sinal: {formatarData(leitor.ultimo_sinal_em)}</span>
                    </TableCell>
                    <TableCell>
                      <Badge variant={leitor.credencial_configurada ? "secondary" : "outline"}>
                        {leitor.credencial_configurada ? "Configurada" : "Sem credencial"}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {administrador ? (
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" className="h-4 w-4 accent-primary" checked={leitor.permite_exclusao}
                            disabled={operacao.isPending || !leitor.credencial_configurada}
                            onChange={(evento) => {
                              // Lê o valor no clique: o React devolve a caixa controlada ao estado anterior logo depois.
                              const permite = evento.target.checked;
                              executar(
                                () => definirExclusaoLeitorRfid({ id: leitor.id_leitor, permite }),
                                permite ? "Exclusões liberadas neste leitor." : "Exclusões bloqueadas neste leitor.",
                                "Não foi possível alterar a autorização.",
                              );
                            }} />
                          {leitor.permite_exclusao ? "Permitida" : "Bloqueada"}
                        </label>
                      ) : (leitor.permite_exclusao ? "Permitida" : "Bloqueada")}
                    </TableCell>
                    <TableCell className="min-w-44">
                      {leitor.associacao ? (
                        <>
                          <span className="block font-medium">{leitor.associacao.operador}</span>
                          <span className="block text-xs text-muted-foreground">Setor · {leitor.associacao.setor}</span>
                          <span className="block text-xs text-muted-foreground">
                            Desde {formatarData(leitor.associacao.iniciado_em)}
                            {leitor.associacao.responsavel_associacao ? ` · por ${leitor.associacao.responsavel_associacao}` : ""}
                          </span>
                        </>
                      ) : <span className="text-sm text-muted-foreground">Sem associação</span>}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap justify-end gap-2">
                        {leitor.associacao ? (
                          <Button size="sm" variant="outline" disabled={operacao.isPending} onClick={() => setConfirmacao({ tipo: "encerrar", leitor })}>
                            Encerrar associação
                          </Button>
                        ) : (
                          <Button size="sm" variant="outline" disabled={!podeAssociar || operacao.isPending}
                            title={podeAssociar ? undefined : "O leitor precisa estar ativo e com credencial."}
                            onClick={() => setAssociando(leitor)}>
                            Associar
                          </Button>
                        )}
                        <Button size="sm" variant="ghost" className="gap-1" onClick={() => setHistorico(leitor)} aria-label={`Histórico de uso de ${leitor.codigo_equipamento}`}>
                          <History className="h-4 w-4" aria-hidden="true" /> Histórico
                        </Button>
                        {administrador && (
                          <>
                            <Button size="sm" variant="ghost" onClick={() => setFormulario({
                              id: leitor.id_leitor, dados: { codigo_equipamento: leitor.codigo_equipamento, localizacao: leitor.localizacao },
                            })}>Editar</Button>
                            <Button size="sm" variant="ghost" className="gap-1" disabled={operacao.isPending}
                              onClick={() => setConfirmacao({ tipo: "credencial", leitor })}>
                              <KeyRound className="h-4 w-4" aria-hidden="true" /> {leitor.credencial_configurada ? "Nova chave" : "Gerar chave"}
                            </Button>
                            {leitor.credencial_configurada && (
                              <Button size="sm" variant="ghost" className="text-destructive" disabled={operacao.isPending}
                                onClick={() => setConfirmacao({ tipo: "revogar", leitor })}>Revogar</Button>
                            )}
                            <Button size="sm" variant="ghost" className="gap-1 text-destructive" disabled={operacao.isPending}
                              aria-label={`Excluir ${leitor.codigo_equipamento}`}
                              onClick={() => setConfirmacao({ tipo: "excluir", leitor })}>
                              <Trash2 className="h-4 w-4" aria-hidden="true" /> Excluir
                            </Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </section>

      <Dialog open={formulario !== null} onOpenChange={(aberto) => { if (!aberto && !operacao.isPending) setFormulario(null); }}>
        <DialogContent>
          <form onSubmit={salvar} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{formulario?.id ? "Editar leitor" : "Cadastrar leitor"}</DialogTitle>
              <DialogDescription>Use uma identificação única, como ESP32-01. Depois gere a chave do dispositivo.</DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="leitor-codigo">Código do equipamento</Label>
              <Input id="leitor-codigo" required maxLength={40} placeholder="ESP32-01" value={formulario?.dados.codigo_equipamento ?? ""}
                onChange={(e) => setFormulario((atual) => atual && { ...atual, dados: { ...atual.dados, codigo_equipamento: e.target.value } })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="leitor-localizacao">Localização de referência</Label>
              <Input id="leitor-localizacao" required maxLength={120} placeholder="Expedição" value={formulario?.dados.localizacao ?? ""}
                onChange={(e) => setFormulario((atual) => atual && { ...atual, dados: { ...atual.dados, localizacao: e.target.value } })} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormulario(null)}>Cancelar</Button>
              <Button type="submit" className="text-background" disabled={operacao.isPending
                || !/^[A-Z0-9][A-Z0-9_-]{1,39}$/.test(formulario?.dados.codigo_equipamento.trim().toUpperCase() ?? "")
                || !formulario?.dados.localizacao.trim()}>Salvar</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={associando !== null} onOpenChange={(aberto) => { if (!aberto && !operacao.isPending) setAssociando(null); }}>
        <DialogContent>
          <form onSubmit={associar} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Associar {associando?.codigo_equipamento}</DialogTitle>
              <DialogDescription>
                As operações feitas pelo leitor ficam registradas em nome deste funcionário e deste setor até a associação ser encerrada.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="associacao-funcionario">Funcionário</Label>
              <select id="associacao-funcionario" required className={campo} value={associacao.idUsuario}
                onChange={(e) => setAssociacao((atual) => ({ ...atual, idUsuario: e.target.value }))}>
                <option value="">{funcionarios.isPending ? "Carregando…" : "Selecione"}</option>
                {(funcionarios.data ?? []).map((pessoa) => (
                  <option key={pessoa.id_usuario} value={pessoa.id_usuario}>{pessoa.nome}{pessoa.perfil ? ` (${pessoa.perfil})` : ""}</option>
                ))}
              </select>
              {!administrador && <p className="text-xs text-muted-foreground">Gerentes associam operadores ou a si mesmos.</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="associacao-setor">Setor</Label>
              <Input id="associacao-setor" required maxLength={80} placeholder="Ex. Expedição" value={associacao.setor}
                onChange={(e) => setAssociacao((atual) => ({ ...atual, setor: e.target.value }))} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAssociando(null)}>Cancelar</Button>
              <Button type="submit" className="text-background" disabled={operacao.isPending || !funcionarioValido || !setorValido}>Associar</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={historico !== null} onOpenChange={(aberto) => { if (!aberto) setHistorico(null); }}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Histórico de uso · {historico?.codigo_equipamento}</DialogTitle>
            <DialogDescription>Quem esteve com o leitor, em qual setor e por quanto tempo. Os registros não podem ser alterados.</DialogDescription>
          </DialogHeader>
          {usos.isPending && <p role="status" className="text-sm text-muted-foreground">Carregando…</p>}
          {usos.isError && <p role="alert" className="text-sm text-red-300">Não foi possível carregar o histórico.</p>}
          {usos.data && (usos.data.usos.length === 0 ? <p className="text-sm text-muted-foreground">Este leitor ainda não foi associado.</p> : (
            <div className="max-h-[60vh] overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">Funcionário</TableHead><TableHead scope="col">Setor</TableHead>
                    <TableHead scope="col">Início</TableHead><TableHead scope="col">Fim</TableHead><TableHead scope="col">Responsáveis</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {usos.data.usos.map((uso) => (
                    <TableRow key={uso.id_uso}>
                      <TableCell className="font-medium">{uso.operador}</TableCell>
                      <TableCell>{uso.setor}</TableCell>
                      <TableCell className="whitespace-nowrap">{formatarData(uso.iniciado_em)}</TableCell>
                      <TableCell className="whitespace-nowrap">{uso.encerrado_em ? formatarData(uso.encerrado_em) : <Badge variant="secondary">Em uso</Badge>}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {uso.responsavel_associacao ? `Associou: ${uso.responsavel_associacao}` : "Associação anterior à gestão de leitores"}
                        {uso.responsavel_encerramento ? ` · Encerrou: ${uso.responsavel_encerramento}` : ""}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ))}
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmacao !== null} onOpenChange={(aberto) => { if (!aberto && !operacao.isPending) setConfirmacao(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmacao?.tipo === "credencial" && (confirmacao.leitor.credencial_configurada ? "Gerar uma nova chave?" : "Gerar a chave do leitor?")}
              {confirmacao?.tipo === "revogar" && `Revogar a credencial de ${confirmacao.leitor.codigo_equipamento}?`}
              {confirmacao?.tipo === "encerrar" && `Encerrar a associação de ${confirmacao.leitor.codigo_equipamento}?`}
              {confirmacao?.tipo === "excluir" && `Excluir ${confirmacao.leitor.codigo_equipamento}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmacao?.tipo === "credencial" && (confirmacao.leitor.credencial_configurada
                ? "A chave atual deixa de funcionar na hora. Será preciso gravar a nova chave no ESP32."
                : "A chave aparece uma única vez. Grave-a no arquivo valibread_leitor_mao.local.h do ESP32.")}
              {confirmacao?.tipo === "revogar" && "O leitor não consegue mais se comunicar com o sistema até receber uma nova chave."}
              {confirmacao?.tipo === "encerrar" && "O histórico continua guardado. O leitor só volta a operar após uma nova associação."}
              {confirmacao?.tipo === "excluir" && "Se o leitor nunca registrou nada, ele é apagado. Se tiver histórico, ele é descartado: some da lista, perde a chave e a associação, e o histórico continua guardado."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={operacao.isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction disabled={operacao.isPending} onClick={(evento) => { evento.preventDefault(); confirmar(); }}>Confirmar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={credencial !== null} onOpenChange={(aberto) => { if (!aberto) setCredencial(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Chave de {credencial?.codigo_equipamento}</DialogTitle>
            <DialogDescription>Copie agora. Por segurança, o sistema guarda só um resumo da chave e não consegue mostrá-la de novo.</DialogDescription>
          </DialogHeader>
          <pre className="whitespace-pre-wrap rounded-md border bg-muted p-3 font-mono text-xs [overflow-wrap:anywhere]">
{`constexpr int ID_LEITOR_RFID = ${credencial?.id_leitor};
constexpr char RFID_API_KEY[] = "${credencial?.chave}";`}
          </pre>
          <DialogFooter>
            <Button type="button" variant="outline" className="gap-2" onClick={() => void copiarChave()}>
              <Copy className="h-4 w-4" aria-hidden="true" /> Copiar chave
            </Button>
            <Button type="button" className="text-background" onClick={() => setCredencial(null)}>Já copiei</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
