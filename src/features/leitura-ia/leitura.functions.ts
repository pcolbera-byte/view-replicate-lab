// Lê uma proposta / apólice / endosso com IA (Lovable AI) e devolve os dados para o corretor
// conferir. O arquivo não é guardado aqui: só o texto e as imagens das páginas passam pela IA.
// Fica registrado apenas que houve uma leitura (sem dados do cliente), para o limite mensal
// de cada corretora (padrão ou o definido pelo dono da plataforma).
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { LEITURAS_IA } from "@/lib/plano";
import {
  ESQUEMA_LEITURA,
  INSTRUCOES_LEITURA,
  LIMITE_PADRAO_MES,
  LIMITES_LEITURA,
  inicioDoMesSP,
  type LeituraDoc,
  type PedidoLeitura,
  type UsoLeituras,
} from "./esquema";

type Adm = (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"];

/** Leituras do mês (incluídas no plano), limite da corretora e saldo de pacotes comprados.
 * Sem as tabelas ainda: nada usado e sem pacotes. */
async function usoDaEmpresa(adm: Adm, empresaId: string): Promise<UsoLeituras> {
  const padrao = Number(process.env["IA_LEITURAS_MES"] || LIMITE_PADRAO_MES);
  const leituras = () =>
    adm
      .from("leituras_ia" as "profiles")
      .select("id", { count: "exact", head: true })
      .eq("empresa_id", empresaId);
  const [doMes, extrasUsadas, pacotes, emp] = await Promise.all([
    leituras()
      .gte("created_at" as never, inicioDoMesSP() as never)
      .eq("extra" as never, false as never),
    leituras().eq("extra" as never, true as never),
    adm
      .from("pacotes_ia" as "profiles")
      .select("leituras" as "id")
      .eq("empresa_id", empresaId),
    adm
      .from("empresas")
      .select("limite_leituras_ia" as "id")
      .eq("id", empresaId)
      .maybeSingle(),
  ]);
  const proprio = emp.error
    ? null
    : (emp.data as { limite_leituras_ia?: number | null } | null)?.limite_leituras_ia;
  const compradas = pacotes.error
    ? 0
    : ((pacotes.data ?? []) as unknown as { leituras: number }[]).reduce(
        (t, p) => t + Number(p.leituras || 0),
        0,
      );
  return {
    usadas: doMes.error ? 0 : (doMes.count ?? 0),
    limite: typeof proprio === "number" ? proprio : padrao,
    extras: Math.max(0, compradas - (extrasUsadas.error ? 0 : (extrasUsadas.count ?? 0))),
  };
}

async function empresaDoUsuario(adm: Adm, userId: string): Promise<string> {
  const perfil = await adm.from("profiles").select("empresa_id").eq("id", userId).maybeSingle();
  const empresaId = perfil.data?.empresa_id;
  if (!empresaId) throw new Error("Usuário sem corretora.");
  return empresaId;
}

export const usoLeiturasIa = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<UsoLeituras> => {
    const { supabaseAdmin: adm } = await import("@/integrations/supabase/client.server");
    return usoDaEmpresa(adm, await empresaDoUsuario(adm, context.userId));
  });

const URL_IA = "https://ai.gateway.lovable.dev/v1/chat/completions";
const MODELOS_PADRAO = ["google/gemini-3.7-flash", "google/gemini-2.5-flash"];

function validar(d: PedidoLeitura): PedidoLeitura {
  if (!d || typeof d !== "object") throw new Error("Pedido inválido.");
  const texto = typeof d.texto === "string" ? d.texto.slice(0, LIMITES_LEITURA.texto) : "";
  const imagens = Array.isArray(d.imagens) ? d.imagens : [];
  if (imagens.length > LIMITES_LEITURA.imagens) throw new Error("Páginas demais para ler.");
  for (const i of imagens)
    if (
      typeof i !== "string" ||
      !/^data:image\/(jpeg|png);base64,/.test(i) ||
      i.length > LIMITES_LEITURA.bytesImagem * 1.4
    )
      throw new Error("Imagem de página inválida.");
  if (!texto.trim() && !imagens.length) throw new Error("Não há nada para ler neste PDF.");
  return { arquivo: String(d.arquivo ?? "").slice(0, 120), texto, imagens };
}

type RespostaIA = {
  choices?: {
    message?: {
      content?: string | null;
      tool_calls?: { function?: { name?: string; arguments?: string } }[];
    };
  }[];
};

function extrair(r: RespostaIA): LeituraDoc | null {
  const msg = r.choices?.[0]?.message;
  const bruto =
    msg?.tool_calls?.find((t) => t.function?.arguments)?.function?.arguments ?? msg?.content ?? "";
  const json = bruto.slice(bruto.indexOf("{"), bruto.lastIndexOf("}") + 1);
  if (!json) return null;
  try {
    const d = JSON.parse(json) as LeituraDoc;
    return d && typeof d === "object" ? d : null;
  } catch {
    return null;
  }
}

