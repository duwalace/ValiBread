import { describe, expect, it } from "vitest";
import { getUserFromStorage } from "./authStorage";

const createStorage = (values: Record<string, string>) => ({
  getItem: (key: string) => values[key] ?? null,
});

describe("getUserFromStorage", () => {
  it("não autentica quando não existe token", () => {
    const storage = createStorage({
      usuario: JSON.stringify({ id: 1, nome: "Admin", id_perfil: 1 }),
    });
    expect(getUserFromStorage(storage)).toBeNull();
  });

  it("não autentica quando os dados do usuário estão ausentes", () => {
    expect(getUserFromStorage(createStorage({ token: "token-valido" }))).toBeNull();
  });

  it("reconhece a sessão de administrador salva após o login", () => {
    const storage = createStorage({
      token: "token-valido",
      usuario: JSON.stringify({ id: 7, nome: "Administrador", id_perfil: 1 }),
    });
    expect(getUserFromStorage(storage)).toEqual({
      id: "7",
      name: "Administrador",
      role: "Admin",
    });
  });

  it("reconhece o perfil Gerente", () => {
    const storage = createStorage({
      token: "token-valido",
      usuario: JSON.stringify({ id: 8, nome: "Operador logístico", id_perfil: 2 }),
    });
    expect(getUserFromStorage(storage)?.role).toBe("Gerente");
  });

  it("reconhece o perfil Operador sem conceder permissões administrativas", () => {
    const storage = createStorage({
      token: "token-valido",
      usuario: JSON.stringify({ id: 9, nome: "Operador", id_perfil: 3 }),
    });
    expect(getUserFromStorage(storage)?.role).toBe("Operador");
  });

  it("rejeita JSON inválido", () => {
    const storage = createStorage({ token: "token-valido", usuario: "{" });
    expect(getUserFromStorage(storage)).toBeNull();
  });
});
