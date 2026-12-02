import { useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import * as Dialog from "@radix-ui/react-dialog";
import { Bot, Download, Send, User, X } from "lucide-react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { baixarDocumento, type ReferenciaDocumento } from "@/lib/documentos";
import { acordarAssistente, chatbotUrl } from "@/lib/assistente";

interface Option {
  key: string;
  label: string;
}

interface BotResponse {
  message: string;
  options?: Option[];
  exportacao?: ReferenciaDocumento;
}

interface Message {
  sender: "bot" | "user";
  text: string;
  options?: Option[];
  exportacao?: ReferenciaDocumento;
}

interface ChatbotWindowProps {
  isOpen: boolean;
  onClose: () => void;
}

type ChatErrorCode = "sessao_invalida" | "sem_permissao" | "temporariamente_indisponivel";

interface ChatError {
  codigo?: ChatErrorCode;
}

interface ConnectionError extends Error {
  data?: ChatError;
}

type ChatStatus = "connecting" | "ready" | "waiting" | "offline" | "denied";

const errorMessages: Record<ChatErrorCode, string> = {
  sessao_invalida: "Sua sessão não permite abrir o assistente. Entre novamente para continuar.",
  sem_permissao: "Apenas administradores e gerentes podem usar o assistente.",
  temporariamente_indisponivel: "O assistente está temporariamente indisponível. Tente novamente.",
};

const RESPONSE_TIMEOUT_MS = 30_000;
// No plano gratuito do Render, o serviço dorme sem uso e leva de 20 s a 1 min para acordar.
const CONEXAO_TIMEOUT_MS = 75_000;
const AVISO_INICIANDO_MS = 4_000;

function ChatConversation() {
  const download = useMutation({
    mutationFn: baixarDocumento,
    onError: () => toast.error("Não foi possível baixar o relatório."),
  });
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputValue, setInputValue] = useState("");
  const [status, setStatus] = useState<ChatStatus>("connecting");
  const [notice, setNotice] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [iniciando, setIniciando] = useState(false);
  const socketRef = useRef<Socket | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const latestMessageRef = useRef<HTMLDivElement>(null);
  const timeoutRef = useRef<number>();
  const pendingRef = useRef(false);

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) {
      setStatus("denied");
      setNotice(errorMessages.sessao_invalida);
      return;
    }

    acordarAssistente();
    const socket = io(chatbotUrl(), {
      auth: { token },
      autoConnect: false,
      reconnection: false,
      // Antes era 8 s: o chat desistia enquanto o serviço ainda acordava.
      timeout: CONEXAO_TIMEOUT_MS - 5_000,
    });
    socketRef.current = socket;
    let accessDenied = false;

    const avisoIniciando = window.setTimeout(() => setIniciando(true), AVISO_INICIANDO_MS);
    const clearWait = () => {
      window.clearTimeout(timeoutRef.current);
      window.clearTimeout(avisoIniciando);
      setIniciando(false);
      pendingRef.current = false;
    };
    const showError = (message: string, nextStatus: ChatStatus) => {
      clearWait();
      setNotice(message);
      setStatus(nextStatus);
    };

    socket.on("bot_message", (response: BotResponse) => {
      clearWait();
      setNotice("");
      setStatus("ready");
      setMessages((previous) => [
        ...previous,
        {
          sender: "bot",
          text: response.message,
          options: response.options,
          exportacao: response.exportacao,
        },
      ]);
    });
    socket.on("connect_error", (error: ConnectionError) => {
      const code = error.data?.codigo;
      accessDenied = code === "sessao_invalida" || code === "sem_permissao";
      showError(code ? errorMessages[code] : "Não foi possível conectar ao assistente. Tente reconectar.", accessDenied ? "denied" : "offline");
      socket.disconnect();
    });
    socket.on("bot_error", ({ codigo }: ChatError) => {
      if (codigo === "sessao_invalida" || codigo === "sem_permissao") {
        accessDenied = true;
        showError(errorMessages[codigo], "denied");
        return;
      }
      showError(errorMessages.temporariamente_indisponivel, "ready");
    });
    socket.on("disconnect", () => {
      if (!accessDenied) showError("A conexão com o assistente foi interrompida.", "offline");
    });

    timeoutRef.current = window.setTimeout(() => {
      socket.disconnect();
      showError("O assistente demorou para conectar. Tente reconectar em instantes.", "offline");
    }, CONEXAO_TIMEOUT_MS);
    socket.connect();

    return () => {
      clearWait();
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [attempt]);

  useEffect(() => {
    const scrollArea = scrollRef.current;
    if (!scrollArea) return;
    if (status === "ready" && !notice) {
      latestMessageRef.current?.scrollIntoView({ block: "start" });
    } else {
      scrollArea.scrollTop = scrollArea.scrollHeight;
    }
  }, [messages, status, notice]);

  function handleSend(command: string, label = command.trim()) {
    const text = command.trim();
    const socket = socketRef.current;
    if (!text || status !== "ready" || pendingRef.current || !socket?.connected) return;

    pendingRef.current = true;
    setMessages((previous) => [...previous, { sender: "user", text: label }]);
    setInputValue("");
    setNotice("");
    setStatus("waiting");
    timeoutRef.current = window.setTimeout(() => {
      socket.disconnect();
      setNotice("O assistente demorou para responder.");
      setStatus("offline");
    }, RESPONSE_TIMEOUT_MS);
    socket.emit("user_input", text);
  }

  function handleRetry() {
    setMessages([]);
    setNotice("");
    setStatus("connecting");
    setAttempt((previous) => previous + 1);
  }

  const canSend = status === "ready";
  const latestBotIndex = messages.reduce((lastIndex, message, index) => (
    message.sender === "bot" ? index : lastIndex
  ), -1);

  return (
    <>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-muted/30 px-3 py-4 sm:px-4">
        <div role="log" aria-label="Conversa com o assistente" className="flex flex-col gap-4">
          {messages.map((message, index) => {
            const fromUser = message.sender === "user";
            const documento = message.exportacao;
            const formato = documento?.nome_arquivo.toLowerCase().endsWith(".pdf") ? "PDF" : "Excel";

            return (
              <div key={index} ref={index === messages.length - 1 ? latestMessageRef : null} className={`flex w-fit max-w-[95%] gap-2 ${fromUser ? "self-end flex-row-reverse" : "self-start"}`}>
                <div className={`flex size-8 shrink-0 items-center justify-center rounded-full ${fromUser ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground"}`}>
                  {fromUser ? <User aria-hidden="true" className="size-4" /> : <Bot aria-hidden="true" className="size-4" />}
                </div>

                <div className={`flex min-w-0 flex-col gap-2 ${fromUser ? "items-end" : "items-start"}`}>
                  <div className={`max-w-full whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm [overflow-wrap:anywhere] ${fromUser ? "rounded-tr-sm bg-primary text-primary-foreground" : "rounded-tl-sm border bg-card text-foreground"}`}>
                    <span className="sr-only">{fromUser ? "Você: " : "Assistente: "}</span>
                    {message.text}
                  </div>

                  {documento && (
                    <Button type="button" variant="outline" className="min-h-11"
                      disabled={download.isPending} onClick={() => download.mutate(documento)}>
                      <Download aria-hidden="true" />
                      {download.isPending && download.variables?.id_export === documento.id_export
                        ? "Baixando..." : `Baixar ${formato}`}
                    </Button>
                  )}

                  {index === latestBotIndex && !!message.options?.length && (
                    <div className="flex flex-col gap-2 self-stretch">
                      {message.options.map((option) => (
                        <Button
                          key={option.key}
                          variant={option.key === "*" ? "secondary" : "outline"}
                          className="h-auto min-h-11 justify-start whitespace-normal px-3 text-left"
                          onClick={() => handleSend(option.key, option.label)}
                          disabled={!canSend}
                        >
                          <span className="shrink-0 text-muted-foreground">[{option.key}]</span>
                          <span className="[overflow-wrap:anywhere]">{option.label}</span>
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {(status === "connecting" || status === "waiting") && (
          <p role="status" className="mt-3 text-sm text-muted-foreground">
            {status === "waiting" ? "Aguardando resposta…"
              : iniciando ? "O assistente estava em espera e está iniciando. Isso pode levar até 1 minuto…"
              : "Conectando ao assistente…"}
          </p>
        )}
        {notice && (
          <div className="mt-3 flex flex-col items-start gap-2 rounded-xl border bg-card p-3 text-sm">
            <p role="alert">{notice}</p>
            {status === "offline" && (
              <Button variant="outline" className="min-h-11" onClick={handleRetry}>Reconectar</Button>
            )}
          </div>
        )}
      </div>

      <form
        className="flex shrink-0 items-center gap-2 border-t bg-card p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        onSubmit={(event) => {
          event.preventDefault();
          handleSend(inputValue);
        }}
      >
        <Input
          aria-label="Código da opção"
          placeholder="Digite o código da opção"
          value={inputValue}
          maxLength={6}
          onChange={(event) => setInputValue(event.target.value)}
          disabled={status === "offline" || status === "denied"}
          className="min-h-11 min-w-0 bg-muted/50 text-base sm:text-sm"
        />
        <Button type="submit" aria-label="Enviar mensagem" size="icon" className="size-11 shrink-0" disabled={!canSend || !inputValue.trim()}>
          <Send aria-hidden="true" />
        </Button>
      </form>
    </>
  );
}

export function ChatbotWindow({ isOpen, onClose }: ChatbotWindowProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  return (
    <Dialog.Root open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/35" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-50 flex h-[min(38rem,100dvh)] flex-col overflow-hidden rounded-t-2xl border bg-card shadow-2xl outline-none sm:inset-x-auto sm:bottom-6 sm:right-6 sm:h-[min(38rem,calc(100dvh-3rem))] sm:w-[26rem] sm:rounded-2xl"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            closeRef.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            openerRef.current?.focus();
          }}
        >
          <div className="flex shrink-0 items-center justify-between gap-2 bg-primary px-4 py-2 text-primary-foreground">
            <Dialog.Title className="flex items-center gap-2 text-base font-semibold">
              <Bot aria-hidden="true" className="size-5 shrink-0" />
              Assistente ValiBread
            </Dialog.Title>
            <Dialog.Close asChild>
              <Button ref={closeRef} aria-label="Fechar assistente" type="button" variant="ghost" size="icon" className="size-11 shrink-0 rounded-full hover:bg-primary-foreground/15 hover:text-primary-foreground">
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </div>
          <ChatConversation />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
