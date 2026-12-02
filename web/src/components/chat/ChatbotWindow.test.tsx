import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { io } from "socket.io-client";
import { ChatbotWindow } from "./ChatbotWindow";

const socket = {
  on: vi.fn(), connect: vi.fn(), disconnect: vi.fn(), removeAllListeners: vi.fn(), emit: vi.fn(), connected: false,
};
vi.mock("socket.io-client", () => ({ io: vi.fn(() => socket) }));
vi.mock("@/lib/documentos", () => ({ baixarDocumento: vi.fn() }));

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.setItem("token", "token-de-teste");
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response("{}"))));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it("espera o serviço do assistente acordar e avisa que ele está iniciando", () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ChatbotWindow isOpen onClose={() => undefined} />
    </QueryClientProvider>,
  );

  // O Render gratuito leva cerca de 20 s para acordar: 8 s fazia o chat desistir antes.
  expect(vi.mocked(io).mock.calls[0][1]).toMatchObject({ timeout: expect.any(Number) });
  expect(vi.mocked(io).mock.calls[0][1]?.timeout).toBeGreaterThanOrEqual(60_000);
  expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/health$/), { cache: "no-store" });

  expect(screen.getByText("Conectando ao assistente…")).toBeVisible();
  act(() => { vi.advanceTimersByTime(5_000); });
  expect(screen.getByText(/está iniciando\. Isso pode levar até 1 minuto/)).toBeVisible();

  act(() => { vi.advanceTimersByTime(25_000); });
  expect(screen.queryByText(/demorou para conectar/)).toBeNull();
});
