import { describe, expect, it } from "vitest";
import { formatarDataHora, formatarDataHoraCurta, formatarDia, formatarDiaDoInstante, lerInstanteUtc } from "./datas";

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

// 23:30 de Brasília em 05/12 = 02:30 UTC em 06/12.
const ANTIGO_SEM_FUSO = "2026-12-06T02:30:00";
const NOVO_COM_FUSO = "2026-12-06T02:30:00+00:00";

describe("datas depois da migration para timestamptz", () => {
  it("lê o formato antigo (sem fuso) e o novo (com fuso) como o mesmo instante", () => {
    expect(lerInstanteUtc(ANTIGO_SEM_FUSO).getTime()).toBe(lerInstanteUtc(NOVO_COM_FUSO).getTime());
    expect(lerInstanteUtc("2026-12-06T02:30:00.123456+00:00").toISOString()).toBe("2026-12-06T02:30:00.123Z");
  });

  it("mostra o horário de Brasília, sem as 3 horas a mais", () => {
    expect(formatarDataHora(NOVO_COM_FUSO)).toBe("05/12/2026, 23:30:00");
    expect(formatarDataHoraCurta(NOVO_COM_FUSO)).toBe("05/12/2026, 23:30");
  });

  it("usa o dia de Brasília, mesmo quando em UTC já é o dia seguinte", () => {
    expect(formatarDiaDoInstante(NOVO_COM_FUSO)).toBe("05/12/2026");
    expect(formatarDiaDoInstante("abc")).toBe("—");
  });
});