export const lerDocumentoSeguro = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(validar)
  .handler(async ({ data, context }) => {
    const chave = process.env["LOVABLE_API_KEY"];
    if (!chave)
      throw new Error(
        "A leitura com IA ainda não está ativada neste servidor (falta ativar o Lovable AI).",
      );
    const { supabaseAdmin: adm } = await import("@/integrations/supabase/client.server");
    const empresaId = await empresaDoUsuario(adm, context.userId);
    const uso = await usoDaEmpresa(adm, empresaId);
    const extra = uso.usadas >= uso.limite;
    if (extra && uso.extras <= 0)
      throw new Error(
        `As ${uso.limite} leituras deste mês já foram usadas. Compre um pacote extra ou aguarde o dia 1º.`,
      );

    const conteudo: (
      { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }
    )[] = [
      {
        type: "text",
        text:
          `Arquivo: ${data.arquivo || "documento.pdf"}\n` +
          (data.texto.trim()
            ? `Texto extraído do PDF (pode estar fora de ordem):\n${data.texto}`
            : "O PDF não tem texto; leia as imagens das páginas."),
      },
      ...data.imagens.map((url) => ({ type: "image_url" as const, image_url: { url } })),
    ];

    const modelos = process.env["IA_MODELO"]
      ? [process.env["IA_MODELO"], ...MODELOS_PADRAO]
      : MODELOS_PADRAO;
    let ultimoErro = "";
    for (const modelo of modelos) {
      const r = await fetch(process.env["IA_URL"] || URL_IA, {
        method: "POST",
        headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: modelo,
          messages: [
            { role: "system", content: INSTRUCOES_LEITURA },
            { role: "user", content: conteudo },
          ],
          tools: [
            {
              type: "function",
              function: {
                name: "registrar_documento",
                description: "Registra os dados lidos do documento de seguro.",
                parameters: ESQUEMA_LEITURA,
              },
            },
          ],
          tool_choice: { type: "function", function: { name: "registrar_documento" } },
        }),
      });
      if (r.status === 429)
        throw new Error("Muitas leituras ao mesmo tempo. Aguarde um minuto e tente de novo.");
      if (r.status === 402)
        throw new Error(
          "Os créditos de IA da plataforma acabaram. Avise o suporte do Corretix para liberar.",
        );
      if (!r.ok) {
        ultimoErro = `${r.status} ${(await r.text()).slice(0, 300)}`;
        // Modelo indisponível: tenta o próximo da lista.
        if (r.status === 400 || r.status === 404) continue;
        break;
      }
      // Resposta 200 é cobrada pela IA: conta a leitura mesmo se vier sem dados.
      const doc = extrair((await r.json()) as RespostaIA);
      await adm.from("leituras_ia" as "profiles").insert({
        empresa_id: empresaId,
        user_id: context.userId,
        paginas: data.imagens.length,
        tipo_documento: doc?.tipo_documento ?? "",
        modelo,
        ...(extra ? { extra: true } : {}),
      } as never);
      if (doc) return doc;
      ultimoErro = "resposta sem dados";
      break;
    }
    console.error("leitura IA falhou:", ultimoErro);
    throw new Error("Não foi possível ler o documento agora. Tente de novo em instantes.");
  });

async function exigirAdmin(adm: Adm, userId: string) {
  const r = await adm
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "admin")
    .limit(1);
  if (!r.data?.length) throw new Error("Só o administrador da corretora pode comprar leituras.");
}

function origem(): string {
  const req = getRequest();
  const fwd = req.headers.get("x-forwarded-host");
  return fwd ? `https://${fwd}` : new URL(req.url).origin;
}

/** Abre o pagamento (Mercado Pago) de um pacote de leituras extras. */
export const comprarPacoteIa = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin: adm } = await import("@/integrations/supabase/client.server");
    const empresaId = await empresaDoUsuario(adm, context.userId);
    await exigirAdmin(adm, context.userId);
    const { criarPreferencia } = await import("@/lib/billing/mercadopago.server");
    const { referenciaPacote } = await import("@/lib/billing/pacotes-ia.server");
    const { data: u } = await adm.auth.admin.getUserById(context.userId);
    const base = origem();
    const pref = await criarPreferencia({
      titulo: `Corretix — ${LEITURAS_IA.pacote.leituras} leituras de PDF com IA`,
      valor: LEITURAS_IA.pacote.valor,
      referencia: referenciaPacote(empresaId),
      voltarPara: `${base}/configuracoes?aba=assinatura&pacote_ia=1`,
      avisos: `${base}/api/mercadopago?source_news=webhooks`,
      email: u?.user?.email ?? undefined,
    });
    if (!pref.init_point) throw new Error("O Mercado Pago não devolveu o link de pagamento.");
    return { url: pref.init_point };
  });

/** Na volta do Mercado Pago: confere o pagamento na hora (o aviso automático pode demorar). */
export const confirmarPacoteIa = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { paymentId: string }) => {
    const id = String(d?.paymentId ?? "");
    if (!/^\d{1,20}$/.test(id)) throw new Error("Pagamento inválido.");
    return { paymentId: id };
  })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin: adm } = await import("@/integrations/supabase/client.server");
    const empresaId = await empresaDoUsuario(adm, context.userId);
    const { buscarPagamento } = await import("@/lib/billing/mercadopago.server");
    const { creditarPacote, empresaDaReferencia } = await import("@/lib/billing/pacotes-ia.server");
    const p = await buscarPagamento(data.paymentId);
    if (empresaDaReferencia(p.external_reference) !== empresaId)
      throw new Error("Este pagamento não é desta corretora.");
    const creditado = !!(await creditarPacote(p));
    return { status: p.status, creditado, uso: await usoDaEmpresa(adm, empresaId) };
  });
