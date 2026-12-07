import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Bell, AlertTriangle, CalendarClock, Package, Radio, ScanLine, Clock, CheckCheck, Check, RefreshCw } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAuth } from "@/contexts/AuthContext";
import {
  chaveNotificacoes, fetchNotificacoes, lerIdsLidos, plural, salvarIdsLidos, tempoRelativo, type TipoNotificacao,
} from "@/lib/notificacoes";

const ESTILO: Record<TipoNotificacao, { icone: ReactNode; cor: string }> = {
  vencido: { icone: <AlertTriangle className="h-4 w-4" />, cor: "bg-red-500/10 text-red-400" },
  vencendo: { icone: <CalendarClock className="h-4 w-4" />, cor: "bg-orange-500/10 text-orange-400" },
  estoque: { icone: <Package className="h-4 w-4" />, cor: "bg-amber-500/10 text-amber-400" },
  leitor: { icone: <Radio className="h-4 w-4" />, cor: "bg-sky-500/10 text-sky-400" },
  cadastro: { icone: <ScanLine className="h-4 w-4" />, cor: "bg-emerald-500/10 text-emerald-400" },
};

export function AdminNotificationsPopover() {
  const { user, role } = useAuth();
  // A página de Alertas é da gestão; o operador vê só o sino.
  const podeVerAlertas = role === "Admin" || role === "Gerente";
  const navigate = useNavigate();
  const idUsuario = user?.id ?? "anonimo";
  const [aberto, setAberto] = useState(false);
  const [lidos, setLidos] = useState(() => lerIdsLidos(idUsuario));

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: chaveNotificacoes(idUsuario),
    queryFn: () => fetchNotificacoes(),
    refetchInterval: 60_000,
    enabled: !!user,
  });
  const itens = useMemo(() => data?.notificacoes ?? [], [data]);
  const idsAtuais = useMemo(() => itens.map((item) => item.id), [itens]);
  const naoLidas = itens.filter((item) => !lidos.has(item.id)).length;
  const ocultas = (data?.total ?? 0) - itens.length;
  const resumo = data?.resumo;
  const temValidade = !!resumo && (resumo.pacotes_vencidos > 0 || resumo.pacotes_a_vencer > 0);

  useEffect(() => setLidos(lerIdsLidos(idUsuario)), [idUsuario]);

  const marcarLidos = (ids: string[]) => {
    const novos = new Set(lidos);
    ids.forEach((id) => novos.add(id));
    setLidos(novos);
    salvarIdsLidos(idUsuario, novos, idsAtuais);
  };

  const abrir = (id: string, link: string) => {
    marcarLidos([id]);
    setAberto(false);
    navigate(link);
  };

  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={naoLidas ? `${naoLidas} notificações não lidas` : "Notificações"} className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" >
          <Bell className="h-5 w-5" />
          {naoLidas > 0 && <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-background bg-primary px-1 text-[11px] font-extrabold leading-none text-[#24170D] shadow-sm">{naoLidas > 9 ? "9+" : naoLidas}</span>}
          <span className="sr-only">{naoLidas} notificações não lidas</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={10} collisionPadding={12} className="flex max-h-[min(560px,var(--radix-popover-content-available-height))] w-[min(380px,calc(100vw-24px))] flex-col overflow-hidden rounded-xl border-border bg-popover p-0 shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3">
          <div><h3 className="text-sm font-semibold text-foreground">Notificações</h3><p className="mt-0.5 text-xs text-muted-foreground">{naoLidas} não lida(s)</p></div>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => refetch()} disabled={isFetching} aria-label="Atualizar notificações" title="Atualizar" className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"><RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} /></button>
            <button type="button" onClick={() => marcarLidos(idsAtuais)} disabled={!naoLidas} className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium text-primary transition-colors hover:bg-primary/10 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"><CheckCheck className="h-3.5 w-3.5" />Marcar todas como lidas</button>
          </div>
        </div>
        {temValidade && (
          // Mesmos números dos cards "A vencer" e "Vencidos" do dashboard (contados por pacote).
          <div className="flex shrink-0 flex-wrap gap-x-3 gap-y-1 border-b border-border bg-muted/20 px-4 py-2 text-[11px] text-muted-foreground">
            <span><strong className="text-red-400">{plural(resumo.pacotes_vencidos, "pacote vencido", "pacotes vencidos")}</strong> em {plural(resumo.lotes_vencidos, "lote", "lotes")}</span>
            <span><strong className="text-orange-400">{plural(resumo.pacotes_a_vencer, "pacote a vencer", "pacotes a vencer")}</strong> em {plural(resumo.lotes_a_vencer, "lote", "lotes")}</span>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-color:hsl(var(--border))_transparent] [scrollbar-width:thin]">
          {isLoading ? (
            <div className="flex min-h-40 items-center justify-center text-sm text-muted-foreground">Carregando…</div>
          ) : isError ? (
            <div className="flex min-h-40 flex-col items-center justify-center gap-2 px-6 text-center text-muted-foreground">
              <p className="text-sm">Não foi possível carregar as notificações.</p>
              <button type="button" onClick={() => refetch()} className="text-xs font-medium text-primary hover:underline">Tentar de novo</button>
            </div>
          ) : itens.length === 0 ? (
            <div className="flex min-h-40 flex-col items-center justify-center gap-2 text-muted-foreground"><Bell className="h-7 w-7 opacity-40" /><p className="text-sm">Nenhuma notificação</p><p className="text-xs">Estoque, validades e leitores sem pendências.</p></div>
          ) : (
            <div className="divide-y divide-border">
              {itens.map((item) => {
                const lida = lidos.has(item.id);
                const estilo = ESTILO[item.tipo] ?? ESTILO.estoque;
                return (
                  <div key={item.id} className={`flex gap-3 px-4 py-3 transition-colors hover:bg-secondary/40 ${lida ? "opacity-65" : ""}`}>
                    <div className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${estilo.cor}`}>{estilo.icone}</div>
                    <div className="min-w-0 flex-1">
                      <button type="button" onClick={() => abrir(item.id, item.link)} className="block w-full rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                        <div className="flex items-start justify-between gap-2"><p className="text-sm font-medium text-foreground">{item.titulo}</p>{!lida && <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="Não lida" />}</div>
                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.descricao}</p>
                      </button>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        {item.data ? <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"><Clock className="h-3 w-3" />{tempoRelativo(item.data)}</span> : <span />}
                        {!lida && <button type="button" onClick={() => marcarLidos([item.id])} className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"><Check className="h-3 w-3" />Marcar como lida</button>}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        {(ocultas > 0 || podeVerAlertas) && (
          <div className="shrink-0 border-t border-border bg-muted/20 px-4 py-2 text-center text-[11px] text-muted-foreground">
            {ocultas > 0 && <p>Mais {plural(ocultas, "notificação não mostrada", "notificações não mostradas")}.</p>}
            {podeVerAlertas && <button type="button" onClick={() => { setAberto(false); navigate("/admin/alertas"); }} className="mt-0.5 font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">Ver todos os alertas</button>}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
