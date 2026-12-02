import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes, Navigate } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "./contexts/AuthContext";

// Entrada e autenticação
import Index from "./pages/Index.tsx";
import Login from "./pages/Login.tsx";
import Cadastro from "./pages/Cadastro.tsx";
import NotFound from "./pages/NotFound.tsx";

// Admin Pages & Layout
import { AdminLayout } from "./components/layout/AdminLayout";
import { DashboardPage } from "./pages/admin/DashboardPage";
import { InventoryPage } from "./pages/admin/InventoryPage";
import { UsersPage } from "./pages/admin/UsersPage";
import { DocumentosPage } from "./pages/admin/DocumentosPage";
import { SettingsPage } from "./pages/admin/SettingsPage";
import { CadastroEtiquetaPage } from "./pages/admin/CadastroEtiquetaPage";
import { LotesPage } from "./pages/admin/LotesPage";
import { EtiquetasRfidPage } from "./pages/admin/EtiquetasRfidPage";
import { AuditoriaPage } from "./pages/admin/AuditoriaPage";
import { SupervisaoPage } from "./pages/admin/SupervisaoPage";
import { AlertasPage } from "./pages/admin/AlertasPage";
import { LeitoresRfidPage } from "./pages/admin/LeitoresRfidPage";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { useAuth } from "./contexts/AuthContext";

function AdminIndexRoute() {
  const { role } = useAuth();

  if (role === "Operador") {
    return <Navigate to="/admin/cadastro-rfid" replace />;
  }

  return (
    <ProtectedRoute allowedRoles={["Admin", "Gerente"]}>
      <DashboardPage />
    </ProtectedRoute>
  );
}

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Index />} />
            <Route path="/login" element={<Login />} />
            <Route path="/cadastro" element={<Cadastro />} />
            
            {/* Admin Routes */}
            <Route path="/admin" element={<ProtectedRoute allowedRoles={["Admin", "Gerente", "Operador"]}><AdminLayout /></ProtectedRoute>}>
              <Route index element={<AdminIndexRoute />} />
              <Route path="estoque" element={<InventoryPage />} />
              <Route path="cadastro-rfid" element={<CadastroEtiquetaPage />} />
              <Route path="lotes" element={<ProtectedRoute allowedRoles={["Admin", "Gerente"]}><LotesPage /></ProtectedRoute>} />
              <Route path="etiquetas" element={<ProtectedRoute allowedRoles={["Admin", "Gerente"]}><EtiquetasRfidPage /></ProtectedRoute>} />
              <Route path="usuarios" element={<ProtectedRoute allowedRoles={["Admin"]}><UsersPage /></ProtectedRoute>} />
              <Route path="leitores" element={<ProtectedRoute allowedRoles={["Admin", "Gerente"]}><LeitoresRfidPage /></ProtectedRoute>} />
              <Route path="auditoria" element={<ProtectedRoute allowedRoles={["Admin", "Gerente"]}><AuditoriaPage /></ProtectedRoute>} />
              <Route path="supervisao" element={<ProtectedRoute allowedRoles={["Admin"]}><SupervisaoPage /></ProtectedRoute>} />
              <Route path="alertas" element={<ProtectedRoute allowedRoles={["Admin", "Gerente"]}><AlertasPage /></ProtectedRoute>} />
              <Route path="documentos" element={<ProtectedRoute allowedRoles={["Admin", "Gerente"]}><DocumentosPage /></ProtectedRoute>} />
              <Route path="settings" element={<SettingsPage />} />
            </Route>

            {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </BrowserRouter>
      </TooltipProvider>
    </AuthProvider>
  </QueryClientProvider>
);

export default App;
