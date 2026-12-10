// Remover a verificação em duas etapas de um usuário (perdeu o celular, trocou de aparelho).
// Pode: o administrador da mesma corretora ou o dono da plataforma — e, se quem pede usa a
// verificação, só depois de ter digitado o código nesta sessão.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const removerDoisFatores = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { userId: string }) => {
    if (!d?.userId || typeof d.userId !== "string") throw new Error("Usuário inválido.");
    return { userId: d.userId };
  })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin: adm } = await import("@/integrations/supabase/client.server");
    const aal = (context.claims as { aal?: string } | undefined)?.aal ?? "aal1";
    const { data: meus } = await adm.auth.admin.mfa.listFactors({ userId: context.userId });
    if (aal !== "aal2" && meus?.factors?.some((f) => f.status === "verified"))
      throw new Error("Entre com o seu código de verificação antes de fazer isso.");

    const perfis = await adm
      .from("profiles")
      .select("id, empresa_id")
      .in("id", [context.userId, data.userId]);
    if (perfis.error) throw new Error(perfis.error.message);
    const eu = perfis.data?.find((p) => p.id === context.userId);
    const alvo = perfis.data?.find((p) => p.id === data.userId);
    if (!alvo) throw new Error("Usuário não encontrado.");
    const papeis = await adm
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId)
      .eq("role", "admin");
    const ehAdminDaCorretora = !!papeis.data?.length && eu?.empresa_id === alvo.empresa_id;
    const dono = await adm
      .from("plataforma_donos" as "profiles")
      .select("user_id")
      .eq("user_id" as never, context.userId as never)
      .limit(1);
    const ehDono = !dono.error && !!dono.data?.length;
    if (!ehAdminDaCorretora && !ehDono)
      throw new Error("Só o administrador da corretora pode remover a verificação.");

    const { data: f, error } = await adm.auth.admin.mfa.listFactors({ userId: data.userId });
    if (error) throw new Error(error.message);
    for (const x of f?.factors ?? []) {
      const r = await adm.auth.admin.mfa.deleteFactor({ id: x.id, userId: data.userId });
      if (r.error) throw new Error(r.error.message);
    }
    // O dono mexendo em outra corretora fica no registro de acessos que a corretora vê.
    if (ehDono && !ehAdminDaCorretora)
      await adm.from("dono_acessos" as "profiles").insert({
        user_id: context.userId,
        acao: "remover_2fa",
        corretora_id: alvo.empresa_id,
        detalhes: { usuario: data.userId },
      } as never);
    return { removidos: f?.factors?.length ?? 0 };
  });
