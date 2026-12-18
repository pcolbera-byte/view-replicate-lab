// Leitura de proposta / apólice / endosso em PDF com IA: o formato que a IA devolve.
// Compartilhado entre o servidor (pede à IA) e a tela (confere e preenche o cadastro).
import { PAYMENT_METHODS, RAMOS } from "@/lib/domain";
import { LEITURAS_IA } from "@/lib/plano";
import { ENDOSSO_TIPOS } from "@/lib/data/types";

export type PessoaLida = {
  tipo?: "PF" | "PJ" | "";
  nome?: string;
  documento?: string;
  data_nascimento?: string;
  email?: string;
  telefone?: string;
  celular?: string;
  cep?: string;
  endereco?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  uf?: string;
};

export type VeiculoLido = {
  placa?: string;
  chassi?: string;
  marca?: string;
  modelo?: string;
  ano_fabricacao?: number | null;
  ano_modelo?: number | null;
  codigo_fipe?: string;
  combustivel?: string;
  cep_pernoite?: string;
  uso?: string;
};

export type CoberturaLida = {
  nome: string;
  limite?: number | null;
  premio?: number | null;
  franquia?: string;
};

export type LeituraDoc = {
  tipo_documento: "proposta" | "apolice" | "endosso" | "outro";
  tipo_seguro?: "novo" | "renovacao" | "";
  seguradora?: string;
  ramo?: string;
  numero_apolice?: string;
  numero_proposta?: string;
  numero_endosso?: string;
  numero_orcamento?: string;
  apolice_anterior?: string;
  data_emissao?: string;
  inicio?: string;
  vencimento?: string;
  segurado?: PessoaLida;
  condutor_nome?: string;
  veiculo?: VeiculoLido | null;
  classe_bonus?: number | null;
  ci?: string;
  local_risco?: { endereco?: string; cep?: string; cidade_uf?: string; atividade?: string };
  premio_liquido?: number | null;
  iof?: number | null;
  custo_apolice?: number | null;
  adicional_fracionamento?: number | null;
  premio_total?: number | null;
  franquia?: number | null;
  tipo_franquia?: string;
  comissao_percentual?: number | null;
  forma_pagamento?: string;
  parcelas?: number | null;
  valor_parcela?: number | null;
  primeiro_vencimento?: string;
  coberturas?: CoberturaLida[];
  endosso_descricao?: string;
  endosso_tipo?: string;
  tipo_operacao?: string;
  endosso_inicio?: string;
  observacoes?: string;
  avisos?: string[];
};

const s = (description: string) => ({ type: "string", description });
const n = (description: string) => ({
  type: "number",
  description: `${description}. Omita se não houver.`,
});

const pessoa = {
  type: "object",
  properties: {
    tipo: { type: "string", enum: ["PF", "PJ"], description: "PF (CPF) ou PJ (CNPJ)" },
    nome: s("Nome completo ou razão social do segurado/proponente"),
    documento: s("CPF ou CNPJ, só números"),
    data_nascimento: s("AAAA-MM-DD, se houver"),
    email: s("E-mail"),
    telefone: s("Telefone fixo"),
    celular: s("Celular"),
    cep: s("CEP do endereço do segurado, só números"),
    endereco: s("Logradouro (rua, avenida) sem o número"),
    numero: s("Número"),
    complemento: s("Complemento"),
    bairro: s("Bairro"),
    cidade: s("Cidade"),
    uf: s("UF com 2 letras"),
  },
};

