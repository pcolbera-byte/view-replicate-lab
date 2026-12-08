// Leitura do banco do Mais Corret (.mdb) para preparar o envio de volta.
import { senhaDoMdb } from "./senha";
/* eslint-disable @typescript-eslint/no-explicit-any */

export type BancoMais = {
  clientes: any[];
  fones: any[];
  emails: any[];
  enderecos: any[];
  pastas: any[];
  propostas: any[];
  parcelas: any[];
  comissoes: any[];
  ramos: any[];
  seguradoras: any[];
  produtores: any[];
  /** Tamanho máximo (em caracteres) de cada campo de texto, por tabela. */
  limites: Record<string, Record<string, number>>;
  /** Campos que o próprio Mais deixa vazios (na maioria dos registros recentes), por tabela. */
  nulos: Record<string, string[]>;
  /** Itens de auto e rateios (para corrigir o que envios anteriores gravaram). */
  itensauto: any[];
  rateio: any[];
  /** Senha do banco (o Mais Corret protege o .mdb com senha), para o executor abrir. */
  senha: string | null;
  /** Vínculos gravados pelos envios anteriores (tabela criada pelo próprio envio). */
  sync: { uuid: string; tabela: string; chave: number }[];
};

export function lerBancoMaisDeBuffer(MDBReader: any, buf: unknown): BancoMais {
  const reader = new MDBReader(buf);
  const nomes: string[] = reader.getTableNames();
  if (!nomes.includes("clientes") || !nomes.includes("seg_proposta"))
    throw new Error("Este arquivo não parece ser o banco do Mais Corret.");
  const t = (n: string): any[] => (nomes.includes(n) ? reader.getTable(n).getData() : []);
  const limites: Record<string, Record<string, number>> = {};
  for (const n of nomes) {
    if (n.startsWith("MSys")) continue;
    const l: Record<string, number> = {};
    for (const c of reader.getTable(n).getColumns() as {
      name: string;
      type: string;
      size?: number;
    }[])
      // Jet 4 grava o tamanho do texto em bytes (2 por caractere).
      if (c.type === "text" && c.size) l[c.name] = Math.max(1, Math.floor(c.size / 2));
    limites[n] = l;
  }
  // O Access preenche os campos omitidos com o valor padrão (0, "N"...), mas o Mais grava
  // vazio — e algumas listas do Mais não aceitam 0. Por isso o envio grava vazio nesses campos.
  const nulos: Record<string, string[]> = {};
  for (const n of [
    "clientes",
    "seg_pastas",
    "seg_proposta",
    "itensauto",
    "parcelas",
    "comissao_parcelas",
    "comissao_rateio",
    "telefonecliente",
    "internetcliente",
    "enderecocliente",
    "seguradoras",
  ]) {
    if (!nomes.includes(n)) continue;
    const tb = reader.getTable(n);
    const rows: any[] = tb.getData().slice(-600);
    if (!rows.length) continue;
    nulos[n] = (tb.getColumnNames() as string[]).filter(
      (c) => rows.filter((r) => r[c] == null).length / rows.length > 0.5,
    );
  }
  return {
    limites,
    nulos,
    itensauto: t("itensauto"),
    rateio: t("comissao_rateio"),
    senha: senhaDoMdb(new Uint8Array(buf as ArrayLike<number>)),
    clientes: t("clientes"),
    fones: t("telefonecliente"),
    emails: t("internetcliente"),
    enderecos: t("enderecocliente"),
    pastas: t("seg_pastas"),
    propostas: t("seg_proposta"),
    parcelas: t("parcelas"),
    comissoes: t("comissao_parcelas"),
    ramos: t("ramos"),
    seguradoras: t("seguradoras"),
    produtores: t("produtores"),
    sync: t("corretix_sync").map((r) => ({
      uuid: String(r.uuid),
      tabela: String(r.tabela),
      chave: Number(r.chave),
    })),
  };
}

export async function lerBancoMais(file: File): Promise<BancoMais> {
  const { Buffer } = await import("buffer-polyfill");
  (globalThis as any).Buffer ??= Buffer;
  const { default: MDBReader } = await import("mdb-reader");
  return lerBancoMaisDeBuffer(MDBReader, Buffer.from(await file.arrayBuffer()));
}
