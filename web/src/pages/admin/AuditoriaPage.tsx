import { Fragment, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Activity, ChevronDown, ChevronRight, Filter, Loader2, RefreshCw } from "lucide-react";
import api from "@/lib/api";
import { fetchFuncionariosAssociaveis, fetchLeitoresGestao, fetchUsuarios } from "@/lib/adminService";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

interface DetalhesAuditoria {
  status_anterior?: string;
  status_atual?: string;
  justificativa?: string;
  operacao?: string;
  resultado?: string;
  motivo?: string;
  epc?: string;
  id_rfid?: number;
  id_pacote?: number;
  produto?: string;
  quantidade?: number;
  operador?: string;
  setor?: string;
  codigo_local?: string;
  localizacao?: string;
  codigo_equipamento?: string;
  repetida?: boolean;
  etiqueta_reativada?: boolean;
}

interface EventoAuditoria {
  id_auditoria: number;
  id_usuario: number | null;
  nome_usuario: string | null;
  perfil_usuario: string | null;
  acao: string;
  modulo: string;
  entidade: string | null;
  id_registro: string | null;
  metodo_http?: string;
  rota?: string;
  ip_origem?: string | null;
  status_http: number;
  data_hora: string;
  detalhes: DetalhesAuditoria | null;
  id_leitor: number | null;
  codigo_equipamento: string | null;
  operador_leitor: string | null;
  setor_leitor: string | null;
}

const porPagina = 50;
const filtrosIniciais = {
  perfil: "", id_usuario: "", modulo: "", acao: "", resultado: "", dataInicio: "", dataFim: "",
  id_leitor: "", setor: "", ordem: "desc",
};
type Filtros = typeof filtrosIniciais;
const perfis = ["Administrador", "Gerente", "Operador", "Dispositivo RFID"];
const modulosTodos = ["Estoque", "RFID", "Usuários", "Segurança", "Alertas", "Relatórios"];
const modulosRestritos = ["Usuários", "Segurança"];
const resultados: Record<string, string> = { sucesso: "Concluída", recusada: "Recusada", falha: "Falha de servidor" };
const operacoesSugeridas = [
  "Exclusão de pacote", "Saída pelo leitor RFID", "Envio de cadastro pelo leitor RFID", "Consulta pelo leitor RFID",
  "Associação de leitor", "Encerramento de associação", "Restauração de pacote", "Retorno ao estoque",
];
const statusPacote: Record<string, string> = {
  EM_ESTOQUE: "Em estoque", SEPARADO: "Separado", EXPEDIDO: "Expedido", EXCLUIDO: "Excluído",
};
const motivos: Record<string, string> = {
  SEM_ASSOCIACAO: "Leitor sem funcionário associado",
  ASSOCIACAO_ALTERADA: "A associação mudou durante a operação",
  EXCLUSAO_NAO_PERMITIDA: "Leitor sem autorização de exclusão",
  SEM_PERMISSAO: "Funcionário sem permissão",
  FUNCIONARIO_INATIVO: "Funcionário inativo",
  LEITOR_INATIVO: "Leitor inativo ou sem credencial",
  JA_EXCLUIDO: "Pacote já excluído",
  FORA_DO_ESTOQUE: "Pacote fora do estoque",
  REGISTRO_ALTERADO: "Registro alterado após a consulta",
  ETIQUETA_INATIVA: "Etiqueta inativa",
  TAG_SEM_VINCULO: "Etiqueta sem cadastro",
};
const dataBrasilia = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short", timeStyle: "medium", timeZone: "America/Sao_Paulo",
});
const campo = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const idValido = (valor: string) => /^\d+$/.test(valor) && Number(valor) > 0 && Number(valor) <= 2147483647;

const classificar = (status: number) =>
  status >= 500 ? { rotulo: "Falha", classe: "text-red-300" }
    : status >= 400 ? { rotulo: "Recusada", classe: "text-amber-300" }
      : { rotulo: "Concluída", classe: "text-emerald-300" };

function Detalhe({ rotulo, valor }: { rotulo: string; valor?: string | number | null }) {
  if (valor === undefined || valor === null || valor === "") return null;
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{rotulo}</dt>
      <dd className="[overflow-wrap:anywhere]">{valor}</dd>
    </div>
  );
}

