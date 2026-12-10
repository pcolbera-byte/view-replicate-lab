// Refaz as parcelas e as comissões previstas de uma apólice (ex.: mudou a quantidade de
// parcelas, o prêmio ou o início da vigência depois de gerar). Só quando nada foi pago,
// recebido, conciliado ou repassado — senão a pessoa ajusta as parcelas uma a uma.
import { supabase } from "@/integrations/supabase/client";
import type { Workspace } from "@/lib/data/workspace";

export function bloqueioRefazerParcelas(ws: Workspace, apoliceId: string): string | null {
  if (!ws.isAdmin) return "Só o administrador pode refazer as parcelas.";
  const parcelas = ws.parcelas.filter((p) => p.apolice_id === apoliceId);
  const comissoes = ws.comissoes.filter((c) => c.apolice_id === apoliceId);
  const extras = ws as unknown as { repasse_itens?: { comissao_id: string }[] };
  const repassadas = new Set((extras.repasse_itens ?? []).map((r) => r.comissao_id));
  const x = (v: unknown) => v as Record<string, unknown>;
  if (parcelas.some((p) => p.status === "Pago"))
    return "Há parcela paga nesta apólice. Ajuste as parcelas uma a uma (clique na parcela).";
  if (parcelas.some((p) => x(p)["endosso_id"]) || comissoes.some((c) => x(c)["endosso_id"]))
    return "Esta apólice tem parcelas de endosso. Ajuste as parcelas uma a uma (clique na parcela).";
  if (
    comissoes.some((c) => c.status === "Recebida" || x(c)["conciliacao_id"] || repassadas.has(c.id))
  )
    return "Há comissão recebida, conciliada ou repassada nesta apólice. Ajuste as parcelas uma a uma.";
  return null;
}

export async function refazerParcelas(ws: Workspace, apoliceId: string, qtd: number) {
  const bloqueio = bloqueioRefazerParcelas(ws, apoliceId);
  if (bloqueio) throw new Error(bloqueio);
  if (!(qtd >= 1 && qtd <= 24)) throw new Error("Quantidade de parcelas inválida (1 a 24).");
  const com = ws.comissoes.filter((c) => c.apolice_id === apoliceId).map((c) => c.id);
  const par = ws.parcelas.filter((p) => p.apolice_id === apoliceId).map((p) => p.id);
  if (com.length) {
    const r = await supabase.from("comissoes").delete().in("id", com);
    if (r.error) throw new Error(r.error.message);
  }
  if (par.length) {
    const r = await supabase.from("parcelas").delete().in("id", par);
    if (r.error) throw new Error(r.error.message);
  }
  const g = await supabase.rpc("gerar_parcelas", { _apolice_id: apoliceId, _qtd: qtd });
  if (g.error) throw new Error(g.error.message);
}
