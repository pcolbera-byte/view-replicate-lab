// Envio do Corretix de volta para o Mais Corret (uso pessoal do dono).
//
// Compara os dados do Corretix com o banco do Mais Corret e monta a lista de operações
// (incluir / atualizar) que o executor do Windows grava no .mdb. Nada é apagado no Mais.
//
// Vínculo entre os registros: o que veio da importação tem o id calculado a partir da chave
// do Mais (uidMaisCorret); o que nasceu no Corretix e já foi enviado fica registrado na
// tabela corretix_sync, criada no próprio .mdb pelo executor.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { separarMotivo } from "@/lib/domain";
import { itensDoRamo, resumoItens } from "@/lib/ramos";
import { MOTIVO_MAIS, uidMaisCorret } from "@/features/importacao/maiscorret";
import type { BancoMais } from "./ler";

/** Referência a um registro incluído (pelo uuid do Corretix), resolvida pelo executor. */
export type Ref = { $ref: string };
/** Data (AAAA-MM-DD), gravada como data no Access. */
export type Data = { $data: string };
export type Valor = string | number | boolean | null | Ref | Data;

export type Operacao =
  | {
      op: "insert";
      tabela: string;
      /** Chave primária (autonumeração) da tabela no Mais. */
      pk: string;
      uuid: string;
      valores: Record<string, Valor>;
      descricao: string;
    }
  | {
      op: "update";
      tabela: string;
      pk: string;
      chave: number | Ref;
      valores: Record<string, Valor>;
      descricao: string;
    };

export type Pacote = {
  formato: "corretix-para-mais";
  versao: 1;
  gerado_em: string;
  corretora: string;
  /** Para conferir se o executor abriu o mesmo banco. */
  base: { maxCliente: number; maxProposta: number; clientes: number };
  /** Nome do arquivo .mdb usado para gerar o envio (o executor procura por ele). */
  arquivo: string;
  /** Senha do .mdb (lida do próprio arquivo), para o executor abrir o banco. */
  senha: string | null;
  resumo: Record<string, number>;
  avisos: string[];
  ops: Operacao[];
};

export type DadosCorretix = {
  empresaId: string;
  empresaNome: string;
  impostoComissao: number;
  clientes: any[];
  veiculos: any[];
  apolices: any[];
  parcelas: any[];
  comissoes: any[];
  produtores: { id: string; nome: string }[];
};

// ---------------------------------------------------------------- utilidades
const txt = (v: unknown) => (v == null ? "" : String(v).trim());
const dig = (v: unknown) => txt(v).replace(/\D/g, "");
const sem = (v: unknown) =>
  txt(v).normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ");
const up = (v: unknown, max: number) => txt(v).toUpperCase().slice(0, max) || null;
const corta = (v: unknown, max: number) => txt(v).slice(0, max) || null;
const data = (v: unknown): Data | null => {
  const s = txt(v).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? { $data: s } : null;
};
const isoDe = (d: unknown): string =>
  d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : "";
const num = (v: unknown): number | null =>
  v == null || v === "" || Number.isNaN(Number(v)) ? null : Math.round(Number(v) * 100) / 100;
const ref = (uuid: string): Ref => ({ $ref: uuid });

function cpfFmt(d: string) {
  return d.length === 11
    ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`
    : d.length === 14
      ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`
      : d;
}
/**
 * Placa no padrão do Mais Corret (campo com máscara "AAA-9999"). Placa Mercosul vira o
 * equivalente no padrão antigo, pela regra oficial de conversão (5º caractere: A=0 … J=9),
 * como o Mais guarda: FKS1E07 → FKS-1407.
 */
export function placaMais(p: unknown): string | null {
  let s = txt(p)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  if (/^[A-Z]{3}[0-9][A-J][0-9]{2}$/.test(s))
    s = s.slice(0, 4) + String(s.charCodeAt(4) - 65) + s.slice(5);
  return /^[A-Z]{3}[0-9]{4}$/.test(s) ? `${s.slice(0, 3)}-${s.slice(3)}` : s || null;
}

