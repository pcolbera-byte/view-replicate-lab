// Endosso lido do PDF esperando a ficha da apólice abrir: a aba Endossos abre já com o
// formulário preenchido para o corretor conferir e salvar.
export type EndossoPendente = {
  tipo: string;
  numero: string;
  data: string;
  inicio: string;
  /** Diferença de prêmio total (com IOF) e líquida; negativas = restituição. */
  premio: number | null;
  liquido: number | null;
  descricao: string;
  veiculo?: {
    placa: string;
    marca: string;
    modelo: string;
    ano_fabricacao: string;
    ano_modelo: string;
    chassi: string;
    combustivel: string;
  } | null;
  forma: string;
  parcelas: number | null;
  franquia: number | null;
  condutor?: string;
  classeBonus?: string;
};

const pendentes = new Map<string, EndossoPendente>();

export function guardarEndossoPendente(apoliceId: string, e: EndossoPendente) {
  pendentes.set(apoliceId, e);
}
export function temEndossoPendente(apoliceId: string): boolean {
  return pendentes.has(apoliceId);
}
export function tomarEndossoPendente(apoliceId: string): EndossoPendente | null {
  const e = pendentes.get(apoliceId) ?? null;
  pendentes.delete(apoliceId);
  return e;
}
