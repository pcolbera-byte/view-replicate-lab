// Leituras de PDF com IA na tela de assinatura: uso do mês, saldo de pacotes e compra de pacote
// avulso (Mercado Pago). Na volta do pagamento, confere e credita na hora.
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/components/app/workspace-context";
import { Card, CardHeader } from "@/components/shared/ui";
import { isNativeApp } from "@/lib/native";
import { LEITURAS_IA, valorBR } from "@/lib/plano";
import { comprarPacoteIa, confirmarPacoteIa, usoLeiturasIa } from "./leitura.functions";

export const textoPacote = `Comprar +${LEITURAS_IA.pacote.leituras} leituras por ${valorBR(LEITURAS_IA.pacote.valor)}`;

/** Botão que leva ao pagamento do pacote (só administrador, fora do app de celular). */
export function ComprarPacoteButton({ size }: { size?: "sm" | "default" }) {
  const { ws } = useWorkspace();
  const [busy, setBusy] = useState(false);
  if (!ws.isAdmin || isNativeApp()) return null;
  return (
    <Button
      size={size}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const { url } = await comprarPacoteIa();
          window.location.href = url;
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "Não foi possível abrir o pagamento.");
          setBusy(false);
        }
      }}
    >
      {busy ? <LoaderCircle className="animate-spin" /> : <Sparkles />} {textoPacote}
    </Button>
  );
}

export function LeiturasIaCard() {
  const { ws } = useWorkspace();
  const qc = useQueryClient();
  const uso = useQuery({ queryKey: ["uso-leituras-ia"], queryFn: () => usoLeiturasIa() });
  const voltou = useRef(false);

  useEffect(() => {
    if (voltou.current) return;
    const q = new URLSearchParams(window.location.search);
    const pagamento = q.get("payment_id") ?? q.get("collection_id");
    if (q.get("pacote_ia") !== "1" || !pagamento || pagamento === "null") return;
    voltou.current = true;
    void (async () => {
      try {
        const r = await confirmarPacoteIa({ data: { paymentId: pagamento } });
        // Uma consulta anterior ainda em andamento não pode sobrescrever o saldo novo.
        await qc.cancelQueries({ queryKey: ["uso-leituras-ia"] });
        qc.setQueryData(["uso-leituras-ia"], r.uso);
        if (r.status === "approved")
          toast.success(`Pacote liberado: +${LEITURAS_IA.pacote.leituras} leituras. Obrigado!`);
        else if (r.status === "pending" || r.status === "in_process")
          toast.info("Pagamento em análise. As leituras entram assim que ele for aprovado.");
        else toast.error("O pagamento não foi aprovado.");
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Não foi possível conferir o pagamento.");
      }
      window.history.replaceState(null, "", "/configuracoes?aba=assinatura");
    })();
  }, [qc]);

  const d = uso.data;
  return (
    <Card className="mt-5" data-testid="leituras-ia-card">
      <CardHeader
        title="Leituras de PDF com IA"
        subtitle={`${LEITURAS_IA.incluidasMes} leituras por mês incluídas no plano. Passou disso, compre um pacote avulso: as leituras extras não vencem.`}
      />
      <div className="flex flex-col gap-3 px-4 pb-4 text-sm sm:flex-row sm:items-center sm:justify-between lg:px-5">
        {d ? (
          <p>
            Este mês: <strong>{d.usadas}</strong> de {d.limite}
            {" · "}Extras disponíveis: <strong>{d.extras}</strong>
          </p>
        ) : (
          <p className="text-muted-foreground">Carregando…</p>
        )}
        {ws.isAdmin && !isNativeApp() ? (
          <ComprarPacoteButton size="sm" />
        ) : (
          <p className="text-xs text-muted-foreground">
            {isNativeApp()
              ? "A compra de pacotes é feita pelo site corretix.com.br."
              : "Só o administrador da corretora compra pacotes."}
          </p>
        )}
      </div>
    </Card>
  );
}
