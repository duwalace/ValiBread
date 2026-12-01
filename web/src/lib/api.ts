import axios from "axios";
import { toast } from "sonner";

/**
 * Instância axios centralizada. O backend continua sendo a autoridade
 * para validar JWT; o evento sincroniza o encerramento com o AuthContext.
 */
const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? "http://localhost:3000",
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

let expiryNoticeShown = false;

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401 && localStorage.getItem("token")) {
      localStorage.removeItem("token");
      localStorage.removeItem("usuario");
      if (!expiryNoticeShown) {
        expiryNoticeShown = true;
        toast.error("Sua sessão expirou. Entre novamente.");
        window.dispatchEvent(new Event("auth:session-expired"));
        window.setTimeout(() => { expiryNoticeShown = false; }, 1500);
      }
    }
    return Promise.reject(error);
  }
);

export default api;
