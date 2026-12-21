import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { AuthLayout, Notice } from "@/components/auth/auth-layout";
import { pageHead } from "@/lib/seo";
import { AtivarDoisFatores } from "@/features/seguranca/ativar";
import { confirmarCodigo, fatorAtivo, pendencia2fa } from "@/features/seguranca/dois-fatores";

// Segunda etapa do login: código do aplicativo autenticador (ou ativação, quando a corretora exige).
export const Route = createFileRoute("/dois-fatores")({
  staticData: { sitemap: false },
  ssr: false,
  head: () => pageHead("Verificação em duas etapas", undefined, { noindex: true }),
  component: DoisFatores,
});

function DoisFatores() {
  const navigate = useNavigate();
  const [modo, setModo] = useState<"carregando" | "codigo" | "ativar">("carregando");
  const [factorId, setFactorId] = useState<string | null>(null);
  const [codigo, setCodigo] = useState("");
  const [erro, setErro] = useState("");
  const [busy, setBusy] = useState(false);
  const entrar = () => navigate({ to: "/dashboard", replace: true });

  useEffect(() => {
    void (async () => {
      const { data } = await supabase.auth.getSession();
      if (!data.session) return navigate({ to: "/auth", replace: true });
      const p = await pendencia2fa();
      if (p === "ok") return entrar();
      if (p === "codigo") setFactorId((await fatorAtivo())?.id ?? null);
      setModo(p);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!factorId) return;
    setBusy(true);
    setErro("");
    try {
      await confirmarCodigo(factorId, codigo);
      entrar();
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Não foi possível confirmar.");
      setCodigo("");
    } finally {
      setBusy(false);
    }
  }

  async function sair() {
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  return (
    <AuthLayout>
      <div className="mb-2 flex items-center gap-2 text-primary">
        <ShieldCheck />
        <span className="text-sm font-semibold uppercase tracking-wide">
          Verificação em duas etapas
        </span>
      </div>
      {modo === "carregando" && <p className="text-muted-foreground">Carregando…</p>}
      {modo === "codigo" && (
        <form onSubmit={enviar} className="mt-4 space-y-4" data-testid="pedir-codigo">
          <h2 className="font-display text-3xl font-bold">Digite o código</h2>
          <p className="text-muted-foreground">
            Abra o aplicativo autenticador do seu celular (Google Authenticator, Microsoft
            Authenticator…) e digite os 6 números que aparecem para o Corretix.
          </p>
          <input
            autoFocus
            required
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            placeholder="000000"
            value={codigo}
            onChange={(e) => setCodigo(e.target.value.replace(/[^\d ]/g, ""))}
            className="h-14 w-full rounded-md border bg-card px-4 text-center font-display text-2xl tracking-[0.4em]"
            data-testid="codigo-2fa"
          />
          {erro && <Notice tone="error">{erro}</Notice>}
          <Button disabled={busy || !factorId} size="lg" className="w-full">
            {busy ? "Confirmando…" : "Entrar"}
          </Button>
          <p className="text-sm text-muted-foreground">
            Perdeu o celular? Peça ao administrador da sua corretora para remover a verificação da
            sua conta (Configurações → Usuários), ou fale com o suporte do Corretix.{" "}
            <button type="button" onClick={() => void sair()} className="font-semibold underline">
              Sair
            </button>
          </p>
        </form>
      )}
      {modo === "ativar" && (
        <div className="mt-4 space-y-4">
          <h2 className="font-display text-3xl font-bold">Ative a verificação</h2>
          <p className="text-muted-foreground">
            A sua corretora exige a verificação em duas etapas. Leva 1 minuto: instale um aplicativo
            autenticador no celular e leia o código abaixo.
          </p>
          <AtivarDoisFatores onAtivada={entrar} />
          <button type="button" onClick={() => void sair()} className="text-sm underline">
            Sair
          </button>
        </div>
      )}
    </AuthLayout>
  );
}