/** Ramo do Corretix → nomes possíveis no cadastro de ramos do Mais. */
const RAMO_MAIS: Record<string, string[]> = {
  Auto: ["AUTOMOVEL", "AUTO"],
  Moto: ["MOTO", "AUTOMOVEL"],
  Caminhão: ["CAMINHAO", "AUTOMOVEL"],
  Residencial: ["RESIDENCIA", "RESIDENCIAL"],
  Condomínio: ["CONDOMINIO"],
  Empresarial: ["EMPRESA", "EMPRESARIAL"],
  Vida: ["VIDA"],
  Saúde: ["SAUDE"],
  Previdência: ["PREVIDENCIA PRIVADA", "PREVIDENCIA"],
  "Responsabilidade civil": ["RESPONSABILIDADE CIVIL"],
  Equipamentos: ["RD EQUIPAMENTOS", "EQUIPAMENTOS PORTATEIS", "EQUIPAMENTOS"],
  "Riscos de engenharia": ["RISCOS DE ENGENHARIA"],
  "Fiança locatícia": ["ALUGUEL", "FIANCA LOCATICIA"],
  Viagem: ["VIAGEM"],
  Funeral: ["ASSISTENCIA FUNERAL", "FUNERAL"],
  Capitalização: ["CAPITALIZACAO"],
  Celular: ["CELULAR", "EQUIPAMENTOS PORTATEIS"],
};
const ESTADO_CIVIL: Record<string, number> = {
  "Solteiro(a)": 1,
  "Casado(a)": 2,
  "Divorciado(a)": 3,
  "Viúvo(a)": 5,
  "União estável": 7,
};
const COMBUSTIVEL: Record<string, number> = {
  Etanol: 1,
  Álcool: 1,
  Gasolina: 2,
  Diesel: 3,
  GNV: 4,
  Flex: 5,
  Elétrico: 6,
  Híbrido: 5,
};
const USO: Record<string, number> = { Particular: 1, Comercial: 21, Táxi: 3, Outro: 20 };
function formaPag(f: unknown): number | null {
  const s = sem(f);
  if (!s) return null;
  if (s.includes("CARTAO")) return 5;
  if (s.includes("DEBITO")) return 2;
  if (s.includes("CARNE")) return 1;
  if (s.includes("BOLETO") || s.includes("FICHA")) return 6;
  if (s.includes("DINHEIRO") || s.includes("PIX")) return 4;
  return 7;
}
/** Motivo do Corretix → código do Mais (tap_nrenovacao). */
function motivoMais(obs: unknown): number {
  const { motivo } = separarMotivo(txt(obs));
  const e = Object.entries(MOTIVO_MAIS).find(([, m]) => m === motivo);
  return e ? Number(e[0]) : 6;
}

