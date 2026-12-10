// Utilidades da sessão (aparelho e opções de saída automática).

export const CHAVE_ATIVIDADE = "corretix-ultima-atividade";
const CHAVE_APARELHO = "corretix-aparelho";

export function ler(k: string, s: Storage = localStorage) {
  try {
    return s.getItem(k);
  } catch {
    return null;
  }
}
export function gravar(k: string, v: string, s: Storage = localStorage) {
  try {
    s.setItem(k, v);
  } catch {
    /* sem armazenamento */
  }
}

/** Identificador deste navegador (aleatório, só para reconhecer o aparelho). */
export function idDoAparelho(): string {
  let id = ler(CHAVE_APARELHO);
  if (!id || !/^[\w-]{8,64}$/.test(id)) {
    id = crypto.randomUUID();
    gravar(CHAVE_APARELHO, id);
  }
  return id;
}

export const OPCOES_INATIVIDADE = [
  { min: 30, rotulo: "30 minutos" },
  { min: 60, rotulo: "1 hora" },
  { min: 120, rotulo: "2 horas" },
  { min: 240, rotulo: "4 horas" },
  { min: 480, rotulo: "8 horas" },
  { min: 0, rotulo: "Nunca" },
] as const;
