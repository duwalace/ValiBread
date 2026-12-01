import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Activity, Radio, RefreshCw, ShieldAlert, UsersRound } from "lucide-react";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

interface Supervisao {
  fim: string;
  limite_offline_segundos: number;
  totais: {
    gerentes_ativos: number;
    gerentes_ativos_com_eventos: number;
    operacoes_criticas: number;
    falhas_registradas: number;
    leitores_ativos_sem_sinal: number;
  };
  gerentes: {
    id_usuario: number; nome: string | null; gerente_ativo: boolean; eventos: number; ultima_atividade: string | null;
  }[];
  operacoes_criticas: {
    id_auditoria: number; id_usuario: number | null; perfil_usuario: string | null; nome_usuario: string | null;
    acao: string; modulo: string; entidade: string | null; id_registro: string | null; data_hora: string;
  }[];
  falhas_por_operacao: { modulo: string; acao: string; total: number; ultima: string }[];
  leitores: {
    id_leitor: number; codigo_equipamento: string; localizacao: string | null; status: string;
    ultimo_sinal_em: string | null; online: boolean;
  }[];
}

const dataHora = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });
const numero = new Intl.NumberFormat("pt-BR");
const formatarData = (data: string | null) => data ? dataHora.format(new Date(data)) : "—";
const auditoria = (filtros: Record<string, string>) => "/admin/auditoria?" + new URLSearchParams(filtros).toString();
const vazio = "px-6 pb-6 text-sm text-muted-foreground";
const link = "rounded-sm text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const estadosLeitor: Record<string, string> = { INATIVO: "Inativo", MANUTENÇÃO: "Em manutenção", MANUTENCAO: "Em manutenção" };

