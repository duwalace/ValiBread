import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { chaveNotificacoes, fetchNotificacoes } from "@/lib/notificacoes";

/**
 * Alertas do dashboard global: contador do sino e popup de validade.
 * Usa a mesma busca do sino do painel (calculada na hora), então os números
 * batem com os cards "A vencer" e "Vencidos".
 * O popup aparece uma vez por sessão quando há lote vencido ou a vencer.
 */
export function useExpiryAlerts() {
  const { user } = useAuth();
  const [showPopup, setShowPopup] = useState(false);
  const { data, isLoading } = useQuery({
    queryKey: chaveNotificacoes(user?.id ?? "anonimo"),
    queryFn: () => fetchNotificacoes(),
    refetchInterval: 60_000,
    enabled: !!user,
  });

  const validade = (data?.notificacoes ?? []).filter((item) => item.tipo === "vencido" || item.tipo === "vencendo");

  useEffect(() => {
    if (!validade.length) return;
    try {
      if (sessionStorage.getItem("expiryPopupShown")) return;
      sessionStorage.setItem("expiryPopupShown", "true");
    } catch {
      // Sem sessionStorage: mostra o popup mesmo assim.
    }
    setShowPopup(true);
  }, [validade.length]);

  return {
    alertas: validade,
    resumo: data?.resumo,
    total: data?.total,
    showPopup,
    closePopup: () => setShowPopup(false),
    loading: isLoading,
  };
}
