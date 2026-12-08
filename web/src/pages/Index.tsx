import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertCircle, Boxes, Loader2, MessageCircle, RefreshCw } from "lucide-react";
import { AppNavbar } from "@/components/layout/AppNavbar";
import FiltersSection from "@/components/dashboard/FiltersSection";
import StockOverviewCard from "@/components/dashboard/StockOverviewCard";
import ExpiryAlertCard from "@/components/dashboard/ExpiryAlertCard";
import MovementReportCard from "@/components/dashboard/MovementReportCard";
import InventoryTableCard from "@/components/dashboard/InventoryTableCard";
import CustomReportsCard from "@/components/dashboard/CustomReportsCard";
import { DashboardProvider, useDashboardContext } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import { useDashboard } from "@/hooks/useDashboard";
import { Button } from "@/components/ui/button";
import { ChatbotWindow } from "@/components/chat/ChatbotWindow";
import { acordarAssistente } from "@/lib/assistente";
import { ExpiryPopup } from "@/components/dashboard/ExpiryPopup";
import { useExpiryAlerts } from "@/hooks/useExpiryAlerts";

const formatarAtualizacao = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo",
});

function PainelEstoque() {
  const navigate = useNavigate();
  const { role } = useAuth();
  // A página de Alertas continua só para Administrador e Gerente.
  const gestao = role === "Admin" || role === "Gerente";
  const { filtros } = useDashboardContext();
  const { data, isPending, isError, isFetching, refetch } = useDashboard(filtros);
  const [isChatOpen, setIsChatOpen] = useState(false);
  // Contador do sino e popup usam os alertas calculados na hora (mesma regra dos cards).
  const { alertas, resumo, total: totalAlertas, showPopup, closePopup } = useExpiryAlerts();
  // Começa a acordar o assistente enquanto o painel carrega, para o chat abrir mais rápido.
  useEffect(() => acordarAssistente(), []);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <a href="#painel-estoque" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded-md focus:bg-card focus:p-3">Ir para o conteúdo</a>
      <AppNavbar variant="global" totalAlertas={totalAlertas} />

      <main id="painel-estoque" className="mx-auto max-w-[1500px] space-y-6 px-4 pb-24 pt-8 sm:px-8 sm:pt-10">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6">
          <div>
            <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-primary">
              <Boxes className="h-4 w-4" aria-hidden="true" /> ValiBread
            </p>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Visão geral do estoque</h1>
            <p className="mt-2 text-base text-muted-foreground">Acompanhe inventário, vencimentos e movimentações.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {data && <span className="text-sm text-muted-foreground">Atualizado em {formatarAtualizacao.format(new Date(data.geradoEm))}</span>}
            <Button type="button" variant="outline" onClick={() => void refetch()} disabled={isFetching} className="gap-2">
              <RefreshCw className={isFetching ? "h-4 w-4 animate-spin" : "h-4 w-4"} aria-hidden="true" />
              Atualizar
            </Button>
          </div>
        </header>

        <FiltersSection />
        {isPending && (
          <div className="flex min-h-44 items-center justify-center gap-3 rounded-xl border bg-card text-sm text-muted-foreground" role="status">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Carregando o estoque…
          </div>
        )}
        {isError && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm" role="alert">
            <AlertCircle className="h-5 w-5 text-red-400" aria-hidden="true" />
            {data ? "A atualização falhou. Você está vendo a última consulta." : "Não foi possível carregar o estoque."}
            <Button type="button" variant="outline" size="sm" onClick={() => void refetch()} disabled={isFetching}>Tentar novamente</Button>
          </div>
        )}
        {data && (
          <>
            <StockOverviewCard data={data} />
            <div className="grid gap-5 lg:grid-cols-2">
              <ExpiryAlertCard proximos={data.alertaValidade} vencidos={data.itensVencidos} />
              <MovementReportCard semanas={data.movimentacaoMes} filtrado={Object.keys(filtros).length > 0} />
            </div>
          </>
        )}
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
          {data && <InventoryTableCard key={JSON.stringify(filtros)} itens={data.inventarioAtivoFEFO} />}
          <CustomReportsCard />
        </div>
      </main>

      <footer className="border-t border-border py-5 text-center text-sm text-muted-foreground">
        ValiBread · 3 Irmãos Indústria e Comércio de Pães
      </footer>

      <Button
        id="btn-chat-fab"
        type="button"
        aria-label={isChatOpen ? "Fechar assistente de estoque" : "Abrir assistente de estoque"}
        aria-expanded={isChatOpen}
        onClick={() => setIsChatOpen(aberto => !aberto)}
        className="fixed bottom-4 right-4 z-50 h-12 gap-2 rounded-full px-4 text-background shadow-lg sm:bottom-6 sm:right-6"
      >
        <MessageCircle className="h-5 w-5" aria-hidden="true" />
        <span className="sr-only sm:not-sr-only">Assistente</span>
      </Button>
      <ChatbotWindow isOpen={isChatOpen} onClose={() => setIsChatOpen(false)} />
      <ExpiryPopup isOpen={showPopup} onClose={closePopup} alertas={alertas} resumo={resumo} onOpenNotifications={gestao ? () => navigate("/admin/alertas") : undefined} />
    </div>
  );
}

export default function Index() {
  const { user, role } = useAuth();
  // Dashboard global: os três perfis veem o estoque.
  if (role === "Admin" || role === "Gerente" || role === "Operador") {
    return <DashboardProvider key={user?.id}><PainelEstoque /></DashboardProvider>;
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-5">
      <section className="w-full max-w-lg rounded-2xl border bg-card p-7 sm:p-10">
        <p className="mb-4 flex items-center gap-2 text-sm font-semibold text-primary"><Boxes className="h-5 w-5" aria-hidden="true" /> ValiBread</p>
        <h1 className="text-3xl font-semibold tracking-tight">Gestão de estoque RFID</h1>
        <p className="mt-3 text-base leading-relaxed text-muted-foreground">Entre com sua conta para acessar o estoque, acompanhar vencimentos e consultar relatórios.</p>
        <Button asChild className="mt-6 text-background"><Link to="/login" state={{ voltarAoPainel: true }}>Entrar no ValiBread</Link></Button>
      </section>
    </main>
  );
}