export function AuditoriaPage() {
  const { role } = useAuth();
  const administrador = role === "Admin";
  const modulos = administrador ? modulosTodos : modulosTodos.filter(modulo => !modulosRestritos.includes(modulo));
  const [parametros] = useSearchParams();
  const filtrosDaUrl = (): Filtros => {
    const responsavel = parametros.get("id_usuario") ?? "";
    const leitor = parametros.get("id_leitor") ?? "";
    const perfil = parametros.get("perfil") ?? "";
    const modulo = parametros.get("modulo") ?? "";
    const resultado = parametros.get("resultado") ?? "";
    return {
      ...filtrosIniciais,
      id_usuario: idValido(responsavel) ? responsavel : "",
      id_leitor: idValido(leitor) ? leitor : "",
      perfil: perfis.includes(perfil) ? perfil : "",
      modulo: modulos.includes(modulo) ? modulo : "",
      acao: (parametros.get("acao") ?? "").slice(0, 120),
      resultado: resultado in resultados ? resultado : "",
    };
  };
  const [filtros, setFiltros] = useState(filtrosDaUrl);
  const [rascunho, setRascunho] = useState(filtros);
  const [cursores, setCursores] = useState<(number | null)[]>([null]);
  const [erroPeriodo, setErroPeriodo] = useState(false);
  const [aberto, setAberto] = useState<number | null>(null);
  const cursor = cursores[cursores.length - 1];

  const { data: pessoas = [], isError: erroPessoas } = useQuery({
    queryKey: ["auditoria", "responsaveis", administrador],
    queryFn: async () => administrador
      ? (await fetchUsuarios()).map(pessoa => ({ id_usuario: pessoa.id_usuario, nome: pessoa.nome }))
      : fetchFuncionariosAssociaveis(),
  });
  const { data: leitores } = useQuery({ queryKey: ["leitores-rfid", "gestao"], queryFn: fetchLeitoresGestao });

  const { data = [], isPending, isError, refetch, isFetching } = useQuery({
    queryKey: ["auditoria", "eventos", filtros, cursor],
    queryFn: async ({ signal }) => {
      const params = Object.fromEntries(Object.entries(filtros).filter(([, valor]) => valor));
      const resposta = await api.get<EventoAuditoria[]>("/api/auditoria", {
        params: {
          ...params, limite: porPagina + 1,
          ...(cursor ? (filtros.ordem === "asc" ? { depoisDe: cursor } : { antesDe: cursor }) : {}),
        },
        signal,
      });
      return resposta.data;
    },
  });

  const eventos = data.slice(0, porPagina);
  const mudar = (chave: keyof Filtros, valor: string) => {
    setErroPeriodo(false);
    setRascunho(atual => ({ ...atual, [chave]: valor }));
  };
  const aplicar = (event: FormEvent) => {
    event.preventDefault();
    if (rascunho.dataInicio && rascunho.dataFim && rascunho.dataInicio > rascunho.dataFim) {
      setErroPeriodo(true);
      return;
    }
    setFiltros({ ...rascunho, acao: rascunho.acao.trim(), setor: rascunho.setor.trim() });
    setCursores([null]);
    setAberto(null);
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <Activity className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" /> Auditoria do Sistema
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Consulte as operações por responsável, dispositivo, setor, período e resultado.
            {!administrador && " Eventos de usuários e segurança ficam com o Administrador."}
          </p>
        </div>
        <Button variant="outline" onClick={() => cursor ? setCursores([null]) : void refetch()} disabled={isFetching} className="gap-2">
          <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} aria-hidden="true" /> Atualizar
        </Button>
      </header>

      <form onSubmit={aplicar} className="grid grid-cols-1 gap-4 rounded-xl border bg-card p-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="space-y-2">
          <Label htmlFor="auditoria-leitor">Dispositivo</Label>
          <select id="auditoria-leitor" className={campo} value={rascunho.id_leitor} onChange={event => mudar("id_leitor", event.target.value)}>
            <option value="">Todos os dispositivos</option>
            {rascunho.id_leitor && !leitores?.leitores.some(leitor => String(leitor.id_leitor) === rascunho.id_leitor) && (
              <option value={rascunho.id_leitor}>Leitor #{rascunho.id_leitor}</option>
            )}
            {leitores?.leitores.map(leitor => <option key={leitor.id_leitor} value={leitor.id_leitor}>{leitor.codigo_equipamento} (#{leitor.id_leitor})</option>)}
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="auditoria-responsavel">Funcionário</Label>
          <select id="auditoria-responsavel" className={campo} value={rascunho.id_usuario} onChange={event => mudar("id_usuario", event.target.value)}>
            <option value="">Todos os funcionários</option>
            {rascunho.id_usuario && !pessoas.some(pessoa => String(pessoa.id_usuario) === rascunho.id_usuario) && (
              <option value={rascunho.id_usuario}>Usuário #{rascunho.id_usuario}</option>
            )}
            {pessoas.map(pessoa => <option key={pessoa.id_usuario} value={pessoa.id_usuario}>{pessoa.nome} (#{pessoa.id_usuario})</option>)}
          </select>
          {erroPessoas && <p className="text-xs text-red-300" role="status">Não foi possível carregar a lista de funcionários.</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="auditoria-setor">Setor</Label>
          <Input id="auditoria-setor" value={rascunho.setor} maxLength={80} placeholder="Ex. Expedição" onChange={event => mudar("setor", event.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="auditoria-acao">Tipo de operação</Label>
          <Input id="auditoria-acao" list="auditoria-operacoes" value={rascunho.acao} maxLength={120} placeholder="Ex. Exclusão de pacote" onChange={event => mudar("acao", event.target.value)} />
          <datalist id="auditoria-operacoes">{operacoesSugeridas.map(operacao => <option key={operacao} value={operacao} />)}</datalist>
        </div>
        <div className="space-y-2">
          <Label htmlFor="auditoria-perfil">Perfil no evento</Label>
          <select id="auditoria-perfil" className={campo} value={rascunho.perfil} onChange={event => mudar("perfil", event.target.value)}>
            <option value="">Todos os perfis</option>
            {perfis.map(perfil => <option key={perfil}>{perfil}</option>)}
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="auditoria-modulo">Módulo</Label>
          <select id="auditoria-modulo" className={campo} value={rascunho.modulo} onChange={event => mudar("modulo", event.target.value)}>
            <option value="">Todos os módulos</option>
            {modulos.map(modulo => <option key={modulo}>{modulo}</option>)}
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="auditoria-resultado">Resultado</Label>
          <select id="auditoria-resultado" className={campo} value={rascunho.resultado} onChange={event => mudar("resultado", event.target.value)}>
            <option value="">Todos os resultados</option>
            {Object.entries(resultados).map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="auditoria-ordem">Ordenação</Label>
          <select id="auditoria-ordem" className={campo} value={rascunho.ordem} onChange={event => mudar("ordem", event.target.value)}>
            <option value="desc">Mais recentes primeiro</option>
            <option value="asc">Mais antigos primeiro</option>
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="auditoria-inicio">Data inicial</Label>
          <Input id="auditoria-inicio" type="date" className="min-w-0 [color-scheme:dark]" value={rascunho.dataInicio} onChange={event => mudar("dataInicio", event.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="auditoria-fim">Data final</Label>
          <Input id="auditoria-fim" type="date" className="min-w-0 [color-scheme:dark]" value={rascunho.dataFim} onChange={event => mudar("dataFim", event.target.value)} />
        </div>
        {erroPeriodo && <p role="alert" className="text-sm text-red-300 sm:col-span-2 xl:col-span-4">A data final deve ser igual ou posterior à inicial.</p>}
        <div className="flex flex-wrap gap-2 sm:col-span-2 xl:col-span-4">
          <Button type="submit" className="gap-2 text-background"><Filter className="h-4 w-4" aria-hidden="true" /> Aplicar filtros</Button>
          <Button type="button" variant="outline" onClick={() => {
            setRascunho(filtrosIniciais);
            setFiltros(filtrosIniciais);
            setCursores([null]);
            setErroPeriodo(false);
            setAberto(null);
          }}>Limpar</Button>
        </div>
      </form>

      <section className="overflow-hidden rounded-xl border bg-card" aria-labelledby="auditoria-registro">
        <h3 id="auditoria-registro" className="border-b px-4 py-3 text-sm font-semibold">Registro de atividades</h3>
        {isPending && <p className="flex items-center gap-2 p-5 text-sm text-muted-foreground" role="status"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Carregando eventos…</p>}
        {isError && <p className="p-5 text-sm text-red-300" role="alert">Não foi possível carregar a auditoria. Use Atualizar para tentar novamente.</p>}
        {!isPending && !isError && eventos.length === 0 && <p className="p-5 text-sm text-muted-foreground">Nenhuma atividade encontrada para os filtros selecionados.</p>}
        {eventos.length > 0 && (
          <Table>
            <TableHeader className="bg-muted">
              <TableRow>
                <TableHead scope="col"><span className="sr-only">Detalhes</span></TableHead>
                <TableHead scope="col">Data e hora</TableHead>
                <TableHead scope="col">Funcionário</TableHead>
                <TableHead scope="col">Operação</TableHead>
                <TableHead scope="col">Dispositivo</TableHead>
                <TableHead scope="col">Setor</TableHead>
                <TableHead scope="col">Registro</TableHead>
                <TableHead scope="col">Resultado</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {eventos.map(evento => {
                const resultado = classificar(evento.status_http);
                const detalhes = evento.detalhes ?? {};
                const expandido = aberto === evento.id_auditoria;
                const funcionario = evento.nome_usuario ?? evento.operador_leitor
                  ?? (evento.id_usuario !== null ? `Usuário #${evento.id_usuario}` : evento.perfil_usuario ?? "Sistema");
                return (
                  <Fragment key={evento.id_auditoria}>
                    <TableRow>
                      <TableCell className="w-10">
                        <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-expanded={expandido}
                          aria-label={`${expandido ? "Ocultar" : "Ver"} detalhes do evento ${evento.id_auditoria}`}
                          onClick={() => setAberto(expandido ? null : evento.id_auditoria)}>
                          {expandido ? <ChevronDown className="h-4 w-4" aria-hidden="true" /> : <ChevronRight className="h-4 w-4" aria-hidden="true" />}
                        </Button>
                      </TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums">{dataBrasilia.format(new Date(evento.data_hora))}</TableCell>
                      <TableCell>
                        <span className="block font-medium">{funcionario}</span>
                        <span className="block text-xs text-muted-foreground">{evento.perfil_usuario ?? "Perfil indisponível"}</span>
                      </TableCell>
                      <TableCell className="min-w-40">
                        <span className="font-medium">{evento.acao}</span>
                        <span className="block text-xs text-muted-foreground">{evento.modulo}</span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{evento.codigo_equipamento ?? (evento.id_leitor ? `#${evento.id_leitor}` : "—")}</TableCell>
                      <TableCell>{evento.setor_leitor ?? "—"}</TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">{evento.entidade ?? "—"}{evento.id_registro ? ` #${evento.id_registro}` : ""}</TableCell>
                      <TableCell className={`whitespace-nowrap ${resultado.classe}`}>
                        {resultado.rotulo}
                        <span className="block text-xs tabular-nums text-muted-foreground">HTTP {evento.status_http}</span>
                      </TableCell>
                    </TableRow>
                    {expandido && (
                      <TableRow className="bg-muted/30 hover:bg-muted/30">
                        <TableCell colSpan={8}>
                          <dl className="grid grid-cols-1 gap-3 py-2 text-sm sm:grid-cols-2 xl:grid-cols-4">
                            <Detalhe rotulo="Produto" valor={detalhes.produto} />
                            <Detalhe rotulo="Pacote" valor={detalhes.id_pacote ? `#${detalhes.id_pacote}` : undefined} />
                            <Detalhe rotulo="Etiqueta RFID (EPC)" valor={detalhes.epc} />
                            <Detalhe rotulo="Quantidade" valor={detalhes.quantidade} />
                            <Detalhe rotulo="Local" valor={[detalhes.codigo_local, detalhes.localizacao].filter(Boolean).join(" — ")} />
                            <Detalhe rotulo="Funcionário com o leitor" valor={evento.operador_leitor} />
                            <Detalhe rotulo="Setor do leitor" valor={evento.setor_leitor} />
                            <Detalhe rotulo="Dispositivo" valor={evento.codigo_equipamento} />
                            <Detalhe rotulo="Situação" valor={detalhes.status_anterior && detalhes.status_atual
                              ? `${statusPacote[detalhes.status_anterior] ?? detalhes.status_anterior} → ${statusPacote[detalhes.status_atual] ?? detalhes.status_atual}`
                              : undefined} />
                            <Detalhe rotulo="Motivo da recusa" valor={detalhes.motivo ? motivos[detalhes.motivo] ?? detalhes.motivo : undefined} />
                            <Detalhe rotulo="Observação" valor={detalhes.repetida ? "Envio repetido após falha de conexão; nada foi duplicado." : undefined} />
                            <Detalhe rotulo="Justificativa" valor={detalhes.justificativa} />
                            <Detalhe rotulo="Requisição" valor={evento.rota ? `${evento.metodo_http ?? ""} ${evento.rota}` : undefined} />
                            <Detalhe rotulo="Endereço de origem" valor={evento.ip_origem} />
                          </dl>
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>
        )}
        {(eventos.length > 0 || cursores.length > 1) && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t p-4 text-sm text-muted-foreground">
            <span aria-live="polite">Página {cursores.length} · {eventos.length} {eventos.length === 1 ? "evento" : "eventos"}</span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={cursores.length === 1 || isFetching} onClick={() => setCursores(atuais => atuais.slice(0, -1))}>Anterior</Button>
              <Button size="sm" variant="outline" disabled={data.length <= porPagina || isFetching} onClick={() => setCursores(atuais => [...atuais, eventos[eventos.length - 1].id_auditoria])}>Próxima</Button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
