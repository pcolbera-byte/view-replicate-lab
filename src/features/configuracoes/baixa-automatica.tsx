// Baixa automática das parcelas no vencimento: configuração (Preferências) e execução ao abrir
// o app (uma vez por dia em cada navegador; a função do banco só baixa o que já venceu).
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { useWorkspace } from "@/components/app/workspace-context";
import { rpcSemTipos, updateFields } from "@/lib/data/workspace";

const OPCOES_BAIXA = [
  { valor: "desligada", rotulo: "Desligada (dar baixa manualmente)" },
  { valor: "cartao_debito", rotulo: "Só cartão de crédito e débito em conta" },
  { valor: "todas", rotulo: "Todas as parcelas (qualquer forma de pagamento)" },
] as const;

type ComBaixa = { baixa_automatica?: string };

export function BaixaAutomaticaField() {
  const { ws, run } = useWorkspace();
  const atual = (ws.empresa as ComBaixa).baixa_automatica ?? "desligada";
  return (
    <label className="block text-sm font-semibold">
      Baixa automática das parcelas no vencimento
      <select
        disabled={!ws.isAdmin}
        value={atual}
        data-testid="baixa-automatica"
        onChange={(e) => {
          const novo = e.target.value;
          void run(async () => {
            await updateFields("empresas", ws.empresa.id, {
              baixa_automatica: novo,
            } as never);
            if (novo !== "desligada") await rpcSemTipos("baixar_parcelas_vencidas", {});
          }, "Baixa automática salva.");
        }}
        className="mt-1.5 block h-11 w-full rounded-md border bg-background px-3 text-sm font-normal sm:max-w-md"
      >
        {OPCOES_BAIXA.map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.rotulo}
          </option>
        ))}
      </select>
      <span className="mt-1 block text-xs font-normal text-muted-foreground">
        No dia do vencimento a parcela é marcada como paga (com a data do vencimento e a anotação
        “Baixa automática”). Se o cliente não pagou, desfaça a baixa na parcela. Apólices canceladas
        não entram.
      </span>
    </label>
  );
}

/** Roda a baixa automática ao abrir o app (no máximo uma vez por dia neste navegador). */
export function BaixaAutomaticaRunner() {
  const { ws, refresh } = useWorkspace();
  const modo = (ws.empresa as ComBaixa).baixa_automatica;
  const feito = useRef(false);
  useEffect(() => {
    if (feito.current || !modo || modo === "desligada" || ws.offlineDesde) return;
    feito.current = true;
    const chave = `corretix-baixa-auto-${ws.empresa.id}`;
    const hoje = new Date().toISOString().slice(0, 10);
    try {
      if (localStorage.getItem(chave) === hoje) return;
    } catch {
      /* sem armazenamento: roda mesmo assim */
    }
    void rpcSemTipos<number>("baixar_parcelas_vencidas", {})
      .then((n) => {
        try {
          localStorage.setItem(chave, hoje);
        } catch {
          /* ignora */
        }
        if (n && n > 0) {
          toast.success(`${n} parcela(s) baixada(s) automaticamente no vencimento.`);
          void refresh();
        }
      })
      .catch(() => {
        feito.current = false;
      });
  }, [modo, ws.empresa.id, ws.offlineDesde, refresh]);
  return null;
}
