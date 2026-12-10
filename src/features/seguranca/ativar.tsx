// Ativação da verificação em duas etapas: QR code + confirmação do primeiro código.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Copy, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { confirmarCodigo, iniciarAtivacao } from "./dois-fatores";

export function AtivarDoisFatores({ onAtivada }: { onAtivada: () => void }) {
  const [dados, setDados] = useState<{ factorId: string; qr: string; segredo: string } | null>(
    null,
  );
  const [erro, setErro] = useState("");
  const [codigo, setCodigo] = useState("");
  const [busy, setBusy] = useState(false);

  const iniciado = useRef(false);
  useEffect(() => {
    if (iniciado.current) return;
    iniciado.current = true;
    iniciarAtivacao()
      .then(setDados)
      .catch((e) => setErro(e instanceof Error ? e.message : "Não foi possível iniciar."));
  }, []);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!dados) return;
    setBusy(true);
    setErro("");
    try {
      await confirmarCodigo(dados.factorId, codigo);
      toast.success("Verificação em duas etapas ativada.");
      onAtivada();
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Não foi possível confirmar.");
    } finally {
      setBusy(false);
    }
  }

  if (!dados)
    return erro ? (
      <p className="text-sm text-destructive">{erro}</p>
    ) : (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <LoaderCircle className="animate-spin" size={16} /> Gerando o código…
      </p>
    );
  return (
    <form onSubmit={enviar} className="space-y-4" data-testid="ativar-2fa">
      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
        <li>
          Instale no celular um aplicativo autenticador: <strong>Google Authenticator</strong>,{" "}
          <strong>Microsoft Authenticator</strong> ou outro.
        </li>
        <li>No aplicativo, toque em “+” / “Ler código QR” e aponte para a imagem abaixo.</li>
        <li>Digite os 6 números que o aplicativo mostrar para o Corretix.</li>
      </ol>
      <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center">
        <img
          src={dados.qr}
          alt="Código QR para o aplicativo autenticador"
          className="size-44 rounded-lg border bg-white p-2"
          data-testid="qr-2fa"
        />
        <div className="text-xs text-muted-foreground">
          <p>Não consegue ler? Digite esta chave no aplicativo:</p>
          <p className="mt-1 flex items-center gap-2">
            <code
              className="break-all rounded bg-muted px-2 py-1 font-mono text-[13px] text-foreground"
              data-testid="segredo-2fa"
            >
              {dados.segredo}
            </code>
            <button
              type="button"
              title="Copiar"
              onClick={() => void navigator.clipboard?.writeText(dados.segredo)}
              className="grid size-7 place-items-center rounded hover:bg-muted"
            >
              <Copy size={14} />
            </button>
          </p>
        </div>
      </div>
      <label className="block text-sm font-semibold">
        Código de 6 números
        <input
          required
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
          value={codigo}
          onChange={(e) => setCodigo(e.target.value.replace(/[^\d ]/g, ""))}
          placeholder="000000"
          className="mt-1.5 block h-11 w-40 rounded-md border bg-background px-3 text-center font-display text-lg tracking-[0.3em]"
          data-testid="codigo-ativacao"
        />
      </label>
      {erro && <p className="text-sm text-destructive">{erro}</p>}
      <Button disabled={busy}>{busy ? "Confirmando…" : "Ativar"}</Button>
    </form>
  );
}
