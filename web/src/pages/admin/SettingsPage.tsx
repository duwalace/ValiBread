import React, { useState, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { Settings, UserCircle, KeyRound, ShieldCheck, Info } from "lucide-react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { changePassword } from "@/lib/adminService";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export function SettingsPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  
  const [email, setEmail] = useState("");
  const [isPasswordDialogOpen, setIsPasswordDialogOpen] = useState(false);
  const [senhaAtual, setSenhaAtual] = useState("");
  const [novaSenha, setNovaSenha] = useState("");
  const [confirmarNovaSenha, setConfirmarNovaSenha] = useState("");

  useEffect(() => {
    if (searchParams.get("alterarSenha") === "1") {
      setIsPasswordDialogOpen(true);
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("alterarSenha");
      setSearchParams(nextParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  // O e-mail é exibido a partir dos dados da sessão; não é uma preferência local.
  useEffect(() => {
    const rawUser = localStorage.getItem("usuario");
    if (!rawUser) return;

    try {
      const parsed = JSON.parse(rawUser);
      setEmail(typeof parsed.email === "string" ? parsed.email : "");
    } catch {
      setEmail("");
      toast.error("Não foi possível carregar os dados da conta.");
    }
  }, []);

  const passwordMutation = useMutation({
    mutationFn: async () => {
      if (!user?.id) throw new Error("Usuário não identificado.");
      if (novaSenha !== confirmarNovaSenha) throw new Error("As novas senhas não coincidem.");
      if (novaSenha.length < 6) throw new Error("A nova senha deve ter no mínimo 6 caracteres.");
      
      await changePassword({
        id: Number(user.id),
        senhaAtual,
        novaSenha
      });
    },
    onSuccess: () => {
      toast.success("Senha alterada com sucesso!");
      setIsPasswordDialogOpen(false);
      setSenhaAtual("");
      setNovaSenha("");
      setConfirmarNovaSenha("");
    },
    onError: (err: any) => {
      const msg = err.response?.data?.erro || err.message || "Erro ao alterar a senha.";
      toast.error(msg);
    }
  });

  const handleChangePassword = (e: React.FormEvent) => {
    e.preventDefault();
    passwordMutation.mutate();
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <Settings className="w-6 h-6 text-primary" />
          Configurações
        </h2>
        <p className="text-sm text-muted-foreground mt-1">
          Consulte seus dados de acesso e gerencie a segurança da sua conta.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        {/* Perfil do Usuário */}
        <Card className="border-border">
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <UserCircle className="w-5 h-5 text-emerald-500" />
              Perfil do Usuário
            </CardTitle>
            <CardDescription>Suas informações de acesso</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1">
              <Label className="text-muted-foreground">Nome Completo</Label>
              <div className="font-medium">{user?.name}</div>
            </div>
            <div className="space-y-1">
              <Label className="text-muted-foreground">E-mail</Label>
              <div className="font-medium">{email || "Não informado"}</div>
            </div>
            <div className="space-y-1">
              <Label className="text-muted-foreground">Perfil de acesso</Label>
              <div className="font-medium">
                {user?.role === "Admin" ? "Administrador" : user?.role === "Gerente" ? "Gerente" : user?.role === "Operador" ? "Operador" : "Não identificado"}
              </div>
            </div>
            <div className="pt-2">
              <span className="text-xs text-muted-foreground">
                Para trocar sua senha, utilize a seção Segurança da Conta.
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Segurança da conta */}
        <Card className="border-border">
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-sky-500" />
              Segurança da Conta
            </CardTitle>
            <CardDescription>Gerencie suas credenciais de acesso</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              A senha é armazenada de forma protegida e só pode ser alterada mediante confirmação da senha atual.
            </p>
            <Button
              variant="outline"
              className="gap-2"
              onClick={() => setIsPasswordDialogOpen(true)}
            >
              <KeyRound className="w-4 h-4" />
              Alterar Senha
            </Button>
          </CardContent>
        </Card>

        {/* Sobre o Sistema */}
        <Card className="border-border md:col-span-2">
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <Info className="w-5 h-5 text-indigo-500" />
              Sobre o Sistema
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 bg-secondary/50 rounded-lg border border-border">
              <div>
                <h3 className="font-bold text-primary text-lg tracking-tight">ValiBread</h3>
                <p className="text-sm text-muted-foreground mt-1">
                  Sistema Integrado de Gestão de Lotes, Validades e Rastreabilidade.
                </p>
              </div>
              <div className="text-right flex flex-col items-start sm:items-end">
                <span className="text-sm font-medium">Versão 1.0.0</span>
                <span className="text-xs text-muted-foreground">© {new Date().getFullYear()} Todos os direitos reservados.</span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Modal de Alterar Senha */}
      <Dialog open={isPasswordDialogOpen} onOpenChange={setIsPasswordDialogOpen}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>Alterar Senha</DialogTitle>
            <DialogDescription>
              Digite sua senha atual e a nova senha que deseja utilizar.
            </DialogDescription>
          </DialogHeader>
          
          <form onSubmit={handleChangePassword} className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="senhaAtual">Senha Atual</Label>
              <Input 
                id="senhaAtual" 
                type="password" 
                required
                value={senhaAtual}
                onChange={(e) => setSenhaAtual(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="novaSenha">Nova Senha</Label>
              <Input 
                id="novaSenha" 
                type="password" 
                required
                value={novaSenha}
                onChange={(e) => setNovaSenha(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirmarNovaSenha">Confirmar Nova Senha</Label>
              <Input 
                id="confirmarNovaSenha" 
                type="password" 
                required
                value={confirmarNovaSenha}
                onChange={(e) => setConfirmarNovaSenha(e.target.value)}
              />
            </div>
            
            <DialogFooter className="pt-4">
              <Button type="button" variant="outline" onClick={() => setIsPasswordDialogOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={passwordMutation.isPending}>
                {passwordMutation.isPending ? "Salvando..." : "Salvar Senha"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
