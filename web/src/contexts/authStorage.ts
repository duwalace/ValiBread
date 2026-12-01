export type Role = "Admin" | "Gerente" | "Operador";

export interface User {
  id: string;
  name: string;
  role: Role | null;
  email?: string;
  avatarUrl?: string;
}

type StorageReader = Pick<Storage, "getItem">;

/**
 * A sessão só existe quando há token e dados de usuário válidos.
 * O papel exibido no frontend é informativo; a autorização real é validada no backend.
 */
export const getUserFromStorage = (
  storage: StorageReader = localStorage
): User | null => {
  const token = storage.getItem("token");
  const usuarioRaw = storage.getItem("usuario");

  if (!token || !usuarioRaw) return null;

  try {
    const parsed: unknown = JSON.parse(usuarioRaw);
    if (!parsed || typeof parsed !== "object") return null;

    const usuario = parsed as Record<string, unknown>;
    const id = usuario.id_usuario ?? usuario.id;
    const name = usuario.nome ?? usuario.name;
    const idPerfil = Number(usuario.id_perfil);

    if (
      (typeof id !== "string" && typeof id !== "number") ||
      String(id).trim() === "" ||
      typeof name !== "string" ||
      name.trim() === ""
    ) {
      return null;
    }

    let role: Role | null = null;
    if (idPerfil === 1) role = "Admin";
    if (idPerfil === 2) role = "Gerente";
    if (idPerfil === 3) role = "Operador";

    const email = typeof usuario.email === "string" ? usuario.email.trim() : undefined;
    const avatarUrl = typeof usuario.foto_url === "string" ? usuario.foto_url : typeof usuario.avatar_url === "string" ? usuario.avatar_url : undefined;

    return { id: String(id), name: name.trim(), role, email, avatarUrl };
  } catch {
    return null;
  }
};
