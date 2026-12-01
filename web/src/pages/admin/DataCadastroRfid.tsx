import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function DataCadastroRfid({ id, prazo, data, onChange, disabled }: {
  id: string;
  prazo?: number | null;
  data: string;
  onChange: (data: string) => void;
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

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{prazo ? "Data de fabricação" : "Data de validade"}</Label>
      <Input id={id} type="date" required min="0001-01-01" max="9999-12-31"
        value={data} onChange={(event) => onChange(event.target.value)} disabled={disabled} />
      {prazo && (
        <p className="text-xs text-muted-foreground">
          Prazo do produto: {prazo} dias{previsao ? ` · Validade calculada: ${previsao}` : ""}
        </p>
      )}
    </div>
  );
}
