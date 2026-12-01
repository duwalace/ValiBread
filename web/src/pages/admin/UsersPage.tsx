import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Search, MoreHorizontal, UserPlus, Users as UsersIcon, Loader2, Eye, EyeOff,
  ArrowUpDown, ChevronLeft, ChevronRight, Pencil, KeyRound, UserCheck, UserX,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  fetchUsuarios, createUsuario, updateUsuario, deleteUsuario,
  setUsuarioAtivo, resetUsuarioPassword, type Usuario,
} from "@/lib/adminService";
import { useAuth } from "@/contexts/AuthContext";

const MIN_SENHA = 8;
const DESCRICOES_FUNCAO: Record<string, string> = {
  "1": "Acesso completo à administração, usuários e configurações do sistema.",
  "2": "Gerencia estoque, lotes, etiquetas RFID e relatórios operacionais.",
  "3": "Realiza operações de entrada e saída e consulta o estoque.",
};
type Confirmacao = { tipo: "excluir" | "status"; usuario: Usuario; ativo?: boolean } | null;
type ColunaOrdenacao = "id_usuario" | "nome" | "email" | "id_perfil" | "ativo";

const nomeFuncao = (id: number) => ({ 1: "Administrador", 2: "Gerente", 3: "Operador" }[id] ?? "Indefinido");
const iniciais = (nome: string) => nome.trim().split(/\s+/).slice(0, 2).map((parte) => parte[0]?.toUpperCase()).join("");

