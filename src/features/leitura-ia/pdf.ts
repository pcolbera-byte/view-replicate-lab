// Prepara o PDF no navegador: tira o texto das páginas e, das páginas sem texto (PDF
// escaneado ou "imagem"), uma foto reduzida. O PDF em si não sai do computador.
import { LIMITES_LEITURA, type PedidoLeitura } from "./esquema";

const MIN_TEXTO_PAGINA = 200;
const LARGURA = 1000;

async function carregarPdfjs() {
  // Versão "legacy": traz as funções novas que navegadores um pouco mais antigos não têm
  // (ex.: Uint8Array.toHex), para a leitura funcionar em qualquer Chrome/Edge/Safari atual.
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const worker = await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
}

async function foto(
  page: {
    getViewport: (o: { scale: number }) => { width: number; height: number };
    render: (p: never) => { promise: Promise<void> };
  },
  qualidade: number,
): Promise<string> {
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: LARGURA / base.width });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Este navegador não consegue ler o PDF.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, canvas, viewport } as never).promise;
  return canvas.toDataURL("image/jpeg", qualidade);
}

export async function prepararPdf(arquivo: File): Promise<PedidoLeitura & { paginas: number }> {
  if (arquivo.size > 25 * 1024 * 1024) throw new Error("PDF maior que 25 MB.");
  const pdfjs = await carregarPdfjs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()) })
    .promise;
  const textos: string[] = [];
  const imagens: string[] = [];
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      const t = tc.items
        .map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : " ") : ""))
        .join("")
        .replace(/[ \t]+/g, " ")
        .trim();
      if (t.length >= MIN_TEXTO_PAGINA) textos.push(`[página ${i}]\n${t}`);
      else if (imagens.length < LIMITES_LEITURA.imagens) {
        let img = await foto(page as never, 0.72);
        if (img.length > LIMITES_LEITURA.bytesImagem) img = await foto(page as never, 0.5);
        if (img.length <= LIMITES_LEITURA.bytesImagem) imagens.push(img);
      }
      page.cleanup();
    }
  } finally {
    void doc.destroy();
  }
  return {
    arquivo: arquivo.name,
    texto: textos.join("\n\n").slice(0, LIMITES_LEITURA.texto),
    imagens,
    paginas: doc.numPages,
  };
}
