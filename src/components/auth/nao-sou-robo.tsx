// Verificação simples "Não sou robô" nas telas de entrar, criar conta e recuperar senha.
// Barra robôs automáticos comuns sem depender de serviço externo: exige um clique de verdade,
// um tempo mínimo na página e um campo invisível que só robô preenche.
import { useEffect, useRef, useState } from "react";
import { Check, LoaderCircle, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";

const TEMPO_MINIMO_MS = 1500;

export function NaoSouRobo({
  ok,
  onChange,
  erro,
}: {
  ok: boolean;
  onChange: (ok: boolean) => void;
  erro?: boolean;
}) {
  const abriu = useRef(Date.now());
  const [conferindo, setConferindo] = useState(false);
  const [aviso, setAviso] = useState("");

  useEffect(() => {
    abriu.current = Date.now();
  }, []);

  function marcar(e: React.MouseEvent | React.KeyboardEvent) {
    if (ok || conferindo) return;
    // Clique gerado por script não é "confiável" para o navegador.
    if (!e.isTrusted) return;
    setAviso("");
    setConferindo(true);
    const espera = Math.max(600, TEMPO_MINIMO_MS - (Date.now() - abriu.current));
    window.setTimeout(() => {
      setConferindo(false);
      onChange(true);
    }, espera);
  }

  return (
    <div>
      <div
        role="checkbox"
        aria-checked={ok}
        aria-label="Não sou robô"
        tabIndex={0}
        onClick={marcar}
        onKeyDown={(e) => {
          if (e.key === " " || e.key === "Enter") {
            e.preventDefault();
            marcar(e);
          }
        }}
        className={cn(
          "flex h-14 cursor-pointer select-none items-center gap-3 rounded-md border bg-card px-3 text-sm font-medium outline-none transition focus-visible:ring-2 focus-visible:ring-ring",
          ok && "cursor-default border-emerald-500/60",
          erro && !ok && "border-destructive",
        )}
      >
        <span
          className={cn(
            "flex size-6 items-center justify-center rounded border-2",
            ok ? "border-emerald-600 bg-emerald-600 text-white" : "border-muted-foreground/50",
          )}
        >
          {conferindo ? (
            <LoaderCircle className="size-4 animate-spin text-primary" />
          ) : ok ? (
            <Check className="size-4" strokeWidth={3} />
          ) : null}
        </span>
        <span className="flex-1">{ok ? "Verificado" : "Não sou robô"}</span>
        <ShieldCheck className="size-5 text-muted-foreground" />
      </div>
      {(aviso || (erro && !ok)) && (
        <span className="mt-1 block text-xs font-medium text-destructive">
          {aviso || "Marque “Não sou robô” para continuar."}
        </span>
      )}
    </div>
  );
}

/** Campo invisível: pessoas não veem nem preenchem; robôs que preenchem tudo caem aqui. */
export function CampoArmadilha({
  valor,
  onChange,
}: {
  valor: string;
  onChange: (v: string) => void;
}) {
  return (
    <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
      <label>
        Site
        <input
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          value={valor}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
    </div>
  );
}