export function UsersPage() {
  const queryClient = useQueryClient();
  const { user: usuarioLogado } = useAuth();
  const idLogado = Number(usuarioLogado?.id);

  const [busca, setBusca] = useState("");
  const [filtroFuncao, setFiltroFuncao] = useState("todas");
  const [filtroStatus, setFiltroStatus] = useState("todos");
  const [pagina, setPagina] = useState(1);
  const [ordenacao, setOrdenacao] = useState<ColunaOrdenacao>("id_perfil");
  const [direcaoAsc, setDirecaoAsc] = useState(true);

  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [mostrarConfirmacao, setMostrarConfirmacao] = useState(false);
  const [formTentado, setFormTentado] = useState(false);
  const [novoUsuario, setNovoUsuario] = useState({ nome: "", email: "", senha: "", confirmarSenha: "", id_perfil: "3" });

  const [usuarioEdicao, setUsuarioEdicao] = useState<Usuario | null>(null);
  const [dadosEdicao, setDadosEdicao] = useState({ nome: "", email: "", id_perfil: "3" });
  const [confirmarMudancaFuncao, setConfirmarMudancaFuncao] = useState(false);
  const [confirmacao, setConfirmacao] = useState<Confirmacao>(null);
  const [usuarioSenha, setUsuarioSenha] = useState<Usuario | null>(null);
  const [novaSenha, setNovaSenha] = useState("");
  const [confirmarNovaSenha, setConfirmarNovaSenha] = useState("");
  const [mostrarNovaSenha, setMostrarNovaSenha] = useState(false);

  const usuariosQuery = useQuery({ queryKey: ["usuarios"], queryFn: fetchUsuarios });
  const usuarios = usuariosQuery.data ?? [];

  const emailNovoDuplicado = usuarios.some((u) => u.email.toLowerCase() === novoUsuario.email.trim().toLowerCase());
  const emailEdicaoDuplicado = usuarios.some((u) => u.id_usuario !== usuarioEdicao?.id_usuario && u.email.toLowerCase() === dadosEdicao.email.trim().toLowerCase());

  const errosNovo = {
    nome: novoUsuario.nome.trim().length < 2 ? "Informe o nome completo." : "",
    email: !novoUsuario.email.trim() ? "Informe o e-mail." : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(novoUsuario.email.trim()) ? "Digite um e-mail válido." : emailNovoDuplicado ? "Este e-mail já está cadastrado." : "",
    senha: novoUsuario.senha.length < MIN_SENHA ? `Use pelo menos ${MIN_SENHA} caracteres.` : "",
    confirmarSenha: !novoUsuario.confirmarSenha ? "Confirme a senha." : novoUsuario.senha !== novoUsuario.confirmarSenha ? "As senhas não coincidem." : "",
  };
  const novoValido = Object.values(errosNovo).every((erro) => !erro);
  const forcaSenha = (senha: string) => {
    if (!senha) return { label: "Não informada", nivel: 0 };
    let pontos = 0;
    if (senha.length >= 8) pontos++;
    if (senha.length >= 12) pontos++;
    if (/[A-Z]/.test(senha) && /[a-z]/.test(senha)) pontos++;
    if (/\d/.test(senha)) pontos++;
    if (/[^A-Za-z0-9]/.test(senha)) pontos++;
    return pontos <= 2 ? { label: "Fraca", nivel: 1 } : pontos <= 3 ? { label: "Média", nivel: 2 } : { label: "Forte", nivel: 3 };
  };
  const forca = forcaSenha(novoUsuario.senha);

  const invalidarUsuarios = () => queryClient.invalidateQueries({ queryKey: ["usuarios"] });
  const mutationOptions = (sucesso: string) => ({
    onSuccess: () => { invalidarUsuarios(); toast.success(sucesso); },
    onError: (erro: any) => toast.error(erro.response?.data?.erro || "Não foi possível concluir a operação."),
  });

  const criarMutation = useMutation({
    mutationFn: createUsuario,
    onSuccess: () => {
      invalidarUsuarios();
      setNovoUsuario({ nome: "", email: "", senha: "", confirmarSenha: "", id_perfil: "3" });
      setFormTentado(false);
      setMostrarSenha(false);
      setMostrarConfirmacao(false);
      toast.success("Usuário cadastrado com sucesso.");
    },
    onError: (erro: any) => toast.error(erro.response?.data?.erro || "Não foi possível cadastrar o usuário."),
  });

  const editarMutation = useMutation({
    mutationFn: updateUsuario,
    ...mutationOptions("Dados do usuário atualizados."),
    onSuccess: () => {
      invalidarUsuarios();
      setUsuarioEdicao(null);
      setConfirmarMudancaFuncao(false);
      toast.success("Dados do usuário atualizados.");
    },
  });
  const statusMutation = useMutation({
    mutationFn: setUsuarioAtivo,
    ...mutationOptions("Status do usuário atualizado."),
    onSuccess: () => { invalidarUsuarios(); setConfirmacao(null); toast.success("Status do usuário atualizado."); },
  });
  const excluirMutation = useMutation({
    mutationFn: deleteUsuario,
    ...mutationOptions("Usuário excluído."),
    onSuccess: () => { invalidarUsuarios(); setConfirmacao(null); toast.success("Usuário excluído."); },
  });
  const senhaMutation = useMutation({
    mutationFn: resetUsuarioPassword,
    ...mutationOptions("Senha redefinida com sucesso."),
    onSuccess: () => { invalidarUsuarios(); setUsuarioSenha(null); setNovaSenha(""); setConfirmarNovaSenha(""); toast.success("Senha redefinida com sucesso."); },
  });

  const filtradosOrdenados = useMemo(() => {
    const termo = busca.trim().toLocaleLowerCase("pt-BR");
    const filtrados = usuarios.filter((u) => {
      const correspondeBusca = !termo || u.nome.toLocaleLowerCase("pt-BR").includes(termo) || u.email.toLocaleLowerCase("pt-BR").includes(termo);
      const correspondeFuncao = filtroFuncao === "todas" || String(u.id_perfil) === filtroFuncao;
      const correspondeStatus = filtroStatus === "todos" || (filtroStatus === "ativos" ? u.ativo !== false : u.ativo === false);
      return correspondeBusca && correspondeFuncao && correspondeStatus;
    });
    return filtrados.sort((a, b) => {
      let comparacao = 0;
      if (ordenacao === "nome") comparacao = a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" });
      else if (ordenacao === "email") comparacao = a.email.localeCompare(b.email, "pt-BR");
      else if (ordenacao === "id_perfil") comparacao = a.id_perfil - b.id_perfil || a.nome.localeCompare(b.nome, "pt-BR");
      else if (ordenacao === "ativo") comparacao = Number(a.ativo === false) - Number(b.ativo === false);
      else comparacao = a.id_usuario - b.id_usuario;
      return direcaoAsc ? comparacao : -comparacao;
    });
  }, [usuarios, busca, filtroFuncao, filtroStatus, ordenacao, direcaoAsc]);

  const porPagina = 10;
  const totalPaginas = Math.max(1, Math.ceil(filtradosOrdenados.length / porPagina));
  const paginaAtual = Math.min(pagina, totalPaginas);
  const usuariosPagina = filtradosOrdenados.slice((paginaAtual - 1) * porPagina, paginaAtual * porPagina);

  const limparFiltros = () => { setBusca(""); setFiltroFuncao("todas"); setFiltroStatus("todos"); setPagina(1); };
  const ordenarPor = (coluna: ColunaOrdenacao) => {
    if (ordenacao === coluna) setDirecaoAsc((atual) => !atual);
    else { setOrdenacao(coluna); setDirecaoAsc(true); }
  };
  const abrirEdicao = (usuario: Usuario) => {
    setUsuarioEdicao(usuario);
    setDadosEdicao({ nome: usuario.nome, email: usuario.email, id_perfil: String(usuario.id_perfil) });
  };
  const salvarEdicao = () => {
    if (!usuarioEdicao) return;
    if (Number(dadosEdicao.id_perfil) !== usuarioEdicao.id_perfil) {
      setConfirmarMudancaFuncao(true);
      return;
    }
    executarEdicao();
  };
  const executarEdicao = () => {
    if (!usuarioEdicao) return;
    editarMutation.mutate({ id: usuarioEdicao.id_usuario, dados: { nome: dadosEdicao.nome.trim(), email: dadosEdicao.email.trim().toLowerCase(), id_perfil: Number(dadosEdicao.id_perfil) } });
  };

  const mensagemErro = (id: string, erro: string, mostrar: boolean) => mostrar && erro
    ? <p id={id} className="text-sm font-medium text-rose-300" role="alert">{erro}</p> : null;

  const badgeFuncao = (id: number) => {
    const estilo = id === 1
      ? "border-rose-400/40 bg-rose-400/15 text-rose-200"
      : id === 2
        ? "border-sky-400/40 bg-sky-400/15 text-sky-200"
        : "border-slate-400/40 bg-slate-400/15 text-slate-200";
    return <Badge variant="outline" className={`px-2.5 py-1 text-xs font-semibold ${estilo}`}>{nomeFuncao(id)}</Badge>;
  };
  const botaoOrdenacao = (label: string, coluna: ColunaOrdenacao) => (
    <button type="button" onClick={() => ordenarPor(coluna)} className="inline-flex items-center gap-1 rounded-sm font-semibold text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" aria-label={`Ordenar por ${label}`}>
      {label}<ArrowUpDown className="h-3.5 w-3.5" />
    </button>
  );

  return (
    <div className="w-full min-w-0 space-y-6">
      <header className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Administração / Usuários</p>
        <h2 className="text-2xl font-semibold tracking-tight">Gestão de Usuários</h2>
        <p className="text-sm text-muted-foreground">Gerencie contas, permissões e acesso dos colaboradores ao ValiBread.</p>
      </header>

      <div className="grid min-w-0 grid-cols-1 items-start gap-6 2xl:grid-cols-[minmax(0,1.6fr)_minmax(340px,0.85fr)]">
        <Card className="min-w-0 overflow-hidden border-border bg-card">
          <CardHeader className="space-y-4 border-b border-border pb-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="rounded-lg border border-border bg-secondary p-2.5"><UsersIcon className="h-5 w-5 text-primary" /></div>
                <div><CardTitle className="text-lg">Equipe</CardTitle><CardDescription className="mt-1 text-sm text-muted-foreground">Contas e níveis de acesso cadastrados.</CardDescription></div>
              </div>
              <Badge variant="outline" className="border-border bg-secondary px-3 py-1.5 text-sm font-semibold text-foreground">
                Usuários · {filtradosOrdenados.length}
              </Badge>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(180px,1fr)_170px_150px]">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input aria-label="Buscar por nome ou e-mail" placeholder="Buscar nome ou e-mail..." value={busca} onChange={(e) => { setBusca(e.target.value); setPagina(1); }} className="h-10 border-border bg-input pl-9 placeholder:text-muted-foreground" />
              </div>
              <Select value={filtroFuncao} onValueChange={(v) => { setFiltroFuncao(v); setPagina(1); }}>
                <SelectTrigger aria-label="Filtrar por função" className="h-10 border-border bg-input"><SelectValue placeholder="Todas as funções" /></SelectTrigger>
                <SelectContent><SelectItem value="todas">Todas as funções</SelectItem><SelectItem value="1">Administrador</SelectItem><SelectItem value="2">Gerente</SelectItem><SelectItem value="3">Operador</SelectItem></SelectContent>
              </Select>
              <Select value={filtroStatus} onValueChange={(v) => { setFiltroStatus(v); setPagina(1); }}>
                <SelectTrigger aria-label="Filtrar por status" className="h-10 border-border bg-input"><SelectValue placeholder="Todos os status" /></SelectTrigger>
                <SelectContent><SelectItem value="todos">Todos os status</SelectItem><SelectItem value="ativos">Ativos</SelectItem><SelectItem value="inativos">Inativos</SelectItem></SelectContent>
              </Select>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {usuariosQuery.isError ? (
              <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
                <p className="text-sm text-muted-foreground">Não foi possível carregar a equipe.</p>
                <Button variant="outline" onClick={() => usuariosQuery.refetch()}>Tentar novamente</Button>
              </div>
            ) : usuariosQuery.isLoading ? (
              <div className="space-y-3 p-5" aria-label="Carregando usuários">
                {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
              </div>
            ) : filtradosOrdenados.length === 0 ? (
              <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
                <UsersIcon className="h-8 w-8 text-muted-foreground" />
                <div><p className="font-medium">Nenhum usuário encontrado</p><p className="mt-1 text-sm text-muted-foreground">Ajuste os filtros ou limpe a busca.</p></div>
                <Button variant="outline" size="sm" onClick={limparFiltros}>Limpar filtros</Button>
              </div>
            ) : (
              <>
                <div className="w-full overflow-x-auto">
                  <table className="w-full min-w-[860px] border-collapse text-left text-sm">
                    <thead className="bg-secondary/50 text-xs uppercase tracking-wide">
                      <tr className="border-b border-border">
                        <th className="sticky left-0 z-10 bg-secondary/95 px-4 py-3">{botaoOrdenacao("ID", "id_usuario")}</th>
                        <th className="px-4 py-3">{botaoOrdenacao("Usuário", "nome")}</th>
                        <th className="px-4 py-3">{botaoOrdenacao("E-mail", "email")}</th>
                        <th className="px-4 py-3">{botaoOrdenacao("Função", "id_perfil")}</th>
                        <th className="px-4 py-3">{botaoOrdenacao("Status", "ativo")}</th>
                        <th className="px-4 py-3 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {usuariosPagina.map((usuario) => {
                        const proprio = usuario.id_usuario === idLogado;
                        const ativo = usuario.ativo !== false;
                        return (
                          <tr key={usuario.id_usuario} className={`border-b border-border/70 transition-colors duration-150 hover:bg-secondary/35 ${!ativo ? "bg-muted/25" : ""}`}>
                            <td className="sticky left-0 z-[1] bg-card px-4 py-3 font-mono text-xs font-semibold text-muted-foreground">USR-{usuario.id_usuario}</td>
                            <td className="px-4 py-3">
                              <div className="flex min-w-[170px] items-center gap-3">
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-secondary text-xs font-bold text-foreground">{iniciais(usuario.nome)}</div>
                                <div className="min-w-0"><div className={`flex flex-wrap items-center gap-2 font-semibold ${ativo ? "text-foreground" : "text-muted-foreground"}`}>{usuario.nome}{proprio && <Badge className="border-primary/30 bg-primary/10 text-primary">Você</Badge>}</div></div>
                              </div>
                            </td>
                            <td className={`px-4 py-3 text-sm ${ativo ? "text-foreground" : "text-muted-foreground"}`}>{usuario.email}</td>
                            <td className="px-4 py-3">{badgeFuncao(usuario.id_perfil)}</td>
                            <td className="px-4 py-3">
                              <Badge variant="outline" className={ativo ? "border-emerald-400/35 bg-emerald-400/10 text-emerald-200" : "border-slate-400/35 bg-slate-400/10 text-slate-300"}>
                                <span className={`mr-1.5 h-1.5 w-1.5 rounded-full ${ativo ? "bg-emerald-400" : "bg-slate-400"}`} />{ativo ? "Ativo" : "Inativo"}
                              </Badge>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button type="button" variant="ghost" size="icon" className="h-9 w-9 focus-visible:ring-2 focus-visible:ring-primary" aria-label={`Ações para ${usuario.nome}`}><MoreHorizontal className="h-5 w-5" /></Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-52">
                                  <DropdownMenuItem onSelect={() => abrirEdicao(usuario)}><Pencil className="mr-2 h-4 w-4" />Editar usuário</DropdownMenuItem>
                                  <DropdownMenuItem onSelect={() => { setUsuarioSenha(usuario); setNovaSenha(""); setConfirmarNovaSenha(""); }}><KeyRound className="mr-2 h-4 w-4" />Redefinir senha</DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem disabled={proprio} onSelect={() => setConfirmacao({ tipo: "status", usuario, ativo: !ativo })}>
                                    {ativo ? <UserX className="mr-2 h-4 w-4" /> : <UserCheck className="mr-2 h-4 w-4" />}{ativo ? "Desativar usuário" : "Reativar usuário"}
                                  </DropdownMenuItem>
                                  <DropdownMenuItem disabled={proprio} className="text-rose-300 focus:text-rose-200" onSelect={() => setConfirmacao({ tipo: "excluir", usuario })}><Trash2 className="mr-2 h-4 w-4" />Excluir usuário</DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-3">
                  <p className="text-sm text-muted-foreground">Mostrando {(paginaAtual - 1) * porPagina + 1}–{Math.min(paginaAtual * porPagina, filtradosOrdenados.length)} de {filtradosOrdenados.length}</p>
                  <div className="flex items-center gap-2">
                    <Button variant="outline" size="icon" className="h-8 w-8" aria-label="Página anterior" disabled={paginaAtual <= 1} onClick={() => setPagina((p) => Math.max(1, p - 1))}><ChevronLeft className="h-4 w-4" /></Button>
                    <span className="min-w-16 text-center text-sm tabular-nums text-foreground">Página {paginaAtual}/{totalPaginas}</span>
                    <Button variant="outline" size="icon" className="h-8 w-8" aria-label="Próxima página" disabled={paginaAtual >= totalPaginas} onClick={() => setPagina((p) => Math.min(totalPaginas, p + 1))}><ChevronRight className="h-4 w-4" /></Button>
                  </div>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0 border-border bg-card 2xl:sticky 2xl:top-5">
          <CardHeader className="border-b border-border pb-5">
            <div className="flex items-center gap-3">
              <div className="rounded-lg border border-primary/25 bg-primary/10 p-2.5"><UserPlus className="h-5 w-5 text-primary" /></div>
              <div><CardTitle className="text-lg">Novo usuário</CardTitle><CardDescription className="mt-1 text-sm text-muted-foreground">Cadastre um colaborador no sistema.</CardDescription></div>
            </div>
          </CardHeader>
          <CardContent className="pt-5">
            <form noValidate onSubmit={(e) => { e.preventDefault(); setFormTentado(true); if (novoValido) criarMutation.mutate({ nome: novoUsuario.nome.trim(), email: novoUsuario.email.trim().toLowerCase(), senha: novoUsuario.senha, id_perfil: Number(novoUsuario.id_perfil) }); }} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="novo-nome">Nome completo <span className="text-primary">*</span></Label>
                <Input id="novo-nome" autoComplete="name" placeholder="Nome do colaborador" value={novoUsuario.nome} aria-invalid={formTentado && !!errosNovo.nome} aria-describedby="erro-novo-nome" onChange={(e) => setNovoUsuario({ ...novoUsuario, nome: e.target.value })} onBlur={() => setFormTentado(true)} />
                {mensagemErro("erro-novo-nome", errosNovo.nome, formTentado)}
              </div>
              <div className="space-y-2">
                <Label htmlFor="novo-email">E-mail <span className="text-primary">*</span></Label>
                <Input id="novo-email" type="email" autoComplete="username" placeholder="nome@empresa.com.br" value={novoUsuario.email} aria-invalid={formTentado && !!errosNovo.email} aria-describedby="erro-novo-email" onChange={(e) => setNovoUsuario({ ...novoUsuario, email: e.target.value })} onBlur={() => setFormTentado(true)} />
                {mensagemErro("erro-novo-email", errosNovo.email, formTentado)}
              </div>
              <div className="space-y-2">
                <Label htmlFor="novo-senha">Senha <span className="text-primary">*</span></Label>
                <div className="relative">
                  <Input id="novo-senha" type={mostrarSenha ? "text" : "password"} autoComplete="new-password" placeholder="Mínimo de 8 caracteres" value={novoUsuario.senha} aria-invalid={formTentado && !!errosNovo.senha} aria-describedby="forca-senha erro-novo-senha" onChange={(e) => setNovoUsuario({ ...novoUsuario, senha: e.target.value })} onBlur={() => setFormTentado(true)} className="pr-11" />
                  <button type="button" onClick={() => setMostrarSenha((v) => !v)} aria-label={mostrarSenha ? "Ocultar senha" : "Mostrar senha"} className="absolute right-0 top-0 flex h-10 w-10 items-center justify-center rounded-r-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">{mostrarSenha ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
                </div>
                <div id="forca-senha" className="space-y-1.5" aria-live="polite">
                  <div className="flex gap-1"><span className={`h-1.5 flex-1 rounded-full ${forca.nivel >= 1 ? "bg-rose-400" : "bg-muted"}`} /><span className={`h-1.5 flex-1 rounded-full ${forca.nivel >= 2 ? "bg-amber-400" : "bg-muted"}`} /><span className={`h-1.5 flex-1 rounded-full ${forca.nivel >= 3 ? "bg-emerald-400" : "bg-muted"}`} /></div>
                  <p className="text-xs text-muted-foreground">Força da senha: <span className="font-semibold text-foreground">{forca.label}</span></p>
                </div>
                {mensagemErro("erro-novo-senha", errosNovo.senha, formTentado)}
              </div>
              <div className="space-y-2">
                <Label htmlFor="novo-confirmar-senha">Confirmar senha <span className="text-primary">*</span></Label>
                <div className="relative">
                  <Input id="novo-confirmar-senha" type={mostrarConfirmacao ? "text" : "password"} autoComplete="new-password" placeholder="Digite a senha novamente" value={novoUsuario.confirmarSenha} aria-invalid={formTentado && !!errosNovo.confirmarSenha} aria-describedby="erro-confirmar-senha" onChange={(e) => setNovoUsuario({ ...novoUsuario, confirmarSenha: e.target.value })} onBlur={() => setFormTentado(true)} className="pr-11" />
                  <button type="button" onClick={() => setMostrarConfirmacao((v) => !v)} aria-label={mostrarConfirmacao ? "Ocultar confirmação" : "Mostrar confirmação"} className="absolute right-0 top-0 flex h-10 w-10 items-center justify-center rounded-r-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">{mostrarConfirmacao ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
                </div>
                {mensagemErro("erro-confirmar-senha", errosNovo.confirmarSenha, formTentado)}
              </div>
              <div className="space-y-2">
                <Label htmlFor="novo-perfil">Função <span className="text-primary">*</span></Label>
                <Select value={novoUsuario.id_perfil} onValueChange={(v) => setNovoUsuario({ ...novoUsuario, id_perfil: v })}>
                  <SelectTrigger id="novo-perfil"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="1">Administrador</SelectItem><SelectItem value="2">Gerente</SelectItem><SelectItem value="3">Operador</SelectItem></SelectContent>
                </Select>
                <p className="text-sm leading-relaxed text-muted-foreground">{DESCRICOES_FUNCAO[novoUsuario.id_perfil]}</p>
              </div>
              <div className="border-t border-border pt-4">
                <Button type="submit" className="w-full text-[hsl(var(--background))] transition-colors duration-150" disabled={!novoValido || criarMutation.isPending}>
                  {criarMutation.isPending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Cadastrando…</> : "Cadastrar Usuário"}
                </Button>
                <p className="mt-2 text-center text-xs text-muted-foreground">* Campos obrigatórios</p>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>

      <Dialog open={!!usuarioEdicao} onOpenChange={(aberto) => { if (!aberto) { setUsuarioEdicao(null); setConfirmarMudancaFuncao(false); } }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Editar usuário</DialogTitle><DialogDescription>Atualize os dados e as permissões de acesso.</DialogDescription></DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2"><Label htmlFor="editar-nome">Nome completo</Label><Input id="editar-nome" value={dadosEdicao.nome} onChange={(e) => setDadosEdicao({ ...dadosEdicao, nome: e.target.value })} /></div>
            <div className="space-y-2">
              <Label htmlFor="editar-email">E-mail</Label>
              <Input
                id="editar-email"
                type="email"
                value={dadosEdicao.email}
                aria-invalid={emailEdicaoDuplicado}
                aria-describedby={emailEdicaoDuplicado ? "erro-editar-email" : undefined}
                onChange={(e) => setDadosEdicao({ ...dadosEdicao, email: e.target.value })}
              />
              {emailEdicaoDuplicado ? (
                <p id="erro-editar-email" className="text-sm text-rose-300" role="alert">
                  Este e-mail já está cadastrado.
                </p>
              ) : null}
            </div>
            <div className="space-y-2"><Label htmlFor="editar-perfil">Função</Label><Select value={dadosEdicao.id_perfil} onValueChange={(v) => setDadosEdicao({ ...dadosEdicao, id_perfil: v })}><SelectTrigger id="editar-perfil"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="1">Administrador</SelectItem><SelectItem value="2">Gerente</SelectItem><SelectItem value="3">Operador</SelectItem></SelectContent></Select><p className="text-sm text-muted-foreground">{DESCRICOES_FUNCAO[dadosEdicao.id_perfil]}</p></div>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setUsuarioEdicao(null)}>Cancelar</Button><Button disabled={dadosEdicao.nome.trim().length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dadosEdicao.email) || emailEdicaoDuplicado || editarMutation.isPending} className="text-[hsl(var(--background))]" onClick={salvarEdicao}>{editarMutation.isPending ? "Salvando…" : "Salvar alterações"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmarMudancaFuncao} onOpenChange={setConfirmarMudancaFuncao}>
        <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Confirmar alteração de função?</AlertDialogTitle><AlertDialogDescription>O nível de acesso de {usuarioEdicao?.nome} será alterado para {nomeFuncao(Number(dadosEdicao.id_perfil))}. Isso muda as permissões disponíveis para essa conta.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Voltar</AlertDialogCancel><AlertDialogAction className="text-[hsl(var(--background))]" onClick={(e) => { e.preventDefault(); executarEdicao(); }}>Confirmar alteração</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!usuarioSenha} onOpenChange={(aberto) => { if (!aberto) { setUsuarioSenha(null); setNovaSenha(""); setConfirmarNovaSenha(""); } }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Redefinir senha</DialogTitle><DialogDescription>Defina uma nova senha para {usuarioSenha?.nome}. A senha atual não será exibida.</DialogDescription></DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-2"><Label htmlFor="senha-admin">Nova senha</Label><div className="relative"><Input id="senha-admin" type={mostrarNovaSenha ? "text" : "password"} autoComplete="new-password" value={novaSenha} onChange={(e) => setNovaSenha(e.target.value)} className="pr-10" /><button type="button" aria-label={mostrarNovaSenha ? "Ocultar senha" : "Mostrar senha"} onClick={() => setMostrarNovaSenha((v) => !v)} className="absolute right-0 top-0 flex h-10 w-10 items-center justify-center text-muted-foreground focus-visible:ring-2 focus-visible:ring-primary">{mostrarNovaSenha ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button></div><p className="text-xs text-muted-foreground">Mínimo de 8 caracteres.</p></div>
            <div className="space-y-2"><Label htmlFor="confirmar-senha-admin">Confirmar nova senha</Label><Input id="confirmar-senha-admin" type="password" autoComplete="new-password" value={confirmarNovaSenha} onChange={(e) => setConfirmarNovaSenha(e.target.value)} /></div>
            {confirmarNovaSenha && novaSenha !== confirmarNovaSenha && <p className="text-sm text-rose-300" role="alert">As senhas não coincidem.</p>}
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setUsuarioSenha(null)}>Cancelar</Button><Button className="text-[hsl(var(--background))]" disabled={novaSenha.length < 8 || novaSenha !== confirmarNovaSenha || senhaMutation.isPending} onClick={() => usuarioSenha && senhaMutation.mutate({ id: usuarioSenha.id_usuario, senha: novaSenha })}>{senhaMutation.isPending ? "Redefinindo…" : "Redefinir senha"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!confirmacao} onOpenChange={(aberto) => { if (!aberto) setConfirmacao(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmacao?.tipo === "excluir" ? "Excluir usuário permanentemente?" : confirmacao?.ativo ? "Reativar usuário?" : "Desativar usuário?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmacao?.tipo === "excluir"
                ? `A conta de ${confirmacao.usuario.nome} será removida. Esta ação não pode ser desfeita. O histórico de auditoria já registrado será preservado, mas relatórios vinculados impedem a exclusão.`
                : confirmacao?.ativo
                  ? `A conta de ${confirmacao.usuario.nome} voltará a conseguir entrar no ValiBread e usar as permissões da função atribuída.`
                  : `A conta de ${confirmacao?.usuario.nome} perderá o acesso ao ValiBread. Os dados e registros históricos serão preservados. Você poderá reativá-la depois.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction className={confirmacao?.tipo === "excluir" || !confirmacao?.ativo ? "bg-rose-600 text-white hover:bg-rose-700" : "text-[hsl(var(--background))]"} onClick={(e) => { e.preventDefault(); if (!confirmacao) return; if (confirmacao.tipo === "excluir") excluirMutation.mutate(confirmacao.usuario.id_usuario); else statusMutation.mutate({ id: confirmacao.usuario.id_usuario, ativo: Boolean(confirmacao.ativo) }); }}>
              {confirmacao?.tipo === "excluir" ? "Excluir definitivamente" : confirmacao?.ativo ? "Reativar conta" : "Desativar conta"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
