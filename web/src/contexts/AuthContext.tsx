import React, { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { toast } from "sonner";
import { getUserFromStorage, type Role, type User } from "./authStorage";

export type { Role, User } from "./authStorage";

interface AuthContextType {
  user: User | null;
  role: Role | null;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => getUserFromStorage());

  const clearSession = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("usuario");
    setUser(null);
  };

  const logout = () => {
    clearSession();
    toast.success("Você saiu do sistema");
  };

  useEffect(() => {
    const handleExpiredSession = () => clearSession();
    window.addEventListener("auth:session-expired", handleExpiredSession);
    return () => window.removeEventListener("auth:session-expired", handleExpiredSession);
  }, []);

  return (
    <AuthContext.Provider value={{ user, role: user?.role ?? null, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) throw new Error("useAuth must be used within an AuthProvider");
  return context;
}
