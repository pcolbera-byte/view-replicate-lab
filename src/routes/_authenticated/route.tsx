import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/app/app-shell";
import { lerSnapshot, semConexao } from "@/lib/offline/snapshot";
import { pendencia2fa } from "@/features/seguranca/dois-fatores";

// Todas as páginas operacionais exigem login. Os dados só são lidos no navegador (ssr: false),
// com a sessão do usuário; o isolamento por corretora é garantido pelo RLS do banco.
export const Route = createFileRoute("/_authenticated")({
  staticData: { sitemap: "exclude-subtree" },
  // Telas internas não aparecem no Google.
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }),
  ssr: false,
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getSession();
    if (!data.session) {
      // Sem internet a sessão vencida não renova: com a cópia local, segue em modo consulta.
      if (semConexao(error) && (await lerSnapshot())) return { user: null };
      throw redirect({ to: "/auth" });
    }
    // Verificação em duas etapas: falta o código (ou ativar, se a corretora exige).
    if (!semConexao()) {
      const p = await pendencia2fa().catch(() => "ok" as const);
      if (p !== "ok") throw redirect({ to: "/dois-fatores" });
    }
    return { user: data.session.user };
  },
  component: () => (
    <AppShell>
      <Outlet />
    </AppShell>
  ),
});
