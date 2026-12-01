import { useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Activity, Filter, Loader2, RefreshCw } from "lucide-react";
import api from "@/lib/api";
import { fetchUsuarios } from "@/lib/adminService";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

interface EventoAuditoria {
  id_auditoria: number;
  id_usuario: number | null;
  nome_usuario: string | null;
  perfil_usuario: string | null;
  acao: string;
  modulo: string;
  entidade: string | null;
  id_registro: string | null;
  status_http: number;
  data_hora: string;
  detalhes: { status_anterior?: string; status_atual?: string; justificativa?: string } | null;
}

const porPagina = 50;
const filtrosIniciais = { perfil: "", id_usuario: "", modulo: "", acao: "", resultado: "", dataInicio: "", dataFim: "" };
const perfis = ["Administrador", "Gerente", "Operador", "Dispositivo RFID"];
const modulos = ["Estoque", "RFID", "Usuários", "Segurança", "Alertas", "Relatórios"];
const statusPacote: Record<string, string> = { EM_ESTOQUE: "Em estoque", SEPARADO: "Separado", EXPEDIDO: "Expedido" };
const dataBrasilia = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo",
});
const campo = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function AuditoriaPage() {
  const [parametros] = useSearchParams();
  const filtrosDaUrl = () => {
    const responsavel = parametros.get("id_usuario") ?? "";
    const perfil = parametros.get("perfil") ?? "";
    const modulo = parametros.get("modulo") ?? "";
    const resultado = parametros.get("resultado") ?? "";
    return {
      ...filtrosIniciais,
      id_usuario: /^\d+$/.test(responsavel) && Number(responsavel) > 0 && Number(responsavel) <= 2147483647 ? responsavel : "",
      perfil: perfis.includes(perfil) ? perfil : "",
      modulo: modulos.includes(modulo) ? modulo : "",
      acao: (parametros.get("acao") ?? "").slice(0, 120),
      resultado: ["sucesso", "falha"].includes(resultado) ? resultado : "",
    };
  };
  const [filtros, setFiltros] = useState(filtrosDaUrl);
  const [rascunho, setRascunho] = useState(filtros);
  const [cursores, setCursores] = useState<(number | null)[]>([null]);
  const [erroPeriodo, setErroPeriodo] = useState(false);
  const antesDe = cursores[cursores.length - 1];
  const { data: pessoas = [], isError: erroPessoas } = useQuery({
    queryKey: ["auditoria", "responsaveis"],
    queryFn: fetchUsuarios,
  });

  const { data = [], isPending, isError, refetch, isFetching } = useQuery({
    queryKey: ["auditoria", "eventos", filtros, antesDe],
    queryFn: async ({ signal }) => {
      const params = Object.fromEntries(Object.entries(filtros).filter(([, valor]) => valor));
      const resposta = await api.get<EventoAuditoria[]>("/api/auditoria", {
        params: { ...params, limite: porPagina + 1, antesDe: antesDe ?? undefined },
        signal,
      });
      return resposta.data;
    },
  });

  const eventos = data.slice(0, porPagina);
  const mudar = (chave: keyof typeof filtrosIniciais, valor: string) => {
    setErroPeriodo(false);
    setRascunho(atual => ({ ...atual, [chave]: valor }));
  };
  const aplicar = (event: FormEvent) => {
    event.preventDefault();
    if (rascunho.dataInicio && rascunho.dataFim && rascunho.dataInicio > rascunho.dataFim) {
      setErroPeriodo(true);
      return;
    }
    setFiltros({ ...rascunho, acao: rascunho.acao.trim() });
    setCursores([null]);
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <Activity className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" /> Auditoria do Sistema
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">Consulte as operações por responsável, perfil, período e ação.</p>
        </div>
        <Button variant="outline" onClick={() => antesDe ? setCursores([null]) : void refetch()} disabled={isFetching} className="gap-2">
          <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} aria-hidden="true" /> Atualizar
        </Button>
      </header>

      <form onSubmit={aplicar} className="grid grid-cols-1 gap-4 rounded-xl border bg-card p-4 sm:grid-cols-2 xl:grid-cols-3">
        <div className="space-y-2">
          <Label htmlFor="auditoria-perfil">Perfil no evento</Label>
          <select id="auditoria-perfil" className={campo} value={rascunho.perfil} onChange={event => mudar("perfil", event.target.value)}>
            <option value="">Todos os perfis</option>
            {perfis.map(perfil => <option key={perfil}>{perfil}</option>)}
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="auditoria-responsavel">Responsável</Label>
          <select id="auditoria-responsavel" className={campo} value={rascunho.id_usuario} onChange={event => mudar("id_usuario", event.target.value)}>
            <option value="">Todos os responsáveis</option>
            {rascunho.id_usuario && !pessoas.some(pessoa => String(pessoa.id_usuario) === rascunho.id_usuario) && (
              <option value={rascunho.id_usuario}>Usuário #{rascunho.id_usuario}</option>
            )}
            {pessoas.map(pessoa => <option key={pessoa.id_usuario} value={pessoa.id_usuario}>{pessoa.nome} (#{pessoa.id_usuario})</option>)}
          </select>
          {erroPessoas && <p className="text-xs text-red-300" role="status">Não foi possível carregar a lista de responsáveis.</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="auditoria-modulo">Módulo</Label>
          <select id="auditoria-modulo" className={campo} value={rascunho.modulo} onChange={event => mudar("modulo", event.target.value)}>
            <option value="">Todos os módulos</option>
            {modulos.map(modulo => <option key={modulo}>{modulo}</option>)}
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="auditoria-acao">Ação</Label>
          <Input id="auditoria-acao" value={rascunho.acao} maxLength={120} placeholder="Ex. Retorno ao estoque" onChange={event => mudar("acao", event.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="auditoria-resultado">Resultado</Label>
          <select id="auditoria-resultado" className={campo} value={rascunho.resultado} onChange={event => mudar("resultado", event.target.value)}>
            <option value="">Todos os resultados</option>
            <option value="sucesso">Concluída</option>
            <option value="falha">Falha de servidor</option>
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
        {erroPeriodo && <p role="alert" className="text-sm text-red-300 sm:col-span-2 xl:col-span-3">A data final deve ser igual ou posterior à inicial.</p>}
        <div className="flex flex-wrap gap-2 sm:col-span-2 xl:col-span-3">
          <Button type="submit" className="gap-2 text-background"><Filter className="h-4 w-4" aria-hidden="true" /> Aplicar filtros</Button>
          <Button type="button" variant="outline" onClick={() => {
            setRascunho(filtrosIniciais);
            setFiltros(filtrosIniciais);
            setCursores([null]);
            setErroPeriodo(false);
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
                <TableHead scope="col">Data e hora</TableHead>
                <TableHead scope="col">Responsável</TableHead>
                <TableHead scope="col">Ação</TableHead>
                <TableHead scope="col">Módulo</TableHead>
                <TableHead scope="col">Registro</TableHead>
                <TableHead scope="col">Resultado</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {eventos.map(evento => (
                <TableRow key={evento.id_auditoria}>
                  <TableCell className="whitespace-nowrap tabular-nums">{dataBrasilia.format(new Date(evento.data_hora))}</TableCell>
                  <TableCell>
                    <span className="block font-medium">
                      {evento.nome_usuario ?? (evento.id_usuario !== null ? `Usuário #${evento.id_usuario}` : evento.perfil_usuario ?? "Sistema")}
                    </span>
                    {evento.id_usuario !== null && <span className="block text-xs text-muted-foreground">{evento.perfil_usuario ?? "Perfil indisponível"}</span>}
                  </TableCell>
                  <TableCell className="min-w-40">
                    <span className="font-medium">{evento.acao}</span>
                    {evento.detalhes?.justificativa && (
                      <details className="mt-1 max-w-sm text-sm text-muted-foreground">
                        <summary className="cursor-pointer text-primary">Ver justificativa</summary>
                        {evento.detalhes.status_anterior && evento.detalhes.status_atual && (
                          <p className="mt-2">{statusPacote[evento.detalhes.status_anterior] ?? evento.detalhes.status_anterior} → {statusPacote[evento.detalhes.status_atual] ?? evento.detalhes.status_atual}</p>
                        )}
                        <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{evento.detalhes.justificativa}</p>
                      </details>
                    )}
                  </TableCell>
                  <TableCell>{evento.modulo}</TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{evento.entidade ?? "—"}{evento.id_registro ? ` #${evento.id_registro}` : ""}</TableCell>
                  <TableCell className={`tabular-nums ${evento.status_http >= 500 ? "text-red-300" : ""}`}>{evento.status_http}</TableCell>
                </TableRow>
              ))}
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