/** Parâmetros da função que a IA "chama" para entregar os dados (saída estruturada). */
export const ESQUEMA_LEITURA = {
  type: "object",
  required: ["tipo_documento"],
  properties: {
    tipo_documento: {
      type: "string",
      enum: ["proposta", "apolice", "endosso", "outro"],
      description:
        "proposta: proposta/orçamento transmitido, ainda sem apólice. apolice: apólice emitida. endosso: alteração de apólice.",
    },
    tipo_seguro: {
      type: "string",
      enum: ["novo", "renovacao"],
      description: "renovacao quando o documento diz Renovação (da cia, Porto, Tokio…)",
    },
    seguradora: s("Nome comercial da seguradora (ex.: Porto Seguro, Azul, Tokio Marine, Yelum)"),
    ramo: { type: "string", enum: [...RAMOS], description: "Ramo do seguro" },
    numero_apolice: s(
      "Número da apólice emitida, como impresso. Vazio se for proposta. Não use o nº da apólice anterior.",
    ),
    numero_proposta: s("Número da proposta / negócio, como impresso"),
    numero_endosso: s("Número do endosso, se for endosso"),
    numero_orcamento: s("Número do orçamento / cotação, se houver"),
    apolice_anterior: s("Número da apólice que está sendo renovada (apólice anterior), se houver"),
    data_emissao: s("AAAA-MM-DD"),
    inicio: s("Início da vigência, AAAA-MM-DD"),
    vencimento: s("Fim da vigência, AAAA-MM-DD"),
    segurado: pessoa,
    condutor_nome: s("Principal condutor (seguro auto), se diferente do segurado"),
    veiculo: {
      type: "object",
      description: "Veículo segurado (só seguro auto/moto/caminhão)",
      properties: {
        placa: s("Placa, só letras e números"),
        chassi: s("Chassi"),
        marca: s("Fabricante (ex.: HONDA, VOLKSWAGEN, FIAT)"),
        modelo: s("Modelo/versão"),
        ano_fabricacao: n("Ano de fabricação"),
        ano_modelo: n("Ano modelo"),
        codigo_fipe: s("Código FIPE"),
        combustivel: {
          type: "string",
          enum: ["Flex", "Gasolina", "Etanol", "Diesel", "Elétrico", "Híbrido", "GNV"],
        },
        cep_pernoite: s("CEP de pernoite, só números"),
        uso: s("Tipo de uso (Particular, Comercial, Aplicativo…)"),
      },
    },
    classe_bonus: n("Classe de bônus (auto)"),
    ci: s("Código de identificação (CI) da apólice auto"),
    local_risco: {
      type: "object",
      description: "Local de risco (residencial, empresarial, RC), se houver",
      properties: {
        endereco: s("Endereço completo do local de risco"),
        cep: s("CEP"),
        cidade_uf: s("Cidade/UF"),
        atividade: s("Atividade da empresa / do local"),
      },
    },
    premio_liquido: n("Prêmio líquido total em reais"),
    iof: n("IOF em reais"),
    custo_apolice: n("Custo de apólice em reais"),
    adicional_fracionamento: n("Adicional de fracionamento / juros em reais"),
    premio_total: n("Prêmio total em reais (com IOF)"),
    franquia: n("Franquia do casco / básica em reais (auto), se houver um valor principal"),
    tipo_franquia: {
      type: "string",
      enum: ["Normal", "Reduzida", "Majorada", "Isenta"],
      description:
        "Tipo da franquia do casco (auto). 50% da básica/obrigatória = Reduzida; 100% / básica / obrigatória = Normal; acima de 100% = Majorada.",
    },
    comissao_percentual: n("Percentual de comissão do corretor, se estiver impresso"),
    forma_pagamento: {
      type: "string",
      enum: [...PAYMENT_METHODS, "À vista"],
      description:
        "Cartão de crédito; Boleto (ficha de compensação, carnê digital); Débito em conta (débito C/C, ADC); Pix",
    },
    parcelas: n("Quantidade de parcelas"),
    valor_parcela: n("Valor da 1ª parcela"),
    primeiro_vencimento: s("Vencimento da 1ª parcela, AAAA-MM-DD"),
    coberturas: {
      type: "array",
      description:
        "Coberturas contratadas (ignore as 'Não contratada' e as de valor zero sem limite)",
      items: {
        type: "object",
        required: ["nome"],
        properties: {
          nome: s("Nome da cobertura"),
          limite: n("Limite máximo de indenização (LMI) em reais; null se for % ou referenciado"),
          premio: n("Prêmio da cobertura em reais"),
          franquia: s("Franquia / POS como impressa"),
        },
      },
    },
    endosso_descricao: s("Se for endosso: o que foi alterado, em uma frase"),
    endosso_tipo: {
      type: "string",
      enum: [...ENDOSSO_TIPOS],
      description: "Se for endosso: o tipo de alteração",
    },
    tipo_operacao: s(
      "Tipo de operação / tipo de emissão como impresso (ex.: Seguro novo, Renovação, Substituição de veículo, Endosso de inclusão)",
    ),
    endosso_inicio: s(
      "Se for endosso: início da vigência do endosso (data da alteração), AAAA-MM-DD",
    ),
    observacoes: s(
      "Resumo curto do que vale anotar (assistência, carro reserva, vidros, valor de novo…), em até 3 linhas",
    ),
    avisos: {
      type: "array",
      items: { type: "string" },
      description: "Dúvidas ou campos ilegíveis que o corretor deve conferir",
    },
  },
} as const;

export const INSTRUCOES_LEITURA = `Você lê documentos de seguros brasileiros (propostas, apólices e endossos) para uma corretora e devolve os dados chamando a função registrar_documento.
Regras:
- Copie números exatamente como impressos (apólice, proposta, endosso). Datas no formato AAAA-MM-DD. Valores em reais como número (1.234,56 → 1234.56).
- O segurado é o proponente/cliente, nunca a corretora (ex.: PREV PLUS) nem a seguradora.
- "Número da apólice" de uma proposta de renovação é a apólice ANTERIOR: coloque em apolice_anterior, não em numero_apolice.
- Não devolva dados de cartão de crédito, conta bancária, agência ou de terceiros pagadores.
- Se não encontrar um campo, omita-o. Não invente.
- Coberturas: só as contratadas, com limite e prêmio quando houver.
- ENDOSSO: se o "Tipo de operação" for substituição/troca de veículo, inclusão, exclusão, alteração ou endosso (mesmo numa "Proposta de Seguro"), se o documento tiver número de endosso diferente de zero, ou disser endosso / alteração / inclusão / exclusão / substituição / troca de veículo / cancelamento de uma apólice já emitida, tipo_documento = "endosso" (mesmo que o título diga "Apólice"). Nesse caso numero_apolice é o da apólice alterada, os valores (premio_liquido, iof, premio_total) são os do endosso (diferença; negativos se houver restituição) e veiculo é o veículo depois da alteração.`;

/** Formato do pedido enviado ao servidor. */
export type PedidoLeitura = {
  arquivo: string;
  texto: string;
  imagens: string[];
};

export const LIMITES_LEITURA = {
  imagens: 8,
  bytesImagem: 1_600_000,
  texto: 90_000,
} as const;

/** Leituras por corretora por mês, quando o dono não definiu outro limite para ela. */
export const LIMITE_PADRAO_MES: number = LEITURAS_IA.incluidasMes;

/** Início do mês corrente no horário de Brasília (UTC−3), em ISO. */
export function inicioDoMesSP(agora = new Date()): string {
  const sp = new Date(agora.getTime() - 3 * 3600 * 1000);
  return new Date(Date.UTC(sp.getUTCFullYear(), sp.getUTCMonth(), 1, 3)).toISOString();
}

/** usadas/limite: do mês (incluídas no plano). extras: saldo de pacotes comprados. */
export type UsoLeituras = { usadas: number; limite: number; extras: number };
