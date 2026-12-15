// Valores em reais no formato brasileiro (000.000,00).
const fmt = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatarMoeda(v: string | number | null | undefined): string {
  if (v === "" || v === null || v === undefined) return "";
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? fmt.format(n) : "";
}

/** Texto digitado → valor ("1234.56"); vazio = "". */
export function lerMoeda(texto: string, negativo = false): string {
  const digitos = texto
    .replace(/\D/g, "")
    .replace(/^0+(?=\d)/, "")
    .slice(0, 13);
  if (!digitos) return negativo && texto.includes("-") ? "-0.00" : "";
  const n = Number(digitos) / 100;
  const sinal = negativo && texto.includes("-") ? -1 : 1;
  return (sinal * n).toFixed(2);
}
