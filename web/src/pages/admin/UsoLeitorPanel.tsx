import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { encerrarUsoLeitorRfid, fetchUsosAtivosLeitorRfid, type StatusLeitorRfid } from "@/lib/adminService";

/**
 * Associações vigentes dos leitores (quem está com cada ESP e em qual setor).
 * A associação é criada pela gestão na página Leitores RFID; aqui o funcionário
 * acompanha e pode devolver o próprio leitor.
 */
export function UsoLeitorPanel({ idUsuario, podeGerenciar, leitores }: {
  idUsuario: string;
  podeGerenciar: boolean;
  leitores: StatusLeitorRfid[];
}) {
  const queryClient = useQueryClient();
  const chaveUsos = ["usos-ativos-leitor-rfid", idUsuario, podeGerenciar];
  const usosAtivos = useQuery({
    queryKey: chaveUsos,
    queryFn: fetchUsosAtivosLeitorRfid,
    refetchInterval: 5000,
    retry: 1,
  });
  const usos = usosAtivos.data ?? [];
  const codigoDoLeitor = new Map(leitores.map((leitor) => [leitor.id_leitor, leitor.codigo_equipamento]));

  const encerrar = useMutation({
    mutationFn: ({ idLeitor, idUso }: { idLeitor: number; idUso: number }) => encerrarUsoLeitorRfid(idLeitor, idUso),
    onSuccess: (_, { idLeitor }) => toast.success(`Associação do leitor #${idLeitor} encerrada.`),
    onError: (erro) => {
      const mensagem = isAxiosError<{ erro?: string }>(erro) ? erro.response?.data?.erro : undefined;
      toast.error(mensagem || "Não foi possível encerrar a associação do leitor.");
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: chaveUsos }),
  });

  return (
    <section aria-labelledby="titulo-uso-leitor" className="space-y-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 id="titulo-uso-leitor" className="text-base font-semibold">Leitores associados</h3>
          <p className="text-sm text-muted-foreground">
            Cada leitor só faz cadastros, saídas e exclusões quando está associado a um funcionário e a um setor.
          </p>
        </div>
        {podeGerenciar ? (
          <Button asChild size="sm" variant="outline"><Link to="/admin/leitores">Associar leitores</Link></Button>
        ) : (
          <p className="text-sm text-muted-foreground">Peça a um gerente para associar um leitor a você.</p>
        )}
      </div>
      {usosAtivos.isPending && <p className="text-sm text-muted-foreground" role="status">Consultando leitores em uso...</p>}
      {usosAtivos.isError && (
        <div className="flex flex-wrap items-center gap-2 text-sm" role="alert">
          <span>Não foi possível consultar os leitores em uso.</span>
          <Button type="button" size="sm" variant="outline" disabled={usosAtivos.isFetching} onClick={() => void usosAtivos.refetch()}>
            Tentar novamente
          </Button>
        </div>
      )}
      {usosAtivos.isSuccess && usos.length === 0 && (
        <p className="text-sm text-muted-foreground">Nenhum leitor associado no momento.</p>
      )}
      {usos.length > 0 && (
        <ul className="divide-y rounded-lg border" aria-label="Leitores em uso">
          {usos.map((uso) => {
            const podeEncerrar = uso.em_meu_nome || podeGerenciar;
            const responsavel = (podeEncerrar && uso.operador) || (uso.em_meu_nome ? "Em seu nome" : "Em uso");
            const codigo = codigoDoLeitor.get(uso.id_leitor);
            return (
              <li key={uso.id_uso} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                <div>
                  <p><strong>Leitor #{uso.id_leitor}{codigo ? ` · ${codigo}` : ""}</strong> · {responsavel}</p>
                  {podeEncerrar && uso.setor && <p className="text-muted-foreground">Setor · {uso.setor}</p>}
                </div>
                {podeEncerrar && (
                  <Button type="button" size="sm" variant="outline" disabled={encerrar.isPending}
                    aria-label={`Encerrar uso do leitor #${uso.id_leitor}`}
                    onClick={() => encerrar.mutate({ idLeitor: uso.id_leitor, idUso: uso.id_uso })}>
                    {uso.em_meu_nome && !podeGerenciar ? "Devolver leitor" : "Encerrar associação"}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
