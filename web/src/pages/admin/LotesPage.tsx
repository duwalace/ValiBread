import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/contexts/AuthContext";
import { atualizarLocal, criarLocal, fetchHistoricoLocais, fetchLocais, fetchPacotesDoLocal, mensagemRestauracao, restaurarPacote, type EventoArmazenamento, type LocalArmazenamento } from "@/lib/adminService";

const tamanhoPagina = 50;
const formularioVazio = { codigo: "", localizacao: "" };
const dataHora = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "medium" });
const nomesAcoes: Record<string, string> = {
  CADASTRO: "Cadastro",
  ASSOCIACAO: "Associação",
  TRANSFERENCIA: "Transferência",
  EXCLUSAO: "Exclusão",
  RESTAURACAO: "Restauração",
};
type FiltroHistorico = "EXCLUSAO" | "RESTAURACAO" | undefined;

export function LotesPage() {
  const { user, role } = useAuth();
  const administrador = role === "Admin";
  const [restaurando, setRestaurando] = useState<EventoArmazenamento | null>(null);
  const [motivoRestauracao, setMotivoRestauracao] = useState("");
  const motivoRestauracaoValido = [...motivoRestauracao.trim()].length >= 8 && [...motivoRestauracao.trim()].length <= 500;
  const queryClient = useQueryClient();
  const [aba, setAba] = useState("locais");
  const [editandoId, setEditandoId] = useState<number | null>(null);
  const [dados, setDados] = useState(formularioVazio);
  const [pagina, setPagina] = useState(0);
  const [acaoHistorico, setAcaoHistorico] = useState<FiltroHistorico>();
  const [localConsultado, setLocalConsultado] = useState<LocalArmazenamento | null>(null);
  const [paginaProdutos, setPaginaProdutos] = useState(0);
  const locais = useQuery({
    queryKey: ["locais", "gestao"],
    queryFn: () => fetchLocais(true),
  });
  const historico = useQuery({
    queryKey: ["locais", "historico", user?.id, acaoHistorico, pagina],
    queryFn: () => fetchHistoricoLocais(pagina * tamanhoPagina, acaoHistorico),
    enabled: aba === "historico" && !!user,
  });
  const produtosDoLocal = useQuery({
    queryKey: ["pacotes", "local", localConsultado?.id_local, paginaProdutos],
    queryFn: () => fetchPacotesDoLocal(localConsultado!.id_local, paginaProdutos * tamanhoPagina),
    enabled: localConsultado !== null,
  });

  const resetarFormulario = () => {
    setEditandoId(null);
    setDados(formularioVazio);
  };

  const editarLocal = (local: LocalArmazenamento) => {
    setEditandoId(local.id_local);
    setDados({ codigo: local.codigo, localizacao: local.localizacao });
    document.getElementById("codigo-local")?.focus();
  };

  const salvar = useMutation({
    mutationFn: (operacao:
      | { tipo: "salvar"; id: number | null; dados: typeof formularioVazio }
      | { tipo: "status"; id: number; ativo: boolean }) => {
      if (operacao.tipo === "status") return atualizarLocal(operacao.id, { ativo: operacao.ativo });
      return operacao.id === null ? criarLocal(operacao.dados) : atualizarLocal(operacao.id, operacao.dados);
    },
    onSuccess: async (local, operacao) => {
      if (operacao.tipo === "salvar") resetarFormulario();
      toast.success(operacao.tipo === "status" ? (local.ativo ? "Local ativado." : "Local inativado.") : "Local salvo.");
      await queryClient.invalidateQueries({ queryKey: ["locais"] });
    },
    onError: (erro) => {
      const mensagem = isAxiosError<{ erro?: string }>(erro) ? erro.response?.data?.erro : undefined;
      toast.error(mensagem || "Não foi possível salvar o local.");
    },
  });

  const enviar = (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    const codigo = dados.codigo.trim();
    const localizacao = dados.localizacao.trim();
    if (!salvar.isPending && codigo && localizacao) {
      salvar.mutate({ tipo: "salvar", id: editandoId, dados: { codigo, localizacao } });
    }
  };

  const restaurar = useMutation({
    mutationFn: restaurarPacote,
    onSuccess: async (resultado) => {
      toast.success(mensagemRestauracao(resultado));
      setRestaurando(null);
      setMotivoRestauracao("");
      await queryClient.invalidateQueries({ queryKey: ["locais", "historico"] });
      await queryClient.invalidateQueries({ queryKey: ["pacotes"] });
    },
    onError: (erro) => {
      const mensagem = isAxiosError<{ erro?: string }>(erro) ? erro.response?.data?.erro : undefined;
      toast.error(mensagem || "Não foi possível restaurar o pacote.");
    },
  });

  const filtrarHistorico = (acao?: FiltroHistorico) => {
    setAcaoHistorico(acao);
    setPagina(0);
  };

  return (
    <div className="space-y-6">
      <header className="border-b border-border pb-5">
        <h2 className="text-2xl font-semibold tracking-tight">Gerenciamento de lotes</h2>
        <p className="mt-1 text-sm text-muted-foreground">Gerencie os espaços físicos de armazenamento e consulte o histórico RFID.</p>
      </header>

      <Tabs value={aba} onValueChange={setAba}>
        <TabsList className="h-auto max-w-full flex-wrap justify-start">
          <TabsTrigger value="locais" className="h-auto min-h-9 whitespace-normal">Locais de armazenamento</TabsTrigger>
          <TabsTrigger value="historico" className="h-auto min-h-9 whitespace-normal">Histórico RFID</TabsTrigger>
        </TabsList>
        <TabsContent value="locais" className="space-y-4">
          <form className="space-y-4 rounded-xl border bg-card p-4 sm:p-5" onSubmit={enviar}>
            <h3 className="text-base font-semibold">{editandoId === null ? "Novo local" : "Editar local"}</h3>
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
              <div className="space-y-2">
                <Label htmlFor="codigo-local">Código do lote</Label>
                <Input id="codigo-local" required maxLength={80} value={dados.codigo} disabled={salvar.isPending}
                  onChange={(e) => setDados({ ...dados, codigo: e.target.value })} placeholder="Ex. P01" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="localizacao-local">Localização</Label>
                <Input id="localizacao-local" required maxLength={250} value={dados.localizacao} disabled={salvar.isPending}
                  onChange={(e) => setDados({ ...dados, localizacao: e.target.value })} placeholder="Ex. Expedição / Prateleira 1" />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={salvar.isPending || !dados.codigo.trim() || !dados.localizacao.trim()}>Salvar local</Button>
              {editandoId !== null && <Button type="button" variant="outline" onClick={resetarFormulario} disabled={salvar.isPending}>Cancelar</Button>}
            </div>
          </form>

          <section aria-label="Locais cadastrados" className="rounded-xl border bg-card">
            {locais.isPending ? <p className="p-4 text-sm text-muted-foreground" role="status">Carregando locais...</p>
              : locais.isError ? (
                <div className="flex flex-wrap items-center gap-3 p-4 text-sm" role="alert">
                  <p>Não foi possível carregar os locais.</p>
                  <Button size="sm" variant="outline" onClick={() => void locais.refetch()}>Tentar novamente</Button>
                </div>
              ) : locais.data.length === 0 ? <p className="p-4 text-sm text-muted-foreground">Nenhum local cadastrado.</p>
                : (
                  <Table>
                    <TableHeader>
                      <TableRow><TableHead>Código</TableHead><TableHead>Localização</TableHead><TableHead>Status</TableHead><TableHead>Ações</TableHead></TableRow>
                    </TableHeader>
                    <TableBody>
                      {locais.data.map((local) => (
                        <TableRow key={local.id_local}>
                          <TableCell className="font-mono">{local.codigo}</TableCell>
                          <TableCell>{local.localizacao}</TableCell>
                          <TableCell><Badge variant={local.ativo ? "secondary" : "outline"}>{local.ativo ? "Ativo" : "Inativo"}</Badge></TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-2">
                              <Button size="sm" variant="outline" aria-label={`Ver produtos de ${local.codigo}`} onClick={() => {
                                setPaginaProdutos(0);
                                setLocalConsultado(local);
                              }}>Ver produtos</Button>
                              <Button size="sm" variant="outline" onClick={() => editarLocal(local)} disabled={salvar.isPending} aria-label={`Editar ${local.codigo}`}>Editar</Button>
                              <Button size="sm" variant="outline" onClick={() => salvar.mutate({ tipo: "status", id: local.id_local, ativo: !local.ativo })} disabled={salvar.isPending} aria-label={`${local.ativo ? "Inativar" : "Ativar"} ${local.codigo}`}>
                                {local.ativo ? "Inativar" : "Ativar"}
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
          </section>
        </TabsContent>

        <TabsContent value="historico" className="space-y-3">
          <div role="group" aria-label="Filtrar ações RFID" className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant={acaoHistorico ? "outline" : "default"} aria-pressed={acaoHistorico === undefined}
              onClick={() => filtrarHistorico()}>Todos</Button>
            <Button type="button" size="sm" variant={acaoHistorico === "EXCLUSAO" ? "default" : "outline"} aria-pressed={acaoHistorico === "EXCLUSAO"}
              onClick={() => filtrarHistorico("EXCLUSAO")}>Exclusões</Button>
            <Button type="button" size="sm" variant={acaoHistorico === "RESTAURACAO" ? "default" : "outline"} aria-pressed={acaoHistorico === "RESTAURACAO"}
              onClick={() => filtrarHistorico("RESTAURACAO")}>Restaurações</Button>
          </div>
          <section aria-label="Histórico de ações RFID" className="rounded-xl border bg-card">
            {historico.isPending ? <p className="p-4 text-sm text-muted-foreground" role="status">Carregando histórico...</p>
              : historico.isError ? (
                <div className="flex flex-wrap items-center gap-3 p-4 text-sm" role="alert">
                  <p>Não foi possível carregar o histórico.</p>
                  <Button size="sm" variant="outline" onClick={() => void historico.refetch()}>Tentar novamente</Button>
                </div>
              ) : historico.data.length === 0 ? <p className="p-4 text-sm text-muted-foreground">Nenhum evento nesta página.</p>
                : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Data e hora</TableHead><TableHead>Ação</TableHead><TableHead>Responsável</TableHead>
                        <TableHead>Leitor</TableHead><TableHead>Setor do leitor</TableHead>
                        <TableHead>EPC</TableHead><TableHead>Pacote</TableHead><TableHead>Produto</TableHead><TableHead>Quantidade</TableHead>
                        <TableHead>Validade</TableHead><TableHead>Origem</TableHead><TableHead>Local</TableHead>
                        {administrador && <TableHead><span className="sr-only">Ações</span></TableHead>}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {historico.data.map((evento) => (
                        <TableRow key={evento.id_evento}>
                          <TableCell className="whitespace-nowrap">{dataHora.format(new Date(evento.data_hora))}</TableCell>
                          <TableCell>{nomesAcoes[evento.acao] ?? evento.acao}</TableCell>
                          <TableCell>{evento.operador ?? "—"}</TableCell>
                          <TableCell>{evento.id_leitor == null ? "—" : `#${evento.id_leitor}`}</TableCell>
                          <TableCell>{evento.setor_leitor ?? "—"}</TableCell>
                          <TableCell>
                            <span className="font-mono">{evento.epc ?? "—"}</span>
                            {evento.id_rfid != null && <span className="block text-xs text-muted-foreground">Etiqueta #{evento.id_rfid}</span>}
                          </TableCell>
                          <TableCell>{evento.id_pacote == null ? "—" : `#${evento.id_pacote}`}</TableCell>
                          <TableCell>{evento.produto ?? "—"}</TableCell>
                          <TableCell>{evento.quantidade ?? "—"}</TableCell>
                          <TableCell>{evento.data_validade?.split("-").reverse().join("/") ?? "—"}</TableCell>
                          <TableCell>{[evento.codigo_local_origem, evento.localizacao_origem].filter(Boolean).join(" — ") || "—"}</TableCell>
                          <TableCell>{[evento.codigo_local, evento.localizacao].filter(Boolean).join(" — ") || "—"}</TableCell>
                          {administrador && (
                            <TableCell>
                              {evento.acao === "EXCLUSAO" && evento.situacao_pacote === "EXCLUIDO" && (
                                <Button size="sm" variant="outline" onClick={() => setRestaurando(evento)}
                                  aria-label={`Restaurar pacote #${evento.id_pacote}`}>Restaurar</Button>
                              )}
                            </TableCell>
                          )}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
          </section>
          <div className="flex items-center justify-end gap-3" aria-label="Paginação do histórico">
            <Button size="sm" variant="outline" disabled={pagina === 0} onClick={() => setPagina((atual) => atual - 1)}>Anterior</Button>
            <span className="text-sm text-muted-foreground">Página {pagina + 1}</span>
            <Button size="sm" variant="outline" disabled={historico.data?.length !== tamanhoPagina} onClick={() => setPagina((atual) => atual + 1)}>Próxima</Button>
          </div>
        </TabsContent>
      </Tabs>

      <Dialog open={localConsultado !== null} onOpenChange={(aberto) => { if (!aberto) setLocalConsultado(null); }}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Produtos em {localConsultado?.codigo}</DialogTitle>
            <DialogDescription>
              {localConsultado?.localizacao} · Pacotes em estoque ou separados
            </DialogDescription>
          </DialogHeader>
          {produtosDoLocal.isPending ? (
            <p className="text-sm text-muted-foreground" role="status">Carregando produtos...</p>
          ) : produtosDoLocal.isError ? (
            <div className="space-y-2 text-sm" role="alert">
              <p>Não foi possível carregar os produtos deste local.</p>
              <Button variant="outline" size="sm" onClick={() => void produtosDoLocal.refetch()}>Tentar novamente</Button>
            </div>
          ) : produtosDoLocal.data.pacotes.length === 0 ? (
            <p className="text-sm text-muted-foreground">{paginaProdutos === 0 ? "Nenhum produto armazenado neste local." : "Nenhum pacote nesta página."}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Produto</TableHead><TableHead>Quantidade</TableHead><TableHead>Validade</TableHead>
                  <TableHead>EPC</TableHead><TableHead>Pacote</TableHead><TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {produtosDoLocal.data.pacotes.map((pacote) => (
                  <TableRow key={pacote.id_pacote}>
                    <TableCell className="font-medium">{pacote.lote?.produto?.nome ?? "—"}</TableCell>
                    <TableCell>{pacote.quantidade ?? "—"}</TableCell>
                    <TableCell>{pacote.lote?.data_validade?.split("-").reverse().join("/") ?? "—"}</TableCell>
                    <TableCell className="font-mono">{pacote.rfid_etiqueta?.epc ?? "—"}</TableCell>
                    <TableCell>#{pacote.id_pacote}</TableCell>
                    <TableCell>{pacote.status === "SEPARADO" ? "Separado" : "Em estoque"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {(paginaProdutos > 0 || produtosDoLocal.data?.temMais) && (
            <div className="flex items-center justify-end gap-3" aria-label="Paginação dos produtos">
              <Button size="sm" variant="outline" disabled={paginaProdutos === 0} onClick={() => setPaginaProdutos((atual) => atual - 1)}>Anterior</Button>
              <span className="text-sm text-muted-foreground">Página {paginaProdutos + 1}</span>
              <Button size="sm" variant="outline" disabled={!produtosDoLocal.data?.temMais} onClick={() => setPaginaProdutos((atual) => atual + 1)}>Próxima</Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={restaurando !== null} onOpenChange={(aberto) => { if (!aberto && !restaurar.isPending) { setRestaurando(null); setMotivoRestauracao(""); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Restaurar pacote #{restaurando?.id_pacote}?</DialogTitle>
            <DialogDescription>
              {restaurando?.produto} · {restaurando?.quantidade} un. O pacote volta à situação anterior à exclusão e a etiqueta inativada é reativada.
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={(evento) => {
            evento.preventDefault();
            if (restaurando?.id_pacote && motivoRestauracaoValido) restaurar.mutate({ id: restaurando.id_pacote, motivo: motivoRestauracao.trim() });
          }}>
            <Label htmlFor="motivo-restauracao">Motivo da restauração</Label>
            <Textarea id="motivo-restauracao" maxLength={500} value={motivoRestauracao} disabled={restaurar.isPending}
              onChange={(evento) => setMotivoRestauracao(evento.target.value)} placeholder="Ex. Exclusão feita no pacote errado" />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={restaurar.isPending} onClick={() => setRestaurando(null)}>Cancelar</Button>
              <Button type="submit" disabled={restaurar.isPending || !motivoRestauracaoValido}>Restaurar</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
