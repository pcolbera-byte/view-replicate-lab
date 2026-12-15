// Abre a leitura de PDF de qualquer lugar (botão "Renovada", menu +, telas), sem depender de
// onde o diálogo está montado: o LerPdfHost (no layout) escuta este aviso.
export type PedidoLeituraPdf = {
  /** Renovação desta apólice: cliente e apólice anterior já definidos. */
  renovacaoDe?: string | undefined;
};

const EVENTO = "corretix:ler-pdf";

export function abrirLeituraPdf(pedido: PedidoLeituraPdf = {}): void {
  window.dispatchEvent(new CustomEvent<PedidoLeituraPdf>(EVENTO, { detail: pedido }));
}

export function ouvirLeituraPdf(cb: (p: PedidoLeituraPdf) => void): () => void {
  const h = (e: Event) => cb((e as CustomEvent<PedidoLeituraPdf>).detail ?? {});
  window.addEventListener(EVENTO, h);
  return () => window.removeEventListener(EVENTO, h);
}
