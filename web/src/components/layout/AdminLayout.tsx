import { useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { RoleBasedRender } from "@/components/RoleBasedRender";
import { AppNavbar } from "./AppNavbar";
import {
  LayoutDashboard, Bell, Package, Warehouse, Users, FileText, Settings, ScanLine, Tags, Activity, ShieldCheck, Radio, X,
} from "lucide-react";

export function AdminLayout() {
  const { role } = useAuth();
  const location = useLocation();
  const [menuAberto, setMenuAberto] = useState(false);
  const isActive = (path: string) => location.pathname === path;

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background font-sans text-foreground supports-[height:100dvh]:h-dvh">
      {menuAberto && <button type="button" aria-label="Fechar menu" onClick={() => setMenuAberto(false)} className="fixed inset-0 z-40 bg-black/60 md:hidden" />}
      <aside onClick={(event) => { if ((event.target as HTMLElement).closest("a")) setMenuAberto(false); }} className={`fixed inset-y-0 left-0 z-50 flex w-64 min-h-0 shrink-0 flex-col border-r border-border bg-background transition-transform duration-200 motion-reduce:transition-none md:static md:z-auto md:translate-x-0 ${menuAberto ? "translate-x-0" : "-translate-x-full md:translate-x-0"}`}>
        <div className="flex h-16 shrink-0 items-center border-b border-border px-6">
          <Link to={role === "Operador" ? "/admin/cadastro-rfid" : "/admin"} aria-label="ValiBread — início do painel" title="Início do painel" onClick={() => setMenuAberto(false)} className="rounded-sm text-lg font-bold tracking-tight text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background">ValiBread</Link>
          <button type="button" aria-label="Fechar menu" onClick={() => setMenuAberto(false)} className="ml-auto rounded-md p-2 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary md:hidden"><X className="h-5 w-5" /></button>
        </div>

        <nav aria-label="Navegação principal" className="min-h-0 flex-1 space-y-1 overflow-y-auto px-4 py-6">
          <RoleBasedRender allowedRoles={["Admin", "Gerente"]}>
            <Link to="/admin" aria-current={isActive("/admin") ? "page" : undefined} className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${isActive("/admin") ? "bg-secondary font-medium text-secondary-foreground" : "text-muted-foreground hover:bg-secondary/50 hover:text-foreground"}`}><LayoutDashboard className="h-4 w-4" />Dashboard</Link>
            <Link to="/admin/alertas" aria-current={isActive("/admin/alertas") ? "page" : undefined} className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${isActive("/admin/alertas") ? "bg-secondary font-medium text-secondary-foreground" : "text-muted-foreground hover:bg-secondary/50 hover:text-foreground"}`}><Bell className="h-4 w-4" />Alertas</Link>
          </RoleBasedRender>
          <Link to="/admin/estoque" aria-current={isActive("/admin/estoque") ? "page" : undefined} className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${isActive("/admin/estoque") ? "bg-secondary font-medium text-secondary-foreground" : "text-muted-foreground hover:bg-secondary/50 hover:text-foreground"}`}><Package className="h-4 w-4" />{role === "Operador" ? "Consulta de Estoque" : "Gestão de Estoque"}</Link>
          <Link to="/admin/cadastro-rfid" aria-current={isActive("/admin/cadastro-rfid") ? "page" : undefined} className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${isActive("/admin/cadastro-rfid") ? "bg-secondary font-medium text-secondary-foreground" : "text-muted-foreground hover:bg-secondary/50 hover:text-foreground"}`}><ScanLine className="h-4 w-4" />Cadastro RFID</Link>
          <RoleBasedRender allowedRoles={["Admin", "Gerente"]}>
            <Link to="/admin/lotes" aria-current={isActive("/admin/lotes") ? "page" : undefined} className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${isActive("/admin/lotes") ? "bg-secondary font-medium text-secondary-foreground" : "text-muted-foreground hover:bg-secondary/50 hover:text-foreground"}`}><Warehouse className="h-4 w-4" />Gerenciamento de lotes</Link>
            <Link to="/admin/etiquetas" aria-current={isActive("/admin/etiquetas") ? "page" : undefined} className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${isActive("/admin/etiquetas") ? "bg-secondary font-medium text-secondary-foreground" : "text-muted-foreground hover:bg-secondary/50 hover:text-foreground"}`}><Tags className="h-4 w-4" />Gestão de Etiquetas RFID</Link>
            <Link to="/admin/leitores" aria-current={isActive("/admin/leitores") ? "page" : undefined} className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${isActive("/admin/leitores") ? "bg-secondary font-medium text-secondary-foreground" : "text-muted-foreground hover:bg-secondary/50 hover:text-foreground"}`}><Radio className="h-4 w-4" />Leitores RFID</Link>
            <Link to="/admin/auditoria" aria-current={isActive("/admin/auditoria") ? "page" : undefined} className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${isActive("/admin/auditoria") ? "bg-secondary font-medium text-secondary-foreground" : "text-muted-foreground hover:bg-secondary/50 hover:text-foreground"}`}><Activity className="h-4 w-4" />Auditoria do Sistema</Link>
          </RoleBasedRender>
          <RoleBasedRender allowedRoles={["Admin"]}>
            <Link to="/admin/supervisao" aria-current={isActive("/admin/supervisao") ? "page" : undefined} className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${isActive("/admin/supervisao") ? "bg-secondary font-medium text-secondary-foreground" : "text-muted-foreground hover:bg-secondary hover:text-foreground"}`}><ShieldCheck className="h-4 w-4 shrink-0" />Supervisão administrativa</Link>
            <Link to="/admin/usuarios" aria-current={isActive("/admin/usuarios") ? "page" : undefined} className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${isActive("/admin/usuarios") ? "bg-secondary font-medium text-secondary-foreground" : "text-muted-foreground hover:bg-secondary/50 hover:text-foreground"}`}><Users className="h-4 w-4" />Gestão de Usuários</Link>
          </RoleBasedRender>
          <RoleBasedRender allowedRoles={["Admin", "Gerente"]}>
            <Link to="/admin/documentos" aria-current={isActive("/admin/documentos") ? "page" : undefined} className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${isActive("/admin/documentos") ? "bg-secondary font-medium text-secondary-foreground" : "text-muted-foreground hover:bg-secondary/50 hover:text-foreground"}`}><FileText className="h-4 w-4" />Documentos</Link>
          </RoleBasedRender>
        </nav>

        <div className="shrink-0 border-t border-border p-4">
          <Link to="/admin/settings" aria-current={isActive("/admin/settings") ? "page" : undefined} className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${isActive("/admin/settings") ? "bg-secondary font-medium text-secondary-foreground" : "text-muted-foreground hover:bg-secondary/50 hover:text-foreground"}`}><Settings className="h-4 w-4" />Configurações</Link>
        </div>
      </aside>

      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        <AppNavbar variant="admin" menuOpen={menuAberto} onMenuToggle={() => setMenuAberto((open) => !open)} />
        <div className="min-h-0 flex-1 overflow-y-auto p-4 md:p-8"><Outlet /></div>
      </main>
    </div>
  );
}
