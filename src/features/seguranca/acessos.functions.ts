// Registro dos aparelhos que acessam cada conta e aviso por e-mail de acesso novo.
// O e-mail sai pela Resend (segredo RESEND_API_KEY no Lovable); sem o segredo, o acesso
// novo continua registrado e aparece em Minha conta, só não manda e-mail.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** "Chrome no Windows", "Safari no iPhone"… */
export function descreverAparelho(ua: string): string {
  const nav = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /SamsungBrowser/.test(ua)
        ? "Samsung Internet"
        : /Firefox\//.test(ua)
          ? "Firefox"
          : /Chrome\//.test(ua)
            ? "Chrome"
            : /Safari\//.test(ua)
              ? "Safari"
              : "Navegador";
  const so = /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Windows/.test(ua)
          ? "Windows"
          : /Mac OS X|Macintosh/.test(ua)
            ? "Mac"
            : /CrOS/.test(ua)
              ? "Chromebook"
              : /Linux/.test(ua)
                ? "Linux"
                : "aparelho desconhecido";
  return `${nav} no ${so}`;
}

async function enviarEmail(para: string, assunto: string, html: string) {
  const chave = process.env["RESEND_API_KEY"];
  if (!chave) return false;
  const de = process.env["EMAIL_REMETENTE"] || "Corretix <seguranca@corretix.com.br>";
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${chave}`, "content-type": "application/json" },
    body: JSON.stringify({ from: de, to: [para], subject: assunto, html }),
  });
  if (!r.ok) console.error("[acessos] e-mail", r.status, await r.text().catch(() => ""));
  return r.ok;
}

export const registrarAcesso = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { dispositivo: string }) => {
    const id = String(d?.dispositivo ?? "");
    if (!/^[\w-]{8,64}$/.test(id)) throw new Error("Aparelho inválido.");
    return { dispositivo: id };
  })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin: adm } = await import("@/integrations/supabase/client.server");
    const { getRequestHeader } = await import("@tanstack/react-start/server");
    const ua = getRequestHeader("user-agent") ?? "";
    const ip =
      getRequestHeader("cf-connecting-ip") ??
      getRequestHeader("x-forwarded-for")?.split(",")[0]?.trim() ??
      null;
    const descricao = descreverAparelho(ua);
    const tabela = adm.from("acessos_dispositivos" as "profiles");
    const existentes = await adm
      .from("acessos_dispositivos" as "profiles")
      .select("dispositivo")
      .eq("user_id" as never, context.userId as never);
    if (existentes.error) return { novo: false, email: false }; // tabela ainda não criada
    const lista = (existentes.data ?? []) as unknown as { dispositivo: string }[];
    const novo = !lista.some((x) => x.dispositivo === data.dispositivo);
    const agora = new Date().toISOString();
    if (novo) {
      await tabela.insert({
        user_id: context.userId,
        dispositivo: data.dispositivo,
        descricao,
        ip,
        primeiro_acesso: agora,
        ultimo_acesso: agora,
      } as never);
    } else {
      await adm
        .from("acessos_dispositivos" as "profiles")
        .update({ ultimo_acesso: agora, ip, descricao } as never)
        .eq("user_id" as never, context.userId as never)
        .eq("dispositivo" as never, data.dispositivo as never);
    }
    // Avisa quando entra um aparelho novo (não no primeiro acesso da conta).
    let email = false;
    if (novo && lista.length > 0) {
      const { data: u } = await adm.auth.admin.getUserById(context.userId);
      const para = u?.user?.email;
      if (para) {
        const quando = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
        email = await enviarEmail(
          para,
          "Novo acesso à sua conta Corretix",
          `<div style="font-family:Arial,sans-serif;font-size:15px;color:#14213d;max-width:520px">
            <p><strong>Sua conta Corretix foi acessada de um aparelho novo.</strong></p>
            <p>Aparelho: ${esc(descricao)}<br>Data: ${esc(quando)} (horário de Brasília)${ip ? `<br>IP: ${esc(ip)}` : ""}</p>
            <p>Se foi você, não precisa fazer nada.</p>
            <p>Se <strong>não</strong> foi você: entre no Corretix, troque a senha em Configurações → Minha conta,
            clique em <em>Sair de todos os aparelhos</em> e ative a verificação em duas etapas.</p>
            <p style="color:#5b6b82;font-size:13px">Corretix · aviso automático de segurança</p>
          </div>`,
        ).catch(() => false);
      }
    }
    return { novo, email };
  });
