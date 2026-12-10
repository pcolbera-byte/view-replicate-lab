// Verificação em duas etapas (código de 6 dígitos de um aplicativo autenticador).
// Usa o MFA (TOTP) do próprio Supabase; o banco também exige o código (my_empresa_id).
import { supabase } from "@/integrations/supabase/client";
import { rpcSemTipos } from "@/lib/data/workspace";

export type Situacao2fa = { ativa: boolean; exigida: boolean; aal: string };

/** O que falta para entrar: nada, digitar o código, ou ativar (corretora exige). */
export async function pendencia2fa(): Promise<"ok" | "codigo" | "ativar"> {
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error || !data) return "ok";
  if (data.currentLevel === "aal2") return "ok";
  if (data.nextLevel === "aal2") return "codigo";
  // Sem fator: só precisa se a corretora exigir (a função não existe antes da atualização).
  const s = await rpcSemTipos<Situacao2fa | null>("situacao_2fa").catch(() => null);
  return s?.exigida && !s.ativa ? "ativar" : "ok";
}

export async function fatorAtivo() {
  const { data } = await supabase.auth.mfa.listFactors();
  return data?.totp?.find((f) => f.status === "verified") ?? null;
}

/** Começa a ativação: devolve o QR code (imagem) e o código para digitar no aplicativo. */
export async function iniciarAtivacao() {
  // Descarta tentativas anteriores não concluídas (o Supabase não aceita nomes repetidos).
  const { data: lista } = await supabase.auth.mfa.listFactors();
  for (const f of lista?.all ?? [])
    if (f.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: `Corretix ${new Date().toLocaleDateString("pt-BR")}`,
    issuer: "Corretix",
  });
  if (error) throw new Error(error.message);
  return { factorId: data.id, qr: qrComoImagem(data.totp.qr_code), segredo: data.totp.secret };
}

export async function confirmarCodigo(factorId: string, codigo: string) {
  const code = codigo.replace(/\D/g, "");
  if (code.length !== 6) throw new Error("Digite os 6 números do aplicativo.");
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (error)
    throw new Error(
      /invalid|expired/i.test(error.message)
        ? "Código incorreto ou vencido. Confira a hora do celular e digite o código atual."
        : error.message,
    );
}

export async function desativar(factorId: string) {
  const { error } = await supabase.auth.mfa.unenroll({ factorId });
  if (error) throw new Error(error.message);
  await supabase.auth.refreshSession();
}

/** O QR vem como SVG; codifica para virar imagem sem quebrar em "#" (cores) no endereço. */
function qrComoImagem(qr: string): string {
  const m = qr.match(/^data:image\/svg\+xml;[^,]*,(.*)$/s);
  const svg = m ? m[1]! : qr.trim().startsWith("<") ? qr : null;
  if (!svg) return qr;
  let bruto = svg;
  try {
    bruto = decodeURIComponent(svg);
  } catch {
    /* já é texto puro */
  }
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(bruto)}`;
}
