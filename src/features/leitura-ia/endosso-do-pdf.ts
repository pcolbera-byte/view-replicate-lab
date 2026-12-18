// Dados do formulário de endosso a partir do que a IA leu do PDF (endosso ou proposta de
// endosso, ex.: substituição de veículo).
import { ENDOSSO_TIPOS, type Apolice, type Veiculo } from "@/lib/data/types";
import { maskPlate, normalize, todayISO } from "@/lib/format";
import type { LeituraDoc } from "./esquema";
import type { EndossoPendente } from "./endosso-pendente";
import { combustivel, dataISO, formaPagamento } from "./mapear";

/** Tipo do endosso: o lido pela IA; senão, pelo "tipo de operação" impresso. */
export function tipoDoEndosso(d: LeituraDoc, trocouVeiculo: boolean): string {
  if (d.endosso_tipo && (ENDOSSO_TIPOS as readonly string[]).includes(d.endosso_tipo))
    return d.endosso_tipo;
  const op = normalize(`${d.tipo_operacao ?? ""} ${d.endosso_descricao ?? ""}`);
  if (/substitu|troca/.test(op) || trocouVeiculo) return "Troca de veículo";
  if (/cancel/.test(op)) return "Cancelamento";
  if (/inclus/.test(op)) return "Inclusão";
  if (/exclus/.test(op)) return "Exclusão";
  if (/cobertura/.test(op)) return "Alteração de cobertura";
  if (/transfer/.test(op)) return "Transferência";
  return "Alteração de dados";
}

const numero = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? Math.round(v * 100) / 100 : null;

export function endossoDoPdf(
  d: LeituraDoc,
  alvo: Pick<Apolice, "veiculo_id">,
  veiculos: Pick<Veiculo, "id" | "placa" | "chassi">[],
): EndossoPendente {
  // Veículo do PDF (o de depois do endosso). Se for o mesmo já segurado, não é troca.
  const vd = d.veiculo && typeof d.veiculo === "object" ? d.veiculo : null;
  const placaLida = maskPlate(String(vd?.placa ?? ""));
  const chassiLido = String(vd?.chassi ?? "")
    .toUpperCase()
    .replace(/\s/g, "");
  const atual = alvo.veiculo_id ? veiculos.find((x) => x.id === alvo.veiculo_id) : null;
  const mesmoVeiculo =
    !!atual &&
    ((!!placaLida && maskPlate(atual.placa ?? "") === placaLida) ||
      (chassiLido.length >= 10 && (atual.chassi ?? "").toUpperCase() === chassiLido));
  const veiculo =
    vd && (placaLida || chassiLido) && !mesmoVeiculo
      ? {
          placa: placaLida,
          marca: String(vd.marca ?? "").toUpperCase(),
          modelo: String(vd.modelo ?? "").toUpperCase(),
          ano_fabricacao: vd.ano_fabricacao ? String(vd.ano_fabricacao) : "",
          ano_modelo: vd.ano_modelo ? String(vd.ano_modelo) : "",
          chassi: chassiLido,
          combustivel: combustivel(String(vd.combustivel ?? "")),
        }
      : null;
  const liquido = numero(d.premio_liquido);
  const total = numero(d.premio_total) ?? (liquido != null ? liquido + (numero(d.iof) ?? 0) : null);
  const parcelas = numero(d.parcelas);
  return {
    tipo: tipoDoEndosso(d, !!veiculo),
    numero: String(d.numero_endosso ?? "").trim(),
    data: dataISO(d.data_emissao) || todayISO(),
    inicio: dataISO(d.endosso_inicio) || dataISO(d.inicio) || todayISO(),
    premio: total,
    liquido,
    // A descrição fica para o corretor escrever, como antes; os dados vão nos campos detalhados.
    descricao: "",
    veiculo,
    forma: formaPagamento(String(d.forma_pagamento ?? "")),
    parcelas: parcelas && parcelas >= 1 && parcelas <= 12 ? Math.round(parcelas) : null,
    franquia: numero(d.franquia),
    condutor: String(d.condutor_nome ?? "").trim(),
    classeBonus: d.classe_bonus != null ? String(d.classe_bonus) : "",
  };
}
