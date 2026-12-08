import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { RoleBasedRender } from "@/components/RoleBasedRender";
import {
  LayoutDashboard, Menu, House, ChevronDown, UserRound, KeyRound,
  LogOut, ChevronRight, ExternalLink, Bell,
} from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AdminNotificationsPopover } from "./AdminNotificationsPopover";

type NavbarVariant = "admin" | "global";

interface AppNavbarProps {
  variant: NavbarVariant;
  menuOpen?: boolean;
  onMenuToggle?: () => void;
  totalAlertas?: number;
}

const routeLabels: Record<string, string> = {
  "/admin": "Dashboard",
  "/admin/estoque": "Gestão de Estoque",
  "/admin/cadastro-rfid": "Cadastro RFID",
  "/admin/etiquetas": "Gestão de Etiquetas RFID",
  "/admin/usuarios": "Gestão de Usuários",
  "/admin/auditoria": "Auditoria do Sistema",
  "/admin/supervisao": "Supervisão administrativa",
  "/admin/alertas": "Alertas",
  "/admin/documentos": "Documentos",
  "/admin/settings": "Configurações",
  "/": "Dashboard global",
};

function getInitials(name?: string) {
  const parts = (name ?? "Usuário").trim().split(/\s+/).filter(Boolean);
  if (parts.length > 1) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  return (parts[0] ?? "U").slice(0, 2).toUpperCase();
}

function roleLabel(role: string | null | undefined) {
  if (role === "Admin") return "Administrador";
  if (role === "Gerente") return "Gerente";
  if (role === "Operador") return "Operador";
  return "Usuário";
}

