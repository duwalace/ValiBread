import { describe, expect, it } from "vitest";
import { formatarDataHora, formatarDia } from "./datas";

describe("datas no horário de Brasília", () => {
  it("lê como UTC o horário sem fuso e mostra em Brasília", () => {
    expect(formatarDataHora("2026-12-02T22:10:00")).toBe("02/12/2026, 19:10:00");
    expect(formatarDataHora("2026-12-02T22:10:00.123456")).toBe("02/12/2026, 19:10:00");
  });

  it("respeita o fuso quando ele já vem informado", () => {
    expect(formatarDataHora("2026-12-02T22:10:00Z")).toBe("02/12/2026, 19:10:00");
    expect(formatarDataHora("2026-12-02T19:10:00-03:00")).toBe("02/12/2026, 19:10:00");
  });

  it("mostra a data de fabricação sem deslocar o dia", () => {
    expect(formatarDia("2026-12-01")).toBe("01/12/2026");
    expect(formatarDia(null)).toBe("—");
    expect(formatarDataHora(undefined)).toBe("—");
  });
});
