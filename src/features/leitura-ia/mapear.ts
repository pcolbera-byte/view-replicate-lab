// Transforma o que a IA leu em um plano de cadastro: cliente e veículo (já existentes ou
// novos), seguradora, apólice anterior (renovação), proposta já cadastrada que agora virou
// apólice, e os valores iniciais do formulário. Nada é gravado aqui.
import { PAYMENT_METHODS, RAMOS } from "@/lib/domain";
import {
  addYears,
  maskCep,
  maskDocument,
  maskPhone,
  maskPlate,
  normalize,
  onlyDigits,
} from "@/lib/format";
import type { Apolice, Cliente, Seguradora, Veiculo } from "@/lib/data/types";
import type { CoberturaLida, LeituraDoc } from "./esquema";

type FormValues = Record<string, string | number | boolean | null>;

type ApoliceBase = Pick<
  Apolice,
  | "id"
  | "cliente_id"
  | "veiculo_id"
  | "numero"
  | "seguradora"
  | "seguradora_id"
  | "inicio"
  | "vencimento"
  | "status"
  | "ramo"
  | "renovacao_status"
  | "comissao_percentual"
  | "created_at"
> & {
  proposta?: string | null | undefined;
  comissao_forma?: string | null | undefined;
  produtor_id?: string | null | undefined;
  dados_ramo?: Record<string, unknown> | null | undefined;
  apolice_anterior_id?: string | null | undefined;
};

export type BaseLeitura = {
  clientes: Pick<Cliente, "id" | "nome" | "documento">[];
  veiculos: Pick<Veiculo, "id" | "cliente_id" | "placa" | "chassi" | "marca" | "modelo">[];
  apolices: ApoliceBase[];
  seguradoras: Pick<Seguradora, "id" | "nome">[];
};

export type PlanoLeitura = {
  doc: LeituraDoc;
  tipo: LeituraDoc["tipo_documento"];
  cliente: { existente: BaseLeitura["clientes"][number] | null; novo: FormValues | null };
  veiculo: { existente: BaseLeitura["veiculos"][number] | null; novo: FormValues | null } | null;
  seguradora: { id: string | null; nome: string };
  /** Renovação: a apólice anterior encontrada no Corretix (sugestão; o corretor confirma). */
  anterior: BaseLeitura["apolices"][number] | null;
  /** Apólices do cliente que podem ser a anterior (para o corretor escolher). */
  candidatosAnterior: BaseLeitura["apolices"][number][];
  /** Já existe no Corretix (mesma proposta ou mesma apólice): atualizar em vez de duplicar. */
  existente: BaseLeitura["apolices"][number] | null;
  /** Endosso: a apólice que foi alterada (sugestão) e as que podem ser (para escolher). */
  endossoDe: BaseLeitura["apolices"][number] | null;
  candidatosEndosso: BaseLeitura["apolices"][number][];
  apolice: FormValues;
  coberturas: { nome: string; limite: number | null; premio: number | null; franquia: string }[];
  avisos: string[];
};

const txt = (v: unknown) => (typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim());
const num = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = txt(v);
  if (!s) return null;
  const n = Number(
    s
      .replace(/[^\d,.-]/g, "")
      .replace(/\.(?=\d{3}(\D|$))/g, "")
      .replace(",", "."),
  );
  return Number.isFinite(n) ? n : null;
};