// ---------------------------------------------------------------- planejamento
export function planejarEnvio(
  mais: BancoMais,
  c: DadosCorretix,
  hoje = new Date(),
  arquivo = "Copiamaiscorret_bd.mdb",
): Pacote {
  const ops: Operacao[] = [];
  const avisos: string[] = [];
  const resumo: Record<string, number> = {};
  const conta = (k: string) => (resumo[k] = (resumo[k] ?? 0) + 1);
  const uidM = (kind: string, key: unknown) => uidMaisCorret(c.empresaId, kind, key);

  // Vínculos Corretix → chave do Mais (da importação e dos envios anteriores).
  const sync = new Map(mais.sync.map((s) => [s.uuid, s.chave]));
  const vinc = (kind: string, rows: any[], pk: string) => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(uidM(kind, r[pk]), Number(r[pk]));
    return m;
  };
  const cliMais = vinc("cliente", mais.clientes, "codcli");
  const propMais = vinc("apolice", mais.propostas, "chaveproposta");
  const comMais = vinc("comissao", mais.comissoes, "chavecomissao");
  const parcMais = vinc("parcela", mais.parcelas, "chaveparcela");
  const prodMais = vinc("produtor", mais.produtores, "codprod");
  const chaveDe = (m: Map<string, number>, id: string) => m.get(id) ?? sync.get(id);

  const clienteRow = new Map(mais.clientes.map((r) => [Number(r.codcli), r]));
  const propostaRow = new Map(mais.propostas.map((r) => [Number(r.chaveproposta), r]));
  const comissaoRow = new Map(mais.comissoes.map((r) => [Number(r.chavecomissao), r]));
  const parcelaRow = new Map(mais.parcelas.map((r) => [Number(r.chaveparcela), r]));
  const grupo = <K>(rows: any[], k: (r: any) => K) => {
    const m = new Map<K, any[]>();
    for (const r of rows) m.set(k(r), [...(m.get(k(r)) ?? []), r]);
    return m;
  };
  const fonesDe = grupo(mais.fones, (r) => Number(r.codcli));
  const emailsDe = grupo(mais.emails, (r) => Number(r.codcli));
  const endDe = grupo(mais.enderecos, (r) => Number(r.codcli));

  // Cadastros de apoio do Mais
  const ramoCod = (ramo: string): number | null => {
    const nomes = RAMO_MAIS[ramo] ?? [sem(ramo)];
    for (const n of nomes) {
      const r = mais.ramos.find((x) => sem(x.nomeramo) === n);
      if (r) return Number(r.codramo);
    }
    return null;
  };
  const corretora =
    mais.produtores.find((p) => txt(p.corretora) === "1") ??
    [...mais.produtores].sort((a, b) => a.codprod - b.codprod)[0];
  const prodPadrao = corretora ? Number(corretora.codprod) : null;
  const prodCod = (produtorId: string | null | undefined): number | null => {
    if (!produtorId) return prodPadrao;
    const k = prodMais.get(produtorId);
    if (k) return k;
    const nome = sem(c.produtores.find((p) => p.id === produtorId)?.nome);
    const m = mais.produtores.find((p) => nome && sem(p.nome) === nome);
    return m ? Number(m.codprod) : prodPadrao;
  };
  const segLimpo = (s: unknown) =>
    sem(s)
      .replace(/\b(SEGUROS?|SEGURADORA|CIA|COMPANHIA|S\.?A\.?|DIGITAL|BRASIL)\b/g, "")
      .replace(/[^A-Z0-9]/g, "");
  const segCod = new Map<string, number | Ref>();
  const seguradoraDe = (nome: string): number | Ref | null => {
    const k = segLimpo(nome);
    if (!k) return null;
    const ja = segCod.get(k);
    if (ja) return ja;
    const m =
      mais.seguradoras.find((s) => segLimpo(s.descricao) === k) ??
      mais.seguradoras.find((s) => {
        const d = segLimpo(s.descricao);
        return d.length >= 3 && (d.startsWith(k) || k.startsWith(d));
      });
    if (m) {
      segCod.set(k, Number(m.codseg));
      return Number(m.codseg);
    }
    const uuid = `seguradora:${k}`;
    const r = chaveDe(new Map(), uuid);
    if (r) {
      segCod.set(k, r);
      return r;
    }
    ops.push({
      op: "insert",
      tabela: "seguradoras",
      pk: "codseg",
      uuid,
      valores: { descricao: up(nome, 100) },
      descricao: `Seguradora ${nome}`,
    });
    conta("seguradoras novas");
    segCod.set(k, ref(uuid));
    return ref(uuid);
  };

  // ------------------------------------------------------------ clientes
  const cliRef = new Map<string, number | Ref>();
  const clientes = c.clientes.filter((x) => !x.is_demo);
  for (const cl of clientes) {
    const pj = cl.tipo === "PJ";
    const doc = dig(cl.documento);
    const codcli = chaveDe(cliMais, cl.id);
    const nome = up(cl.nome, mais.limites?.["clientes"]?.["nome"] ?? 60);
    if (codcli == null) {
      ops.push({
        op: "insert",
        tabela: "clientes",
        pk: "codcli",
        uuid: cl.id,
        valores: {
          nome,
          cpf: !pj && doc ? cpfFmt(doc) : null,
          cnpj: pj && doc ? cpfFmt(doc) : null,
          tipodoc: !pj && txt(cl.rg) ? 1 : null,
          numdoc: !pj ? corta(cl.rg, 30) : null,
          nascimento: pj ? null : data(cl.data_nascimento),
          obs: corta(cl.observacoes, 60000),
          contato: pj ? up(cl.responsavel_nome, 100) : null,
          ecivil: ESTADO_CIVIL[txt(cl.estado_civil)] ?? null,
          status: 1,
          produtor: prodCod(cl.produtor_id),
          datacadastro: data(cl.created_at),
          pessoa: pj ? 2 : 1,
        },
        descricao: `Cliente ${cl.nome}`,
      });
      conta("clientes novos");
      cliRef.set(cl.id, ref(cl.id));
    } else {
      cliRef.set(cl.id, codcli);
      const atual = clienteRow.get(codcli);
      if (atual) {
        const mud: Record<string, Valor> = {};
        if (nome && sem(nome) !== sem(atual.nome)) mud["nome"] = nome;
        const docAtual = dig(pj ? atual.cnpj || atual.cpf : atual.cpf || atual.cnpj);
        if (doc && doc !== docAtual) mud[pj ? "cnpj" : "cpf"] = cpfFmt(doc);
        const nasc = pj ? "" : txt(cl.data_nascimento).slice(0, 10);
        if (nasc && nasc !== isoDe(atual.nascimento)) mud["nascimento"] = data(nasc);
        const ec = ESTADO_CIVIL[txt(cl.estado_civil)];
        if (ec && ec !== Number(atual.ecivil) && !(ec === 3 && Number(atual.ecivil) === 4))
          mud["ecivil"] = ec;
        if (Object.keys(mud).length) {
          ops.push({
            op: "update",
            tabela: "clientes",
            pk: "codcli",
            chave: codcli,
            valores: mud,
            descricao: `Cliente ${cl.nome}: ${Object.keys(mud).join(", ")}`,
          });
          conta("clientes atualizados");
        }
      }
    }
    // Telefones, e-mail e endereço: só acrescenta o que falta no Mais.
    const codRef = cliRef.get(cl.id)!;
    const existentes = typeof codRef === "number" ? codRef : -1;
    const fonesMais = new Set(
      (fonesDe.get(existentes) ?? []).map((f) => dig(f.telefone).replace(/^55(?=\d{10,11}$)/, "")),
    );
    for (const [campo, f] of [
      ["whatsapp", cl.whatsapp],
      ["telefone", cl.telefone],
    ] as const) {
      const d = dig(f);
      if (d.length < 10 || fonesMais.has(d)) continue;
      fonesMais.add(d);
      ops.push({
        op: "insert",
        tabela: "telefonecliente",
        pk: "chave",
        uuid: `${cl.id}:fone:${d}`,
        valores: {
          codcli: codRef,
          codtipotelefone: d.length === 11 ? 3 : campo === "telefone" ? 1 : 3,
          telefone: corta(f, 40),
        },
        descricao: `Telefone de ${cl.nome}`,
      });
      conta("telefones");
    }
    const email = txt(cl.email).toLowerCase();
    if (
      email &&
      !(emailsDe.get(existentes) ?? []).some((e) => txt(e.internet).toLowerCase() === email)
    ) {
      ops.push({
        op: "insert",
        tabela: "internetcliente",
        pk: "chave",
        uuid: `${cl.id}:email:${email}`,
        valores: { codcli: codRef, codtipointernet: 1, internet: corta(email, 100) },
        descricao: `E-mail de ${cl.nome}`,
      });
      conta("e-mails");
    }
    if ((txt(cl.endereco) || dig(cl.cep)) && !(endDe.get(existentes) ?? []).length) {
      ops.push({
        op: "insert",
        tabela: "enderecocliente",
        pk: "chave",
        uuid: `${cl.id}:endereco`,
        valores: {
          codcli: codRef,
          codtipoendereco: pj ? 2 : 1,
          cep: corta(cl.cep, 18),
          logradouro: up(cl.endereco, 120),
          numero: corta(cl.numero, 20),
          complemento: up(cl.complemento, 40),
          bairro: up(cl.bairro, 80),
          cidade: up(cl.cidade, 80),
          estado: up(cl.estado, 4),
          padrao: true,
        },
        descricao: `Endereço de ${cl.nome}`,
      });
      conta("endereços");
    }
  }

  // ------------------------------------------------------------ apólices
  const veiculo = new Map(c.veiculos.map((v) => [v.id, v]));
  const parcelasDe = grupo(
    c.parcelas.filter((p) => !p.is_demo && !p.endosso_id),
    (p) => p.apolice_id,
  );
  const comissoesDe = grupo(
    c.comissoes.filter((x) => !x.is_demo && !x.endosso_id && x.status !== "Cancelada"),
    (x) => x.apolice_id,
  );
  const apolices = c.apolices
    .filter((a) => !a.is_demo && cliRef.has(a.cliente_id))
    .sort((a, b) => txt(a.inicio).localeCompare(txt(b.inicio)));
  const temSucessor = new Set(apolices.map((a) => a.apolice_anterior_id).filter(Boolean));
  const propRef = new Map<string, number | Ref>();
  const pastaDaProposta = new Map<string, number | Ref>();
  const pastaRef = new Map<string, number | Ref>();
  const semRamo = new Set<string>();

  for (const a of apolices) {
    const chave = chaveDe(propMais, a.id);
    if (chave != null) {
      propRef.set(a.id, chave);
      const p = propostaRow.get(chave);
      if (p) pastaDaProposta.set(a.id, Number(p.chavepasta));
    }
  }
  // Quem já existe no Mais: só a situação (renovada / não renovada) é atualizada.
  for (const a of apolices) {
    const chave = propRef.get(a.id);
    if (typeof chave !== "number") continue;
    const p = propostaRow.get(chave);
    if (!p) continue;
    // Enviada como proposta e emitida depois: leva o nº da apólice.
    const nApolice = txt(a.numero);
    if (sync.has(a.id) && nApolice && nApolice !== txt(p.napolice)) {
      ops.push({
        op: "update",
        tabela: "seg_proposta",
        pk: "chaveproposta",
        chave,
        valores: { napolice: corta(nApolice, 40) },
        descricao: `Apólice emitida: ${nApolice} (${a.seguradora})`,
      });
      conta("apólices emitidas");
    }
    const naoRenovada =
      a.renovacao_status === "Não renovada" || a.status === "Cancelada" || a.status === "Encerrada";
    // Só o que foi marcado no Corretix (não as que a importação encerrou por estarem vencidas).
    const automatica = /sistema anterior|Mais Corret/i.test(txt(a.renovacao_obs));
    if (naoRenovada && !automatica && Number(p.status) === 1 && !temSucessor.has(a.id)) {
      const motivo = motivoMais(a.renovacao_obs);
      ops.push({
        op: "update",
        tabela: "seg_proposta",
        pk: "chaveproposta",
        chave,
        valores: { status: 4, motivonaorenovar: motivo },
        descricao: `Apólice ${a.numero} (${a.seguradora}): não renovada`,
      });
      conta("apólices marcadas como não renovadas");
    }
  }

  for (const a of apolices) {
    if (propRef.has(a.id)) continue;
    const codramo = ramoCod(a.ramo);
    if (codramo == null) {
      semRamo.add(a.ramo);
      continue;
    }
    const cliente = cliRef.get(a.cliente_id)!;
    // Pasta (cliente + ramo): a da apólice anterior, uma existente ou uma nova.
    let pasta: number | Ref | undefined = a.apolice_anterior_id
      ? pastaDaProposta.get(a.apolice_anterior_id)
      : undefined;
    if (pasta == null) {
      const chavePasta = `pasta:${a.cliente_id}:${codramo}`;
      pasta =
        pastaRef.get(chavePasta) ??
        (typeof cliente === "number"
          ? (() => {
              const ex = mais.pastas.find(
                (x) => Number(x.codcli) === cliente && Number(x.codramo) === codramo,
              );
              return ex ? Number(ex.chavepasta) : undefined;
            })()
          : undefined) ??
        (sync.get(chavePasta) as number | undefined);
      if (pasta == null) {
        const ramoRow = mais.ramos.find((r) => Number(r.codramo) === codramo);
        ops.push({
          op: "insert",
          tabela: "seg_pastas",
          pk: "chavepasta",
          uuid: chavePasta,
          valores: { codcli: cliente, nomeramo: corta(ramoRow?.nomeramo, 100), codramo },
          descricao: `Pasta ${ramoRow?.nomeramo ?? a.ramo}`,
        });
        pasta = ref(chavePasta);
      }
      pastaRef.set(chavePasta, pasta);
    }
    pastaDaProposta.set(a.id, pasta);

    const anterior = a.apolice_anterior_id ? propRef.get(a.apolice_anterior_id) : undefined;
    const coms = (comissoesDe.get(a.id) ?? []).sort((x, y) =>
      txt(x.data_prevista).localeCompare(txt(y.data_prevista)),
    );
    const parcs = (parcelasDe.get(a.id) ?? []).sort((x, y) => x.numero - y.numero);
    const naoRenovada =
      !temSucessor.has(a.id) &&
      (a.renovacao_status === "Não renovada" ||
        a.status === "Cancelada" ||
        a.status === "Encerrada");
    const status = temSucessor.has(a.id) || a.status === "Renovada" ? 2 : naoRenovada ? 4 : 1;
    const bens = itensDoRamo(a);
    const obs = [
      txt(a.observacoes),
      bens.length ? `Itens: ${resumoItens(bens, 50)}.` : "",
      "Enviado pelo Corretix.",
    ]
      .filter(Boolean)
      .join(" ");
    const total = num(a.premio);
    const liq = num(a.premio_liquido);
    ops.push({
      op: "insert",
      tabela: "seg_proposta",
      pk: "chaveproposta",
      uuid: a.id,
      valores: {
        origem: 1,
        chavepasta: pasta,
        dtemissao: data(a.created_at),
        dtiniciovig: data(a.inicio),
        dtfinalvig: data(a.vencimento),
        napolice: corta(a.numero, 40),
        nproposta: corta(a.proposta, 40),
        emitido: 1,
        obs: corta(obs, 60000),
        premioliquido: liq,
        premiototal: total,
        iof: num(a.iof),
        adicional: num(a.adicional_fracionamento),
        ca: num(a.custo_apolice),
        comissaotrab: num(a.comissao_percentual),
        impostoretido: c.impostoComissao,
        dtparccomissao: coms[0] ? data(coms[0].data_prevista) : null,
        status,
        qtdparcelasseguro: a.parcelas_qtd ?? (parcs.length || null),
        qtdparcelascomissao: coms.length || null,
        tipomovimento: 1,
        desccorretor: 0,
        tipocontrato: 1,
        tipoproposta: anterior != null || a.apolice_anterior_id ? 3 : 1,
        nomeseguradora: seguradoraDe(a.seguradora),
        nomeprodutor: prodCod(a.produtor_id),
        motivonaorenovar: naoRenovada ? motivoMais(a.renovacao_obs) : null,
      },
      descricao: `Apólice ${a.numero} — ${a.seguradora} (${a.ramo})`,
    });
    conta(a.apolice_anterior_id ? "renovações novas" : "apólices novas");
    propRef.set(a.id, ref(a.id));
    // A anterior passa a "renovada" no Mais.
    if (typeof anterior === "number" && Number(propostaRow.get(anterior)?.status) === 1)
      ops.push({
        op: "update",
        tabela: "seg_proposta",
        pk: "chaveproposta",
        chave: anterior,
        valores: { status: 2 },
        descricao: `Apólice anterior de ${a.numero}: renovada`,
      });

    const v = a.veiculo_id ? veiculo.get(a.veiculo_id) : null;
    if (v) {
      ops.push({
        op: "insert",
        tabela: "itensauto",
        pk: "chaveitem",
        uuid: `${a.id}:veiculo`,
        valores: {
          chaveproposta: ref(a.id),
          nitem: 1,
          descr: up([v.marca, v.modelo].filter(Boolean).join(" "), 120),
          anofab: v.ano_fabricacao ?? null,
          anomod: v.ano_modelo ?? v.ano ?? null,
          placa: placaMais(v.placa),
          chassi: up(v.chassi, 40),
          renavam: corta(v.renavam, 40),
          combustivel: COMBUSTIVEL[txt(v.combustivel)] ?? null,
          uso: USO[txt(v.uso)] ?? null,
          vlfranquia: num(a.franquia),
          zero: false,
          blindado: false,
        },
        descricao: `Veículo ${v.placa || v.modelo}`,
      });
    }
    const fp = formaPag(a.forma_pagamento);
    for (const p of parcs)
      ops.push({
        op: "insert",
        tabela: "parcelas",
        pk: "chaveparcela",
        uuid: p.id,
        valores: {
          chaveproposta: ref(a.id),
          nparcela: Math.min(255, Number(p.numero) || 1),
          vencimento: data(p.vencimento),
          valor: num(p.valor),
          formapag: fp,
          dtpagamento: p.status === "Pago" ? data(p.data_pagamento) : null,
        },
        descricao: `Parcela ${p.numero} de ${a.numero}`,
      });
    let seq = 0;
    for (const x of coms) {
      seq++;
      const recebida = x.status === "Recebida";
      ops.push({
        op: "insert",
        tabela: "comissao_parcelas",
        pk: "chavecomissao",
        uuid: x.id,
        valores: {
          chaveproposta: ref(a.id),
          chavefatura: 0,
          nparcela: Number(x.parcela) || seq,
          valor: num(x.valor),
          data: data(x.data_prevista),
          status: recebida ? 1 : 0,
          dtrecebimento: recebida ? data(x.data_recebida) : null,
          vlrecebido: recebida ? num(x.valor_recebido ?? x.valor) : null,
        },
        descricao: `Comissão ${seq} de ${a.numero}`,
      });
    }
    if (coms.length) {
      const prod = prodCod(a.produtor_id);
      if (prod != null)
        ops.push({
          op: "insert",
          tabela: "comissao_rateio",
          pk: "codcomissaorateio",
          uuid: `${a.id}:rateio`,
          valores: { chaveproposta: ref(a.id), chavefatura: 0, codprod: prod, porcentagem: 100 },
          descricao: `Rateio de ${a.numero}`,
        });
    }
  }
  if (semRamo.size)
    avisos.push(
      `Apólices dos ramos ${[...semRamo].join(", ")} não foram enviadas: o ramo não existe no cadastro de ramos do Mais Corret. Cadastre-o no Mais e gere o envio de novo.`,
    );

  // ------------------------------------------------------------ baixas no Mais
  for (const x of c.comissoes) {
    if (x.is_demo || x.status !== "Recebida") continue;
    const chave = comMais.get(x.id);
    const row = chave != null ? comissaoRow.get(chave) : null;
    if (!row || Number(row.status) !== 0) continue;
    ops.push({
      op: "update",
      tabela: "comissao_parcelas",
      pk: "chavecomissao",
      chave: chave!,
      valores: {
        status: 1,
        dtrecebimento: data(x.data_recebida) ?? data(hoje.toISOString()),
        vlrecebido: num(x.valor_recebido ?? x.valor),
      },
      descricao: `Comissão recebida (${txt(x.data_recebida)})`,
    });
    conta("comissões baixadas");
  }
  for (const p of c.parcelas) {
    if (p.is_demo || p.status !== "Pago" || !p.data_pagamento) continue;
    const chave = parcMais.get(p.id);
    const row = chave != null ? parcelaRow.get(chave) : null;
    if (!row || row.dtpagamento) continue;
    ops.push({
      op: "update",
      tabela: "parcelas",
      pk: "chaveparcela",
      chave: chave!,
      valores: { dtpagamento: data(p.data_pagamento) },
      descricao: `Parcela ${p.numero} paga`,
    });
    conta("parcelas pagas");
  }

  // Inclusões levam só os campos preenchidos (o resto fica vazio no Mais).
  for (const o of ops)
    if (o.op === "insert")
      o.valores = Object.fromEntries(Object.entries(o.valores).filter(([, v]) => v !== null));
  // Campos que o Mais deixa vazios: grava vazio também (senão o Access põe o valor padrão,
  // como 0, que algumas listas do Mais não aceitam).
  for (const o of ops)
    if (o.op === "insert")
      for (const col of mais.nulos?.[o.tabela] ?? [])
        if (col !== o.pk && !(col in o.valores)) o.valores[col] = null;
  // Correção dos registros gravados por envios anteriores com esses valores padrão.
  const tabelasVistas: Record<string, { rows: any[]; pk: string }> = {
    clientes: { rows: mais.clientes, pk: "codcli" },
    seg_proposta: { rows: mais.propostas, pk: "chaveproposta" },
    parcelas: { rows: mais.parcelas, pk: "chaveparcela" },
    comissao_parcelas: { rows: mais.comissoes, pk: "chavecomissao" },
    itensauto: { rows: mais.itensauto ?? [], pk: "chaveitem" },
    comissao_rateio: { rows: mais.rateio ?? [], pk: "codcomissaorateio" },
  };
  const PADROES = new Set<unknown>([0, 1, "N", "S", "P"]);
  // Campos que o envio preenche de propósito (1 = Álcool, Particular, item 1...).
  const ENVIADOS: Record<string, string[]> = {
    itensauto: ["nitem", "combustivel", "uso", "anofab", "anomod"],
    seg_proposta: ["status", "tipoproposta", "emitido", "origem"],
  };
  for (const s of mais.sync) {
    const tv = tabelasVistas[s.tabela];
    const cols = mais.nulos?.[s.tabela] ?? [];
    if (!tv || !cols.length) continue;
    const row = tv.rows.find((r) => Number(r[tv.pk]) === s.chave);
    if (!row) continue;
    const limpar = cols.filter((c) => PADROES.has(row[c]) && !ENVIADOS[s.tabela]?.includes(c));
    if (!limpar.length) continue;
    ops.push({
      op: "update",
      tabela: s.tabela,
      pk: tv.pk,
      chave: s.chave,
      valores: Object.fromEntries(limpar.map((c) => [c, null])),
      descricao: `Correção de campos vazios (${s.tabela} #${s.chave})`,
    });
    conta("correções de envios anteriores");
  }
  // Textos cortados no tamanho de cada campo do Mais (senão o Access recusa a gravação).
  for (const o of ops) {
    const lim = mais.limites?.[o.tabela];
    if (!lim) continue;
    for (const [k, v] of Object.entries(o.valores))
      if (typeof v === "string" && lim[k] && v.length > lim[k])
        o.valores[k] = v.slice(0, lim[k]).trimEnd();
  }

  const max = (rows: any[], k: string) => rows.reduce((m, r) => Math.max(m, Number(r[k]) || 0), 0);
  return {
    formato: "corretix-para-mais",
    versao: 1,
    gerado_em: hoje.toISOString(),
    corretora: c.empresaNome,
    base: {
      maxCliente: max(mais.clientes, "codcli"),
      maxProposta: max(mais.propostas, "chaveproposta"),
      clientes: mais.clientes.length,
    },
    arquivo,
    senha: mais.senha,
    resumo,
    avisos,
    ops,
  };
}
