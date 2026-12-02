import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const hojeEmBrasilia = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

/** A fabricação opcional é válida quando vazia, ou quando não está no futuro nem depois da validade. */
export const fabricacaoOpcionalValida = (fabricacao: string, validade: string) =>
  fabricacao === "" || (/^\d{4}-\d{2}-\d{2}$/.test(fabricacao) && !fabricacao.startsWith("0000-")
    && fabricacao <= hojeEmBrasilia() && (!validade || fabricacao <= validade));

/**
 * Produto com prazo: pede a fabricação e calcula a validade.
 * Produto sem prazo: pede a validade e, opcionalmente, a fabricação.
 */
export function DataCadastroRfid({ id, prazo, data, onChange, fabricacao, onFabricacaoChange, disabled }: {
  id: string;
  prazo?: number | null;
  data: string;
  onChange: (data: string) => void;
  fabricacao?: string;
  onFabricacaoChange?: (data: string) => void;
  disabled: boolean;
}) {
  let previsao = "";
  if (prazo && data) {
    const vencimento = new Date(`${data}T00:00:00Z`);
    if (Number.isFinite(vencimento.getTime())) {
      vencimento.setUTCDate(vencimento.getUTCDate() + prazo);
      previsao = vencimento.toLocaleDateString("pt-BR", { timeZone: "UTC" });
    }
  }
  const pedirFabricacaoOpcional = !prazo && onFabricacaoChange !== undefined;
  const fabricacaoInvalida = pedirFabricacaoOpcional && !fabricacaoOpcionalValida(fabricacao ?? "", data);

  return (
    <>
      <div className="space-y-2">
        <Label htmlFor={id}>{prazo ? "Data de fabricação" : "Data de validade"}</Label>
        <Input id={id} type="date" required min="0001-01-01" max={prazo ? hojeEmBrasilia() : "9999-12-31"}
          value={data} onChange={(event) => onChange(event.target.value)} disabled={disabled} />
        {prazo && (
          <p className="text-xs text-muted-foreground">
            Prazo do produto: {prazo} dias{previsao ? ` · Validade calculada: ${previsao}` : ""}
          </p>
        )}
      </div>
      {pedirFabricacaoOpcional && (
        <div className="space-y-2">
          <Label htmlFor={`${id}-fabricacao`}>Data de fabricação (opcional)</Label>
          <Input id={`${id}-fabricacao`} type="date" min="0001-01-01" max={hojeEmBrasilia()}
            value={fabricacao ?? ""} onChange={(event) => onFabricacaoChange(event.target.value)} disabled={disabled}
            aria-invalid={fabricacaoInvalida || undefined} />
          {fabricacaoInvalida && (
            <p className="text-xs text-destructive">A fabricação não pode ser no futuro nem depois da validade.</p>
          )}
        </div>
      )}
    </>
  );
}
