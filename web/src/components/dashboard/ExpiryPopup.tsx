import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AlertTriangle, Clock } from "lucide-react";
import { plural, type Notificacao, type ResumoValidade } from "@/lib/notificacoes";

interface ExpiryPopupProps {
  isOpen: boolean;
  onClose: () => void;
  /** Notificações de validade ("vencido" e "vencendo"), uma por lote. */
  alertas: Notificacao[];
  resumo?: ResumoValidade;
  /** Sem esta função, o botão "Ver alertas" não aparece (perfil sem acesso à página de Alertas). */
  onOpenNotifications?: () => void;
}

const prazo = (dias?: number) => {
  if (dias === undefined) return null;
  if (dias < 0) return `Vencido há ${plural(Math.abs(dias), "dia", "dias")}`;
  if (dias === 0) return "Vence hoje";
  if (dias === 1) return "Vence amanhã";
  return `Vence em ${dias} dias`;
};

export function ExpiryPopup({ isOpen, onClose, alertas, resumo, onOpenNotifications }: ExpiryPopupProps) {
  const descricao = resumo
    ? [
        resumo.pacotes_vencidos ? `${plural(resumo.pacotes_vencidos, "pacote vencido", "pacotes vencidos")} ainda no estoque` : null,
        resumo.pacotes_a_vencer ? `${plural(resumo.pacotes_a_vencer, "pacote vence", "pacotes vencem")} em até 7 dias` : null,
      ].filter(Boolean).join(" e ") + "."
    : `${plural(alertas.length, "lote precisa", "lotes precisam")} de atenção.`;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md bg-card border-destructive/20 shadow-2xl shadow-destructive/10">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="w-5 h-5" />
            Validade dos lotes
          </DialogTitle>
          <DialogDescription className="text-foreground">{descricao}</DialogDescription>
        </DialogHeader>

        <div className="max-h-[300px] w-full overflow-y-auto overscroll-contain rounded-md border bg-muted/30 p-4">
          <div className="flex flex-col gap-3">
            {alertas.map((alerta) => {
              const urgente = alerta.tipo === "vencido" || (alerta.dias ?? 99) <= 3;
              const colorClass = urgente ? "text-red-300 font-semibold" : "text-amber-400 font-semibold";
              const bgColor = urgente ? "bg-destructive/10" : "bg-amber-500/10";
              const textoPrazo = prazo(alerta.dias);
              return (
                <div key={alerta.id} className={`flex items-start gap-3 p-3 rounded-lg border ${bgColor} border-border/50`}>
                  <Clock className={`w-5 h-5 mt-0.5 shrink-0 ${colorClass}`} />
                  <div>
                    <p className="text-sm font-medium text-foreground">{alerta.descricao}</p>
                    {textoPrazo && <p className={`text-xs mt-1 ${colorClass}`}>{textoPrazo}</p>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <DialogFooter className="sm:justify-between mt-4">
          <Button variant="outline" onClick={onClose} className="hover:bg-secondary">
            Fechar
          </Button>
          {onOpenNotifications && (
            <Button
              variant="default"
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                onClose();
                onOpenNotifications();
              }}
            >
              Ver alertas
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
