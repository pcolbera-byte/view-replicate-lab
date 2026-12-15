// Vencimento de cada parcela, digitado à mão (quando a seguradora não segue o padrão mensal).
import { cn } from "@/lib/utils";

export function VencimentosEditor({
  datas,
  onChange,
  error,
  base,
}: {
  datas: string[];
  onChange: (datas: string[]) => void;
  error?: string | undefined;
  base: string;
}) {
  return (
    <div className="text-sm sm:col-span-2" data-testid="vencimentos">
      <p className="font-semibold">Vencimentos das parcelas</p>
      <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {datas.map((d, i) => (
          <label key={i} className="block text-xs font-medium text-muted-foreground">
            {i + 1}ª parcela
            <input
              type="date"
              aria-label={`Vencimento da parcela ${i + 1}`}
              value={d}
              onChange={(e) => {
                const n = [...datas];
                n[i] = e.target.value;
                onChange(n);
              }}
              className={cn(base, "mt-1")}
            />
          </label>
        ))}
      </div>
      {error ? (
        <span className="mt-1 block text-xs font-medium text-destructive">{error}</span>
      ) : (
        <span className="mt-1 block text-xs text-muted-foreground">
          A comissão prevista de cada parcela fica para os dias informados acima após o vencimento.
        </span>
      )}
    </div>
  );
}
