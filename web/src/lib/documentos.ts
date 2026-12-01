import api from "./api";

export interface ReferenciaDocumento {
  id_export: number;
  nome_arquivo: string;
}

export async function baixarDocumento(documento: ReferenciaDocumento) {
  const { data } = await api.get<Blob>(`/api/chatbot/exports/${documento.id_export}/download`, {
    responseType: "blob",
  });
  const url = URL.createObjectURL(data);
  const link = document.createElement("a");
  link.href = url;
  link.download = documento.nome_arquivo;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
