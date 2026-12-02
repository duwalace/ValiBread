/** Endereço do serviço do assistente (Socket.IO). */
export function chatbotUrl() {
  const configuredUrl = import.meta.env.VITE_CHATBOT_URL?.trim();
  if (configuredUrl) return configuredUrl;
  if (window.location.protocol === "https:") return window.location.origin;

  const url = new URL(window.location.origin);
  url.port = "3002";
  return url.origin;
}

// No plano gratuito do Render, o serviço dorme sem uso e leva de 20 s a 1 min para acordar.
const INTERVALO_ACORDAR_MS = 5 * 60_000;
let ultimoAcordar = 0;

/** Acorda o serviço do assistente antes de o chat abrir. Falhas são ignoradas. */
export function acordarAssistente() {
  if (Date.now() - ultimoAcordar < INTERVALO_ACORDAR_MS) return;
  ultimoAcordar = Date.now();
  void fetch(`${chatbotUrl()}/health`, { cache: "no-store" }).catch(() => undefined);
}