/** Aceita AAAA-MM-DD ou DD/MM/AAAA. */
export function dataISO(v: unknown): string {
  const s = txt(v);
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  if (m) return `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  return "";
}

/** Mesmo número? Ignora pontos, espaços e prefixos (sucursal, origem). */
export function mesmoNumero(a: unknown, b: unknown): boolean {
  const x = onlyDigits(txt(a)).replace(/^0+/, "");
  const y = onlyDigits(txt(b)).replace(/^0+/, "");
  if (!x || !y) return false;
  if (x === y) return true;
  const [curto, longo] = x.length < y.length ? [x, y] : [y, x];
  return curto.length >= 6 && longo.endsWith(curto);
}

const IGNORAR = new Set([
  "seguros",
  "seguro",
  "seguradora",
  "cia",
  "companhia",
  "de",
  "do",
  "da",
  "sa",
  "s/a",
  "gerais",
  "brasil",
]);
const palavras = (s: string) =>
  normalize(s)
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((p) => p.length >= 3 && !IGNORAR.has(p));

export function acharSeguradora(nome: string, lista: BaseLeitura["seguradoras"]) {
  const alvo = palavras(nome);
  if (!alvo.length) return null;
  return (
    lista.find((s) => normalize(s.nome) === normalize(nome)) ??
    lista.find((s) => {
      const p = palavras(s.nome);
      return p.length > 0 && p[0] === alvo[0];
    }) ??
    null
  );
}

export function ramoValido(ramo: string): string {
  const r = normalize(ramo);
  const exato = RAMOS.find((x) => normalize(x) === r);
  if (exato) return exato;
  if (/resid/.test(r)) return "Residencial";
  if (/empres|compreensivo/.test(r)) return "Empresarial";
  if (/responsab|\brc\b/.test(r)) return "Responsabilidade civil";
  if (/auto|veic/.test(r)) return "Auto";
  if (/vida/.test(r)) return "Vida";
  return ramo ? "Outros" : "";
}

export function formaPagamento(f: string): string {
  const n = normalize(f);
  if (!n) return "";
  const exato = PAYMENT_METHODS.find((x) => normalize(x) === n);
  if (exato) return exato;
  if (/cart/.test(n)) return "Cartão de crédito";
  if (/debit|adc|conta/.test(n)) return "Débito em conta";
  if (/boleto|ficha|compensa/.test(n)) return "Boleto";
  if (/pix/.test(n)) return "Pix";
  if (/carne/.test(n)) return "Carnê";
  return "";
}

export function combustivel(c: string): string {
  const n = normalize(c);
  if (!n) return "";
  if (/flex|gasolina\/alcool|alcool\/gasolina/.test(n)) return "Flex";
  if (/diesel/.test(n)) return "Diesel";
  if (/gasol/.test(n)) return "Gasolina";
  if (/etanol|alcool/.test(n)) return "Etanol";
  if (/eletr/.test(n)) return "Elétrico";
  if (/hibr/.test(n)) return "Híbrido";
  return "";
}

/** "50% da básica/obrigatória" → Reduzida; "200%" → Majorada; "normal/básica/100%" → Normal. */
export function tipoFranquiaValido(t: string): string {
  const n = normalize(t);
  if (!n) return "";
  if (/isent/.test(n)) return "Isenta";
  if (/reduz/.test(n)) return "Reduzida";
  if (/major|aument/.test(n)) return "Majorada";
  if (/normal|basica|obrigat/.test(n)) return "Normal";
  return "";
}

const somaLinhas = (...l: string[]) => l.filter(Boolean).join("\n");

export function planejarLeitura(
  bruto: LeituraDoc,
  base: BaseLeitura,
  hoje: string,
  /** Aberto pelo botão "Renovada" de uma apólice: cliente e apólice anterior já definidos. */
  renovacaoDeId?: string | null,
): PlanoLeitura {
  const renovacaoDe = renovacaoDeId
    ? (base.apolices.find((a) => a.id === renovacaoDeId) ?? null)
    : null;
  const doc = bruto;
  const avisos = [
    ...(Array.isArray(doc.avisos) ? doc.avisos.filter((a) => typeof a === "string") : []),
  ];
  // Endosso também quando a IA marcou "apólice" mas há nº de endosso (≠ 0) ou o tipo da alteração.
  // Proposta de endosso (ex.: Porto "Tipo de operação: Substituição de veículo") também é endosso.
  const operacaoEndosso =
    /substitu|troca de ve|endosso|inclus|exclus|alterac|altera[çc][aã]o/.test(
      normalize(txt(doc.tipo_operacao)),
    ) && !/renova|seguro novo|^novo/.test(normalize(txt(doc.tipo_operacao)));
  const pareceEndosso =
    /[1-9]/.test(onlyDigits(txt(doc.numero_endosso))) ||
    !!txt(doc.endosso_tipo) ||
    !!txt(doc.endosso_descricao);
  const tipo: LeituraDoc["tipo_documento"] =
    doc.tipo_documento === "endosso" ||
    operacaoEndosso ||
    (doc.tipo_documento !== "proposta" && pareceEndosso)
      ? "endosso"
      : (["proposta", "apolice"] as const).includes(doc.tipo_documento as "proposta")
        ? doc.tipo_documento
        : "outro";

  // Seguradora
  const nomeSeg = txt(doc.seguradora);
  const seg = acharSeguradora(nomeSeg, base.seguradoras);
  if (nomeSeg && !seg)
    avisos.push(
      `A seguradora “${nomeSeg}” ainda não está cadastrada no Corretix: será cadastrada.`,
    );

  // Cliente (pelo CPF/CNPJ; sem documento, pelo nome exato)
  const p = doc.segurado ?? {};
  const docCli = onlyDigits(p.documento);
  const clienteDaRenovacao = renovacaoDe
    ? (base.clientes.find((c) => c.id === renovacaoDe.cliente_id) ?? null)
    : null;
  if (
    clienteDaRenovacao &&
    docCli.length >= 11 &&
    onlyDigits(clienteDaRenovacao.documento) &&
    onlyDigits(clienteDaRenovacao.documento) !== docCli
  )
    avisos.push(
      `O CPF/CNPJ do PDF é diferente do cadastro de ${clienteDaRenovacao.nome}. Confira se é o PDF certo.`,
    );
  const clienteExistente =
    clienteDaRenovacao ||
    (docCli.length >= 11 && base.clientes.find((c) => onlyDigits(c.documento) === docCli)) ||
    (!docCli &&
      txt(p.nome) &&
      base.clientes.find((c) => normalize(c.nome) === normalize(p.nome))) ||
    null;
  const tipoPessoa = p.tipo === "PJ" || docCli.length === 14 ? "PJ" : "PF";
  const celular = onlyDigits(p.celular) || onlyDigits(p.telefone);
  const novoCliente: FormValues | null = clienteExistente
    ? null
    : {
        tipo: tipoPessoa,
        nome: txt(p.nome).toUpperCase(),
        documento: docCli ? maskDocument(docCli) : "",
        ...(tipoPessoa === "PF" && dataISO(p.data_nascimento)
          ? { data_nascimento: dataISO(p.data_nascimento) }
          : {}),
        email: txt(p.email).toLowerCase(),
        whatsapp: celular ? maskPhone(celular) : "",
        telefone:
          onlyDigits(p.telefone) && onlyDigits(p.telefone) !== celular
            ? maskPhone(onlyDigits(p.telefone))
            : "",
        cep: onlyDigits(p.cep) ? maskCep(onlyDigits(p.cep)) : "",
        endereco: txt(p.endereco),
        numero: txt(p.numero),
        complemento: txt(p.complemento),
        bairro: txt(p.bairro),
        cidade: txt(p.cidade),
        estado: txt(p.uf).toUpperCase().slice(0, 2),
      };
  if (!clienteExistente && !txt(p.nome)) avisos.push("Não encontrei o nome do segurado.");

  // Veículo
  const v = doc.veiculo && typeof doc.veiculo === "object" ? doc.veiculo : null;
  const placa = maskPlate(txt(v?.placa));
  const chassi = txt(v?.chassi).toUpperCase().replace(/\s/g, "");
  let veiculo: PlanoLeitura["veiculo"] = null;
  if (v && (placa || chassi || txt(v.modelo))) {
    const doCliente = (x: BaseLeitura["veiculos"][number]) =>
      !clienteExistente || x.cliente_id === clienteExistente.id;
    const existente =
      base.veiculos.find(
        (x) =>
          doCliente(x) &&
          ((placa && maskPlate(x.placa ?? "") === placa) ||
            (chassi.length >= 10 && (x.chassi ?? "").toUpperCase() === chassi)),
      ) ?? null;
    veiculo = {
      existente,
      novo: existente
        ? null
        : {
            placa,
            marca: txt(v.marca).toUpperCase() || "—",
            modelo: txt(v.modelo).toUpperCase() || "—",
            ...(num(v.ano_fabricacao) ? { ano_fabricacao: num(v.ano_fabricacao) } : {}),
            ...(num(v.ano_modelo) ? { ano_modelo: num(v.ano_modelo) } : {}),
            chassi,
            combustivel: combustivel(txt(v.combustivel)),
            tipo: "Automóvel",
            uso: /comerc/i.test(txt(v.uso))
              ? "Comercial"
              : /aplicativo|app/i.test(txt(v.uso))
                ? "Aplicativo"
                : "Particular",
            cep_pernoite: onlyDigits(v.cep_pernoite) ? maskCep(onlyDigits(v.cep_pernoite)) : "",
          },
    };
    if (!placa && !existente)
      avisos.push("Veículo sem placa no documento: confira antes de salvar.");
  }

  // Vigência
  const inicio = dataISO(doc.inicio) || hoje;
  const vencimento = dataISO(doc.vencimento) || addYears(inicio, 1);
  if (!dataISO(doc.inicio)) avisos.push("Não encontrei o início da vigência.");

  const numeroApolice = tipo === "proposta" ? "" : txt(doc.numero_apolice);
  let numeroProposta = txt(doc.numero_proposta).replace(/^-+$/, "");
  if (!numeroProposta && !numeroApolice && txt(doc.numero_orcamento)) {
    numeroProposta = txt(doc.numero_orcamento);
    avisos.push("O PDF não traz o nº da proposta: usei o nº do orçamento. Ajuste se precisar.");
  }
  const cliId = clienteExistente?.id ?? null;

  // Já existe? (a proposta cadastrada agora virou apólice, ou o mesmo documento de novo)
  const existenteBruto =
    tipo === "endosso"
      ? null
      : (numeroApolice && base.apolices.find((a) => mesmoNumero(a.numero, numeroApolice))) ||
        (numeroProposta &&
          base.apolices.find(
            (a) =>
              mesmoNumero((a as { proposta?: string | null }).proposta, numeroProposta) &&
              (!cliId || a.cliente_id === cliId),
          )) ||
        null;
  // A apólice que está sendo renovada nunca é "a mesma" que a nova.
  const existente = existenteBruto && existenteBruto.id !== renovacaoDe?.id ? existenteBruto : null;

  // Endosso: a apólice alterada (pelo número; senão, a do mesmo cliente e seguradora que
  // está em vigor na data do endosso). O corretor confirma ou escolhe na tela.
  const segEnd = seg?.id ?? null;
  const dataEndosso = dataISO(doc.endosso_inicio) || dataISO(doc.data_emissao) || inicio;
  const candidatosEndosso =
    tipo !== "endosso"
      ? []
      : base.apolices
          .filter(
            (a) =>
              a.status !== "Cancelada" &&
              (cliId
                ? a.cliente_id === cliId
                : mesmoNumero(a.numero, doc.numero_apolice) ||
                  (!!segEnd && a.seguradora_id === segEnd && a.ramo === ramoValido(txt(doc.ramo)))),
          )
          .sort((x, y) => {
            const nota = (a: ApoliceBase) =>
              (mesmoNumero(a.numero, doc.numero_apolice) ? 8 : 0) +
              (segEnd && a.seguradora_id === segEnd ? 4 : 0) +
              (a.inicio <= dataEndosso && a.vencimento >= dataEndosso ? 2 : 0) +
              (a.status === "Vigente" ? 1 : 0);
            return nota(y) - nota(x) || y.inicio.localeCompare(x.inicio);
          })
          .slice(0, 30);
  const endossoDe =
    tipo === "endosso"
      ? (base.apolices.find((a) => mesmoNumero(a.numero, doc.numero_apolice)) ??
        (numeroProposta
          ? base.apolices.find((a) =>
              mesmoNumero((a as { proposta?: string | null }).proposta, numeroProposta),
            )
          : undefined) ??
        candidatosEndosso.find(
          (a) =>
            (!segEnd || a.seguradora_id === segEnd) &&
            a.inicio <= dataEndosso &&
            a.vencimento >= dataEndosso,
        ) ??
        null)
      : null;
  if (endossoDe && !candidatosEndosso.some((a) => a.id === endossoDe.id))
    candidatosEndosso.unshift(endossoDe);
  if (
    operacaoEndosso &&
    /substitu|troca/.test(normalize(txt(doc.tipo_operacao))) &&
    !placa &&
    !chassi
  )
    avisos.push("Não consegui ler o novo veículo no PDF: preencha no endosso.");
  if (tipo === "endosso" && !candidatosEndosso.length)
    avisos.push("Não encontrei no Corretix a apólice deste endosso: cadastre a apólice antes.");

  // Renovação: pela apólice anterior impressa; senão, a do mesmo cliente (mesmo veículo ou
  // ramo) que vence perto do início desta. O corretor confirma ou troca na tela.
  const ramoDoc = ramoValido(txt(doc.ramo)) || (veiculo ? "Auto" : "");
  const veicId = veiculo?.existente?.id ?? null;
  const dist = (a: string) => Math.abs((Date.parse(a) - Date.parse(inicio)) / 86_400_000);
  const jaRenovada = new Set(base.apolices.map((a) => a.apolice_anterior_id).filter(Boolean));
  const candidatosAnterior =
    existente || tipo === "endosso" || !cliId
      ? []
      : base.apolices
          .filter(
            (a) =>
              a.cliente_id === cliId &&
              a.status !== "Cancelada" &&
              a.renovacao_status !== "Renovada" &&
              !jaRenovada.has(a.id) &&
              dist(a.vencimento) <= 60,
          )
          .sort((a, b) => dist(a.vencimento) - dist(b.vencimento));
  let anterior: PlanoLeitura["anterior"] = renovacaoDe;
  if (!anterior && !existente && tipo !== "endosso") {
    if (txt(doc.apolice_anterior))
      anterior = base.apolices.find((a) => mesmoNumero(a.numero, doc.apolice_anterior)) ?? null;
    anterior ??=
      candidatosAnterior.find((a) => veicId && a.veiculo_id === veicId) ??
      candidatosAnterior.find((a) => !veicId && a.ramo === ramoDoc) ??
      (doc.tipo_seguro === "renovacao" ? (candidatosAnterior[0] ?? null) : null);
  }
  if (anterior && !candidatosAnterior.some((a) => a.id === anterior!.id))
    candidatosAnterior.unshift(anterior);

  // Comissão, forma de recebimento, produtor e tipo de franquia: da apólice anterior; sem ela,
  // da última apólice da mesma seguradora e ramo. O que vier impresso no PDF tem prioridade.
  const segId = seg?.id ?? null;
  const parecida =
    anterior ??
    [...base.apolices]
      .filter((a) => segId && a.seguradora_id === segId && a.ramo === ramoDoc)
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0] ??
    null;
  const tipoFranquia =
    tipoFranquiaValido(txt(doc.tipo_franquia)) ||
    (anterior ? txt(anterior.dados_ramo?.["tipo_franquia"]) : "");
  const comissaoDoc = num(doc.comissao_percentual);
  const herdado: FormValues = {
    ...(comissaoDoc != null && comissaoDoc > 0 && comissaoDoc < 100
      ? { comissao_percentual: comissaoDoc }
      : parecida?.comissao_percentual != null
        ? { comissao_percentual: Number(parecida.comissao_percentual) }
        : {}),
    ...(parecida?.comissao_forma ? { comissao_forma: parecida.comissao_forma } : {}),
    ...(anterior?.produtor_id ? { produtor_id: anterior.produtor_id } : {}),
    ...(tipoFranquia ? { "ramo:tipo_franquia": tipoFranquia } : {}),
  };

  const parcelas = num(doc.parcelas);
  const premioLiq = num(doc.premio_liquido);
  const iof = num(doc.iof);
  const premioTotal = num(doc.premio_total) ?? (premioLiq != null ? premioLiq + (iof ?? 0) : null);
  const ramo = ramoDoc;
  const local = doc.local_risco ?? {};
  const obs = somaLinhas(
    txt(doc.observacoes),
    doc.condutor_nome ? `Condutor principal: ${txt(doc.condutor_nome)}` : "",
    num(doc.valor_parcela) && parcelas
      ? `Parcelas: ${parcelas}x de R$ ${num(doc.valor_parcela)!.toFixed(2).replace(".", ",")}` +
          (dataISO(doc.primeiro_vencimento)
            ? ` (1º vencimento ${dataISO(doc.primeiro_vencimento).split("-").reverse().join("/")})`
            : "")
      : "",
  );

  const apolice: FormValues = {
    ...herdado,
    ...(cliId ? { cliente_id: cliId } : {}),
    ...(veiculo?.existente ? { veiculo_id: veiculo.existente.id } : {}),
    ramo,
    ...(seg ? { seguradora_id: seg.id, seguradora: seg.nome } : {}),
    proposta: numeroProposta,
    numero: numeroApolice,
    status: "Vigente",
    inicio,
    vencimento,
    ...(premioLiq != null ? { premio_liquido: premioLiq } : {}),
    ...(iof != null ? { iof } : {}),
    ...(num(doc.custo_apolice) != null ? { custo_apolice: num(doc.custo_apolice) } : {}),
    ...(num(doc.adicional_fracionamento) != null
      ? { adicional_fracionamento: num(doc.adicional_fracionamento) }
      : {}),
    ...(premioTotal != null ? { premio: Math.round(premioTotal * 100) / 100 } : {}),
    ...(num(doc.franquia) != null ? { franquia: num(doc.franquia) } : {}),
    forma_pagamento: formaPagamento(txt(doc.forma_pagamento)),
    parcelas_qtd: parcelas && parcelas >= 1 && parcelas <= 24 ? Math.round(parcelas) : 1,
    ...(anterior ? { apolice_anterior_id: anterior.id } : {}),
    _gerar_parcelas: true,
    ...(num(doc.classe_bonus) != null ? { "ramo:classe_bonus": num(doc.classe_bonus) } : {}),
    ...(txt(doc.ci) ? { "ramo:ci": txt(doc.ci) } : {}),
    ...(txt(local.endereco) ? { "ramo:endereco_risco": txt(local.endereco) } : {}),
    ...(onlyDigits(local.cep) ? { "ramo:cep_risco": maskCep(onlyDigits(local.cep)) } : {}),
    ...(txt(local.cidade_uf) ? { "ramo:cidade_risco": txt(local.cidade_uf) } : {}),
    ...(txt(local.atividade) ? { "ramo:atividade": txt(local.atividade) } : {}),
    ...(obs ? { observacoes: obs } : {}),
  };

  const coberturas = (Array.isArray(doc.coberturas) ? doc.coberturas : [])
    .filter((c): c is CoberturaLida => !!c && typeof c === "object" && !!txt(c.nome))
    .map((c) => ({
      nome: txt(c.nome).slice(0, 120),
      limite: num(c.limite),
      premio: num(c.premio),
      franquia: txt(c.franquia).slice(0, 200),
    }))
    .slice(0, 40);

  return {
    doc,
    tipo,
    cliente: { existente: clienteExistente, novo: novoCliente },
    veiculo,
    seguradora: { id: seg?.id ?? null, nome: seg?.nome ?? nomeSeg },
    anterior,
    candidatosAnterior,
    existente,
    endossoDe,
    candidatosEndosso,
    apolice,
    coberturas,
    avisos,
  };
}
