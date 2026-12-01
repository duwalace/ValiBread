import { useQuery } from "@tanstack/react-query";
import api from "@/lib/api";

export const useCadastroPublico = () => useQuery({
  queryKey: ["auth", "config"],
  queryFn: async ({ signal }) => {
    const { data } = await api.get<{ cadastroPublico: boolean }>("/api/auth/config", { signal });
    return data.cadastroPublico === true;
  },
  staleTime: 60_000,
  retry: 1,
});
