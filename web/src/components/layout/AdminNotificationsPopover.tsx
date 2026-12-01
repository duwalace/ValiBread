import { useMemo, useState } from "react";
import { Bell, AlertTriangle, Package, Radio, Clock, CheckCheck, Check } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";

type NotificationKind = "stock" | "rfid" | "expiry";
interface NotificationItem {
  id: string;
  kind: NotificationKind;
  title: string;
  description: string;
  createdAt: Date;
  read: boolean;
}

// MOCK: substituir este conjunto por GET /api/notificacoes quando o endpoint existir.
// Ações de leitura também deverão persistir via PATCH /api/notificacoes/:id/lida.
const initialNotifications: NotificationItem[] = [
  { id: "mock-stock-1", kind: "stock", title: "Estoque baixo", description: "Farinha de trigo está abaixo do estoque mínimo.", createdAt: new Date(Date.now() - 5 * 60_000), read: false },
  { id: "mock-rfid-1", kind: "rfid", title: "Etiqueta RFID não reconhecida", description: "Uma leitura não vinculada foi detectada no leitor RFID-ENT-001.", createdAt: new Date(Date.now() - 18 * 60_000), read: false },
  { id: "mock-expiry-1", kind: "expiry", title: "Produto próximo da validade", description: "Há um lote com vencimento nos próximos dias.", createdAt: new Date(Date.now() - 2 * 60 * 60_000), read: false },
];

function relativeTime(date: Date) {
  const minutes = Math.max(1, Math.floor((Date.now() - date.getTime()) / 60_000));
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  return `há ${Math.floor(hours / 24)} d`;
}

export function AdminNotificationsPopover() {
  const [items, setItems] = useState(initialNotifications);
  const unreadCount = useMemo(() => items.filter((item) => !item.read).length, [items]);

  const markRead = (id: string) => setItems((current) => current.map((item) => item.id === id ? { ...item, read: true } : item));
  const markAllRead = () => setItems((current) => current.map((item) => ({ ...item, read: true })));

  const iconFor = (kind: NotificationKind) => {
    if (kind === "stock") return <Package className="h-4 w-4" />;
    if (kind === "rfid") return <Radio className="h-4 w-4" />;
    return <AlertTriangle className="h-4 w-4" />;
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" aria-label={unreadCount ? `${unreadCount} notificações não lidas` : "Notificações"} className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" >
          <Bell className="h-5 w-5" />
          {unreadCount > 0 && <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-background bg-primary px-1 text-[11px] font-extrabold leading-none text-[#24170D] shadow-sm">{unreadCount > 9 ? "9+" : unreadCount}</span>}
          <span className="sr-only">{unreadCount} notificações não lidas</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={10} collisionPadding={12} className="max-h-[var(--radix-popover-content-available-height)] w-[min(380px,calc(100vw-24px))] overflow-y-auto overscroll-contain rounded-xl border-border bg-popover p-0 shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div><h3 className="text-sm font-semibold text-foreground">Notificações</h3><p className="mt-0.5 text-xs text-muted-foreground">{unreadCount} não lida(s)</p></div>
          <button type="button" onClick={markAllRead} disabled={!unreadCount} className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium text-primary transition-colors hover:bg-primary/10 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"><CheckCheck className="h-3.5 w-3.5" />Marcar todas como lidas</button>
        </div>
        <ScrollArea className="max-h-[min(390px,65vh)]">
          {items.length === 0 ? <div className="flex min-h-40 flex-col items-center justify-center gap-2 text-muted-foreground"><Bell className="h-7 w-7 opacity-40" /><p className="text-sm">Nenhuma notificação</p></div> : <div className="divide-y divide-border">
            {items.map((item) => <div key={item.id} className={`flex gap-3 px-4 py-3 transition-colors hover:bg-secondary/40 ${item.read ? "opacity-65" : ""}`}>
              <div className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${item.kind === "stock" ? "bg-amber-500/10 text-amber-400" : item.kind === "rfid" ? "bg-sky-500/10 text-sky-400" : "bg-orange-500/10 text-orange-400"}`}>{iconFor(item.kind)}</div>
              <div className="min-w-0 flex-1"><div className="flex items-start justify-between gap-2"><p className="text-sm font-medium text-foreground">{item.title}</p>{!item.read && <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="Não lida" />}</div><p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.description}</p><div className="mt-2 flex items-center justify-between gap-2"><span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"><Clock className="h-3 w-3" />{relativeTime(item.createdAt)}</span>{!item.read && <button type="button" onClick={() => markRead(item.id)} className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"><Check className="h-3 w-3" />Marcar como lida</button>}</div></div>
            </div>)}
          </div>}
        </ScrollArea>
        <div className="border-t border-border bg-muted/20 px-4 py-2"><p className="text-center text-[10px] text-muted-foreground">Dados demonstrativos — integração com API pendente</p></div>
      </PopoverContent>
    </Popover>
  );
}
