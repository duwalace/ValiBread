import { useMutation, useQuery } from "@tanstack/react-query";
import { Download, Loader2, Calendar, FileSpreadsheet, FileText } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import api from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { baixarDocumento, type ReferenciaDocumento } from "@/lib/documentos";
import { formatarDataHora } from "@/lib/datas";

interface ChatbotExport extends ReferenciaDocumento {
  data_geracao: string;
}

const fetchDocumentos = async (): Promise<ChatbotExport[]> => {
  const response = await api.get('/api/chatbot/exports');
  return response.data;
};

export function DocumentosPage() {
  const { user } = useAuth();
  const { data: exportsList, isLoading, isError } = useQuery({
    queryKey: ['documentosList', user?.id],
    queryFn: fetchDocumentos,
    enabled: !!user,
  });

  const download = useMutation({
    mutationFn: baixarDocumento,
    onError: (error: { response?: { status?: number } }) => {
      toast.error(error.response?.status === 404 ? "O arquivo está indisponível no armazenamento." : "Não foi possível baixar o documento.");
    },
  });

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <FileText className="w-6 h-6 text-primary" />
          Documentos Gerados
        </h2>
        <p className="text-sm text-muted-foreground mt-1">
          Consulte os relatórios e as planilhas que você gerou.
        </p>
      </div>

      <div className="border border-border rounded-lg bg-card overflow-hidden">
        <Table>
          <TableHeader className="bg-secondary/50">
            <TableRow className="border-border">
              <TableHead className="font-medium">Data de Geração</TableHead>
              <TableHead className="font-medium">Arquivo</TableHead>
              <TableHead className="font-medium text-right">Ação</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={3} className="h-24 text-center">
                  <Loader2 className="w-6 h-6 animate-spin mx-auto text-primary" />
                </TableCell>
              </TableRow>
            ) : isError ? (
              <TableRow>
                <TableCell colSpan={3} className="h-24 text-center text-destructive">
                  Erro ao carregar os documentos.
                </TableCell>
              </TableRow>
            ) : !exportsList || exportsList.length === 0 ? (
              <TableRow>
                <TableCell colSpan={3} className="h-24 text-center text-muted-foreground">
                  Nenhum documento foi gerado ainda.
                </TableCell>
              </TableRow>
            ) : (
              exportsList.map((item) => (
                <TableRow key={item.id_export} className="border-border hover:bg-secondary/30 transition-colors">
                  <TableCell className="text-sm">
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Calendar className="w-4 h-4" />
                      {formatarDataHora(item.data_geracao)}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2 font-medium text-foreground">
                      <FileSpreadsheet className="w-4 h-4 text-emerald-500" />
                      {item.nome_arquivo}
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button 
                      variant="outline" 
                      size="sm" 
                      className="gap-2"
                      disabled={download.isPending}
                      onClick={() => download.mutate(item)}
                    >
                      <Download className="w-4 h-4" />
                      {download.isPending && download.variables?.id_export === item.id_export ? "Baixando..." : "Baixar"}
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
