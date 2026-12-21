import { createFileRoute } from "@tanstack/react-router";
import { LandingPage } from "@/features/landing/landing-page";
import { FAQ } from "@/features/landing/faq";
import { LEGAL } from "@/lib/legal";
import { PLANO } from "@/lib/plano";
import { SITE, jsonLd } from "@/lib/seo";

const titulo = "Sistema para corretora de seguros | Corretix";
const descricao =
  "Sistema para corretora de seguros: renovações, apólices, parcelas, comissões e endossos num só lugar, com leitura de PDF por IA. Teste 14 dias grátis.";

export const Route = createFileRoute("/")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: titulo },
      { name: "description", content: descricao },
      { property: "og:title", content: titulo },
      { property: "og:description", content: descricao },
      { property: "og:type", content: "website" },
      { property: "og:url", content: `${SITE.url}/` },
      { property: "og:image", content: SITE.imagem },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: titulo },
      { name: "twitter:description", content: descricao },
    ],
    links: [{ rel: "canonical", href: `${SITE.url}/` }],
    // Dados estruturados: o Google entende o que é o produto, o preço e as dúvidas frequentes.
    scripts: [
      jsonLd({
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "Organization",
            "@id": `${SITE.url}/#organizacao`,
            name: SITE.nome,
            url: `${SITE.url}/`,
            logo: `${SITE.url}/icons/icon-512.png`,
            email: LEGAL.email,
          },
          {
            "@type": "WebSite",
            "@id": `${SITE.url}/#site`,
            name: SITE.nome,
            url: `${SITE.url}/`,
            inLanguage: "pt-BR",
            publisher: { "@id": `${SITE.url}/#organizacao` },
          },
          {
            "@type": "SoftwareApplication",
            name: "Corretix — sistema para corretora de seguros",
            url: `${SITE.url}/`,
            image: SITE.imagem,
            description: descricao,
            applicationCategory: "BusinessApplication",
            applicationSubCategory: "Gestão de corretora de seguros",
            operatingSystem: "Web, Android, iOS",
            inLanguage: "pt-BR",
            offers: {
              "@type": "Offer",
              price: PLANO.valor.toFixed(2),
              priceCurrency: "BRL",
              description: `Plano mensal com ${PLANO.testeDias} dias de teste grátis`,
              url: `${SITE.url}/#preco`,
            },
            publisher: { "@id": `${SITE.url}/#organizacao` },
          },
          {
            "@type": "FAQPage",
            mainEntity: FAQ.map(([pergunta, resposta]) => ({
              "@type": "Question",
              name: pergunta,
              acceptedAnswer: { "@type": "Answer", text: resposta },
            })),
          },
        ],
      }),
    ],
  }),
  component: LandingPage,
});
