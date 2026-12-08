import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { useAuth } from "@/contexts/AuthContext";
import { useDashboard } from "@/hooks/useDashboard";
import { acordarAssistente } from "@/lib/assistente";
import Index from "./Index";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/hooks/useDashboard", () => ({ useDashboard: vi.fn() }));
vi.mock("@/hooks/useExpiryAlerts", () => ({
  useExpiryAlerts: () => ({ alertas: [], resumo: undefined, total: 0, showPopup: false, closePopup: vi.fn() }),
}));
vi.mock("@/contexts/DashboardContext", () => ({
  DashboardProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useDashboardContext: () => ({ filtros: {} }),
}));
vi.mock("@/lib/assistente", () => ({ acordarAssistente: vi.fn() }));
vi.mock("@/components/layout/AdminNotificationsPopover", () => ({ AdminNotificationsPopover: () => <span>sino do operador</span> }));
vi.mock("@/components/dashboard/FiltersSection", () => ({ default: () => null }));
vi.mock("@/components/dashboard/StockOverviewCard", () => ({ default: () => <p>visão geral</p> }));
vi.mock("@/components/dashboard/ExpiryAlertCard", () => ({ default: () => null }));
vi.mock("@/components/dashboard/MovementReportCard", () => ({ default: () => null }));
vi.mock("@/components/dashboard/InventoryTableCard", () => ({ default: () => <p>tabela do inventário</p> }));
vi.mock("@/components/dashboard/CustomReportsCard", () => ({ default: () => <p>relatórios personalizados</p> }));
vi.mock("@/components/chat/ChatbotWindow", () => ({ ChatbotWindow: () => null }));

const autenticar = (role: "Admin" | "Gerente" | "Operador") =>
  vi.mocked(useAuth).mockReturnValue({ user: { id: "5", name: "Ana", role }, role, logout: vi.fn() } as never);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useDashboard).mockReturnValue({
    data: { geradoEm: "2026-12-08T16:00:00.000Z", inventarioAtivoFEFO: [] },
    isPending: false, isError: false, isFetching: false, refetch: vi.fn(),
  } as never);
});

const renderizar = () => render(<MemoryRouter><Index /></MemoryRouter>);

it("o Operador vê o dashboard global com relatórios e assistente, sem a página de Alertas", () => {
  autenticar("Operador");
  renderizar();

  expect(screen.getByRole("heading", { name: "Visão geral do estoque" })).toBeInTheDocument();
  expect(screen.getByText("visão geral")).toBeInTheDocument();
  expect(screen.getByText("tabela do inventário")).toBeInTheDocument();
  expect(screen.getByText("relatórios personalizados")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Abrir assistente de estoque" })).toBeInTheDocument();
  expect(acordarAssistente).toHaveBeenCalled();
  expect(screen.getByRole("link", { name: "Abrir área operacional" })).toHaveAttribute("href", "/admin/cadastro-rfid");
  expect(screen.getByText("sino do operador")).toBeInTheDocument();

  expect(screen.queryByRole("link", { name: "Abrir painel administrativo" })).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: /Ver alertas/ })).not.toBeInTheDocument();
});

it.each(["Admin", "Gerente"] as const)("o %s continua com relatórios, assistente e alertas", role => {
  autenticar(role);
  renderizar();

  expect(screen.getByRole("heading", { name: "Visão geral do estoque" })).toBeInTheDocument();
  expect(screen.getByText("relatórios personalizados")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Abrir assistente de estoque" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Abrir painel administrativo" })).toHaveAttribute("href", "/admin");
  expect(screen.getByRole("link", { name: /Ver alertas/ })).toHaveAttribute("href", "/admin/alertas");
  expect(screen.queryByRole("link", { name: "Abrir área operacional" })).not.toBeInTheDocument();
  expect(acordarAssistente).toHaveBeenCalled();
});