export function AppNavbar({ variant, menuOpen = false, onMenuToggle, totalAlertas }: AppNavbarProps) {
  const { user, role, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const isGlobal = variant === "global";
  const title = isGlobal ? "Dashboard global" : routeLabels[location.pathname] ?? "Administração";
  const initials = getInitials(user?.name);

  const handleLogout = () => {
    logout();
    navigate("/login", { replace: true });
  };

  return (
    <header className="sticky top-0 z-40 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-border bg-background/95 px-3 backdrop-blur supports-[backdrop-filter]:bg-background/85 sm:px-4 md:px-8">
      <div className="flex min-w-0 items-center gap-2 sm:gap-3">
        {!isGlobal && <button type="button" aria-label={menuOpen ? "Fechar menu lateral" : "Abrir menu lateral"} aria-expanded={menuOpen} onClick={onMenuToggle} className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary md:hidden"><Menu className="h-5 w-5" /></button>}
        <nav aria-label="Caminho da página" className="min-w-0">
          <ol className="flex min-w-0 items-center gap-1.5 text-sm">
            {!isGlobal && <li><Link to="/admin" className="hidden text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:underline sm:inline">Administração</Link></li>}
            {!isGlobal && <li className="hidden text-muted-foreground sm:list-item"><ChevronRight aria-hidden="true" className="h-3.5 w-3.5" /></li>}
            <li><span aria-current="page" className="truncate font-semibold text-foreground">{title}</span></li>
          </ol>
        </nav>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
        {isGlobal ? (
          <>
            <RoleBasedRender allowedRoles={["Admin", "Gerente"]}>
              <Link to="/admin" className="inline-flex h-9 items-center gap-2 rounded-md border border-border px-2.5 text-sm font-medium text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:px-3" aria-label="Abrir painel administrativo" title="Abrir painel administrativo"><LayoutDashboard className="h-4 w-4" /><span className="hidden sm:inline">Painel administrativo</span><ExternalLink className="hidden h-3.5 w-3.5 opacity-60 sm:block" /></Link>
            </RoleBasedRender>
            <RoleBasedRender allowedRoles={["Operador"]}>
              <Link to="/admin/cadastro-rfid" className="inline-flex h-9 items-center gap-2 rounded-md border border-border px-2.5 text-sm font-medium text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:px-3" aria-label="Abrir área operacional" title="Abrir área operacional"><LayoutDashboard className="h-4 w-4" /><span className="hidden sm:inline">Área operacional</span><ExternalLink className="hidden h-3.5 w-3.5 opacity-60 sm:block" /></Link>
            </RoleBasedRender>
          </>
        ) : (
          <RoleBasedRender allowedRoles={["Admin", "Gerente", "Operador"]}>
            <Link to="/" className="hidden h-9 items-center gap-2 rounded-md border border-border px-3 text-sm font-medium text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:inline-flex" aria-label="Ver dashboard global" title="Ver dashboard global"><House className="h-4 w-4" /><span>Ver dashboard global</span><ExternalLink className="h-3.5 w-3.5 opacity-60" /></Link>
          </RoleBasedRender>
        )}

        {/* O Operador não tem a página de Alertas: no dashboard global ele usa a lista do sino. */}
        {isGlobal && role !== "Operador" ? (
          <Link to="/admin/alertas" aria-label={totalAlertas ? `Ver alertas (${totalAlertas} no momento)` : "Ver alertas"} title="Ver alertas"
            className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
            <Bell className="h-5 w-5" aria-hidden="true" />
            {!!totalAlertas && <span aria-hidden="true" className="absolute right-0 top-0 rounded-full bg-primary px-1 text-[11px] font-semibold text-background">{Math.min(totalAlertas, 99)}{totalAlertas > 99 ? "+" : ""}</span>}
          </Link>
        ) : <AdminNotificationsPopover />}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label={`Abrir menu do usuário ${user?.name ?? ""}`} aria-haspopup="menu" className="group inline-flex min-w-0 items-center gap-2 rounded-lg px-1.5 py-1.5 text-left transition-colors duration-150 hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:gap-2.5 sm:px-2">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#59636F] text-sm font-bold tracking-wide text-white ring-1 ring-white/20">
                {user?.avatarUrl ? <img src={user.avatarUrl} alt="" className="h-full w-full object-cover" /> : initials}
              </span>
              <span className="hidden min-w-0 flex-col sm:flex"><span className="max-w-36 truncate text-sm font-semibold leading-5 text-foreground">{user?.name ?? "Usuário"}</span><span className="text-[13px] leading-4 text-[#B0B0B8]">{roleLabel(role)}</span></span>
              <ChevronDown className="hidden h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180 motion-reduce:transition-none sm:block" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={10} collisionPadding={12} className="w-[min(288px,calc(100vw-24px))] rounded-xl border-border bg-popover p-1.5 shadow-2xl">
            <DropdownMenuLabel className="px-3 py-3 font-normal">
              <p className="truncate text-sm font-semibold text-foreground">{user?.name ?? "Usuário"}</p>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">{user?.email || "E-mail não informado"}</p>
              <span className="mt-2 inline-flex rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">{roleLabel(role)}</span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator className="bg-border" />
            <DropdownMenuItem asChild className="cursor-pointer gap-2 rounded-md px-3 py-2.5 focus:bg-secondary"><Link to="/admin/settings?secao=perfil"><UserRound className="h-4 w-4 text-muted-foreground" />Meu perfil</Link></DropdownMenuItem>
            <DropdownMenuItem asChild className="cursor-pointer gap-2 rounded-md px-3 py-2.5 focus:bg-secondary"><Link to="/admin/settings"><House className="h-4 w-4 text-muted-foreground" />Configurações</Link></DropdownMenuItem>
            <DropdownMenuItem asChild className="cursor-pointer gap-2 rounded-md px-3 py-2.5 focus:bg-secondary"><Link to="/admin/settings?alterarSenha=1"><KeyRound className="h-4 w-4 text-muted-foreground" />Alterar senha</Link></DropdownMenuItem>
            <DropdownMenuSeparator className="bg-border" />
            <DropdownMenuItem onSelect={handleLogout} className="cursor-pointer gap-2 rounded-md px-3 py-2.5 text-red-400 focus:bg-red-500/10 focus:text-red-300"><LogOut className="h-4 w-4" />Sair</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
