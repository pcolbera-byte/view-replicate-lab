// Títulos, descrições e dados para o Google e para as prévias de link (WhatsApp, Facebook…).
export const SITE = {
  url: "https://corretix.com.br",
  nome: "Corretix",
  imagem: "https://corretix.com.br/og-image.png",
} as const;

type Opcoes = {
  /** Caminho público da página (ex.: "/termos"): vira o endereço canônico. */
  path?: string | undefined;
  /** Página que não deve aparecer no Google (login, telas internas). */
  noindex?: boolean | undefined;
};

export function pageHead(
  title: string,
  description = "Gestão da carteira da corretora de seguros.",
  { path, noindex }: Opcoes = {},
) {
  const full = `${title} — Corretix`;
  return {
    meta: [
      { title: full },
      { name: "description", content: description },
      { property: "og:title", content: full },
      { property: "og:description", content: description },
      { property: "og:image", content: SITE.imagem },
      ...(path ? [{ property: "og:url", content: `${SITE.url}${path}` }] : []),
      ...(noindex ? [{ name: "robots", content: "noindex, nofollow" }] : []),
    ],
    links: path ? [{ rel: "canonical", href: `${SITE.url}${path}` }] : [],
  };
}

/** Dados estruturados (schema.org) num <script type="application/ld+json">. */
export function jsonLd(dados: unknown) {
  return { type: "application/ld+json", children: JSON.stringify(dados) };
}
