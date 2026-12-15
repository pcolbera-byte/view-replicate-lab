// Crédito de pacotes de leituras de PDF com IA, a partir do pagamento no Mercado Pago (que é
// sempre reconsultado). Idempotente: o mesmo pagamento nunca credita duas vezes.
import { LEITURAS_IA } from "@/lib/plano";
import type { Pagamento } from "./mercadopago.server";

/** Referência do pedido: "ia:<empresa>:<aleatório>". */
export const referenciaPacote = (empresaId: string) =>
  `ia:${empresaId}:${crypto.randomUUID().slice(0, 8)}`;

export function empresaDaReferencia(ref: string | null | undefined): string | null {
  const m = /^ia:([0-9a-f-]{36}):/i.exec(ref ?? "");
  return m ? m[1]!.toLowerCase() : null;
}

/** Credita o pacote se o pagamento foi aprovado. Retorna a empresa creditada (ou null). */
export async function creditarPacote(p: Pagamento): Promise<string | null> {
  const empresaId = empresaDaReferencia(p.external_reference);
  if (!empresaId || p.status !== "approved") return null;
  const { supabaseAdmin: adm } = await import("@/integrations/supabase/client.server");
  const r = await adm.from("pacotes_ia" as "profiles").upsert(
    {
      empresa_id: empresaId,
      mp_payment_id: String(p.id),
      leituras: LEITURAS_IA.pacote.leituras,
      valor: p.transaction_amount ?? LEITURAS_IA.pacote.valor,
    } as never,
    { onConflict: "mp_payment_id", ignoreDuplicates: true },
  );
  // Já creditado antes (mesmo pagamento): nada a fazer.
  if (r.error && r.error.code !== "23505" && !/duplicate key/i.test(r.error.message))
    throw new Error(r.error.message);
  return empresaId;
}
