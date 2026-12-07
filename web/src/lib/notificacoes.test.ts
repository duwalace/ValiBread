import { describe, expect, it } from "vitest";
import { lerIdsLidos, salvarIdsLidos, tempoRelativo } from "./notificacoes";

const memoria = () => {
  const dados = new Map<string, string>();
  return { getItem: (k: string) => dados.get(k) ?? null, setItem: (k: string, v: string) => void dados.set(k, v) };
};

describe("notificações lidas", () => {
  it("guarda por usuário e descarta ids que não existem mais", () => {
    const armazenamento = memoria();
    salvarIdsLidos("1", new Set(["vencido:10", "estoque:2"]), ["vencido:10", "leitor:1:x"], armazenamento);
    expect([...lerIdsLidos("1", armazenamento)]).toEqual(["vencido:10"]);
    expect(lerIdsLidos("2", armazenamento).size).toBe(0);
  });

  it("ignora conteúdo inválido no armazenamento", () => {
    const armazenamento = memoria();
    armazenamento.setItem("valibread:notificacoes-lidas:1", "{quebrado");
    expect(lerIdsLidos("1", armazenamento).size).toBe(0);
  });
});

describe("tempo relativo", () => {
  const agora = Date.parse("2026-12-07T17:00:00Z");
  it("formata minutos, horas e dias", () => {
    expect(tempoRelativo("2026-12-07T16:59:40+00:00", agora)).toBe("agora");
    expect(tempoRelativo("2026-12-07T16:55:00+00:00", agora)).toBe("há 5 min");
    expect(tempoRelativo("2026-12-07T14:00:00", agora)).toBe("há 3 h");
    expect(tempoRelativo("2026-12-05T17:00:00Z", agora)).toBe("há 2 d");
  });
});