export function SupervisaoPage() {
  const [dias, setDias] = useState("7");
  const { data, isPending, isError, isFetching, refetch } = useQuery({
    queryKey: ["auditoria", "supervisao", dias],
    queryFn: async ({ signal }) => (await api.get<Supervisao>("/api/auditoria/supervisao", { params: { dias }, signal })).data,
    refetchInterval: 30_000,
    retry: 1,
  });
  const indicadores = data ? [
    { titulo: "Gerentes com atividade", valor: data.totais.gerentes_ativos_com_eventos, descricao: `De ${numero.format(data.totais.gerentes_ativos)} gerentes ativos`, Icone: UsersRound, cor: "text-primary" },
    { titulo: "Operações críticas", valor: data.totais.operacoes_criticas, descricao: "Exclusões, retornos e ações em contas", Icone: ShieldAlert, cor: "text-amber-300" },
    { titulo: "Falhas registradas", valor: data.totais.falhas_registradas, descricao: "Respostas 5xx nas rotas auditadas", Icone: Activity, cor: "text-red-300" },
    { titulo: "Leitores ativos sem sinal", valor: data.totais.leitores_ativos_sem_sinal, descricao: `Limite de ${data.limite_offline_segundos} s desde o último sinal`, Icone: Radio, cor: "text-teal-300" },
  ] : [];

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-5">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">Supervisão administrativa</h2>
          <p className="mt-1 text-sm text-muted-foreground">Acompanhe a atividade dos gerentes, as operações críticas e o sinal dos leitores RFID.</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-2">
            <Label htmlFor="supervisao-periodo">Período da auditoria</Label>
            <select id="supervisao-periodo" value={dias} onChange={e => setDias(e.target.value)}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {[7, 30, 90].map(dia => <option key={dia} value={dia}>Últimos {dia} dias</option>)}
            </select>
          </div>
          <Button variant="outline" onClick={() => void refetch()} disabled={isFetching} className="gap-2">
            <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} aria-hidden="true" /> Atualizar
          </Button>
        </div>
      </header>

      {isPending && <p role="status" className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">Carregando os indicadores…</p>}
      {isError && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm">
        <p>{data ? "A última atualização falhou. A consulta anterior permanece na tela." : "Não foi possível carregar a supervisão."}</p>
        <Button size="sm" variant="outline" disabled={isFetching} onClick={() => void refetch()}>Tentar novamente</Button>
      </div>}
      {data && (
        <>
          <p className="text-sm text-muted-foreground">Atualizado em {formatarData(data.fim)}</p>
          <section aria-label="Indicadores de supervisão" className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 2xl:grid-cols-4">
            {indicadores.map(({ titulo, valor, descricao, Icone, cor }) => (
              <Card key={titulo}>
                <CardContent className="p-4 sm:p-5">
                  <h3 className="flex items-center gap-2 text-sm font-medium"><Icone aria-hidden="true" className={`h-4 w-4 shrink-0 ${cor}`} />{titulo}</h3>
                  <p className="mt-2 text-3xl font-semibold tabular-nums">{numero.format(valor)}</p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{descricao}</p>
                </CardContent>
              </Card>
            ))}
          </section>

          <div className="grid min-w-0 grid-cols-1 gap-4 2xl:grid-cols-2">
            <Card className="min-w-0">
              <CardHeader>
                <CardTitle className="text-base">Atividade dos gerentes</CardTitle>
                <CardDescription>Operações concluídas com o perfil Gerente na data do evento.</CardDescription>
              </CardHeader>
              {!data.gerentes.length ? <p className={vazio}>Nenhum gerente ativo ou com atividade registrada no período.</p> : (
                <Table>
                  <TableHeader><TableRow><TableHead scope="col">Responsável</TableHead><TableHead scope="col">Eventos</TableHead><TableHead scope="col">Última atividade</TableHead><TableHead scope="col"><span className="sr-only">Auditoria</span></TableHead></TableRow></TableHeader>
                  <TableBody>
                    {data.gerentes.map(gerente => (
                      <TableRow key={gerente.id_usuario}>
                        <TableCell><span className="block font-medium">{gerente.nome ?? `Usuário #${gerente.id_usuario}`}</span>
                          {!gerente.gerente_ativo && <span className="text-xs text-muted-foreground">Sem perfil Gerente ativo</span>}
                        </TableCell>
                        <TableCell className="tabular-nums">{numero.format(gerente.eventos)}</TableCell>
                        <TableCell className="whitespace-nowrap">{formatarData(gerente.ultima_atividade)}</TableCell>
                        <TableCell><Link className={link} to={auditoria({ perfil: "Gerente", id_usuario: String(gerente.id_usuario), resultado: "sucesso" })}>Ver auditoria</Link></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Card>

            <Card className="min-w-0">
              <CardHeader>
                <CardTitle className="text-base">Leitores RFID</CardTitle>
                <CardDescription>Última comunicação de cada equipamento cadastrado.</CardDescription>
              </CardHeader>
              {!data.leitores.length ? <p className={vazio}>Nenhum leitor RFID cadastrado.</p> : (
                <ul className="divide-y border-t">
                  {data.leitores.map(leitor => (
                    <li key={leitor.id_leitor} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3 text-sm sm:px-6">
                      <div className="min-w-0">
                        <p className="font-medium [overflow-wrap:anywhere]">{leitor.codigo_equipamento}</p>
                        {leitor.localizacao && <p className="text-muted-foreground [overflow-wrap:anywhere]">{leitor.localizacao}</p>}
                      </div>
                      <div className="text-xs sm:text-right">
                        {leitor.status !== "ATIVO"
                          ? <p className="font-medium text-muted-foreground">{estadosLeitor[leitor.status] ?? leitor.status}</p>
                          : <p className={leitor.online ? "font-medium text-emerald-300" : "font-medium text-amber-300"}>{leitor.online ? "Sinal recente" : "Sem sinal recente"}</p>}
                        <p className="mt-1 text-muted-foreground">{leitor.ultimo_sinal_em ? formatarData(leitor.ultimo_sinal_em) : "Nenhum sinal registrado"}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <div className="grid min-w-0 grid-cols-1 gap-4 2xl:grid-cols-2">
            <Card className="min-w-0">
              <CardHeader>
                <CardTitle className="text-base">Operações críticas recentes</CardTitle>
                <CardDescription>Até 12 exclusões, retornos ao estoque e ações em contas.</CardDescription>
              </CardHeader>
              {!data.operacoes_criticas.length ? <p className={vazio}>Nenhuma operação crítica registrada no período.</p> : (
                <ul className="divide-y border-t">
                  {data.operacoes_criticas.map(evento => (
                    <li key={evento.id_auditoria} className="flex flex-wrap justify-between gap-2 px-4 py-3 text-sm sm:px-6">
                      <div className="min-w-0">
                        <p className="font-medium">{evento.acao}</p>
                        <p className="text-muted-foreground [overflow-wrap:anywhere]">
                          {evento.nome_usuario ?? (evento.id_usuario !== null ? `Usuário #${evento.id_usuario}` : evento.perfil_usuario ?? "Sistema")}
                          {evento.id_registro && ` · ${evento.entidade ?? "registro"} #${evento.id_registro}`}
                        </p>
                      </div>
                      <span className="whitespace-nowrap text-xs text-muted-foreground">{formatarData(evento.data_hora)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <CardContent className="p-4 sm:px-6"><Link className={link} to="/admin/auditoria">Abrir auditoria completa</Link></CardContent>
            </Card>

            <Card className="min-w-0">
              <CardHeader>
                <CardTitle className="text-base">Falhas por operação</CardTitle>
                <CardDescription>Até 12 operações com mais falhas de servidor no período.</CardDescription>
              </CardHeader>
              {!data.falhas_por_operacao.length ? <p className={vazio}>Nenhuma falha de servidor registrada nas rotas auditadas neste período.</p> : (
                <ul className="divide-y border-t">
                  {data.falhas_por_operacao.map(falha => (
                    <li key={JSON.stringify([falha.modulo, falha.acao])} className="flex flex-wrap justify-between gap-2 px-4 py-3 text-sm sm:px-6">
                      <div className="min-w-0">
                        <p className="font-medium">{falha.acao}</p>
                        <p className="text-xs text-muted-foreground">{falha.modulo} · Última em {formatarData(falha.ultima)}</p>
                      </div>
                      <Link className={link} to={auditoria({ modulo: falha.modulo, acao: falha.acao, resultado: "falha" })}>
                        {numero.format(falha.total)} {falha.total === 1 ? "falha" : "falhas"}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
