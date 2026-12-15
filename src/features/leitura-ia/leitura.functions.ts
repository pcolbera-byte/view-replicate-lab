// Lê uma proposta / apólice / endosso com IA (Lovable AI) e devolve os dados para o corretor
// conferir. O arquivo não é guardado aqui: só o texto e as imagens das páginas passam pela IA.
// Fica registrado apenas que houve uma leitura (sem dados do cliente), para o limite diário.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  ESQUEMA_LEITURA,
  INSTRUCOES_LEITURA,
  LIMITES_LEITURA,
  type LeituraDoc,
  type PedidoLeitura,
} from "./esquema";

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
    const perfil = await adm
      .from("profiles")
      .select("empresa_id")
      .eq("id", context.userId)
      .maybeSingle();
    const empresaId = perfil.data?.empresa_id;
    if (!empresaId) throw new Error("Usuário sem corretora.");

    // Limite diário por corretora (protege o custo). Sem a tabela ainda, não limita.
    const limite = Number(process.env["IA_LEITURAS_DIA"] || 80);
    const desde = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const usadas = await adm
      .from("leituras_ia" as "profiles")
      .select("id", { count: "exact", head: true })
      .eq("empresa_id", empresaId)
      .gte("created_at" as never, desde as never);
    if (!usadas.error && (usadas.count ?? 0) >= limite)
      throw new Error(
        `Limite de ${limite} leituras em 24 horas atingido. Tente novamente mais tarde.`,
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
      const doc = extrair((await r.json()) as RespostaIA);
      if (!doc) {
        ultimoErro = "resposta sem dados";
        continue;
      }
      await adm.from("leituras_ia" as "profiles").insert({
        empresa_id: empresaId,
        user_id: context.userId,
        paginas: data.imagens.length,
        tipo_documento: doc.tipo_documento ?? "",
        modelo,
      } as never);
      return doc;
    }
    console.error("leitura IA falhou:", ultimoErro);
    throw new Error("Não foi possível ler o documento agora. Tente de novo em instantes.");
  });
