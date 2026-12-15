// Gera parcelas e comissões previstas de uma apólice, com 1º vencimento, dias até a comissão
// e vencimentos manuais. Se o banco ainda não tem a versão nova da função, usa a antiga.
import { rpcSemTipos } from "./workspace";

export type OpcoesParcelas = {
  qtd?: number | undefined;
  primeiro?: string | undefined;
  diasComissao?: number | undefined;
  vencimentos?: string[] | undefined;
};

export async function gerarParcelas(apoliceId: string, o: OpcoesParcelas = {}): Promise<void> {
  const novos = {
    ...(o.primeiro ? { _primeiro: o.primeiro } : {}),
    ...(o.diasComissao != null && Number.isFinite(o.diasComissao)
      ? { _dias_comissao: o.diasComissao }
      : {}),
    ...(o.vencimentos?.length ? { _vencimentos: o.vencimentos } : {}),
  };
  const basicos = { _apolice_id: apoliceId, ...(o.qtd ? { _qtd: o.qtd } : {}) };
  try {
    await rpcSemTipos("gerar_parcelas", { ...basicos, ...novos });
  } catch (e) {
    const semVersaoNova =
      Object.keys(novos).length > 0 &&
      e instanceof Error &&
      /ainda não existe|could not find|does not exist/i.test(e.message);
    if (!semVersaoNova) throw e;
    await rpcSemTipos("gerar_parcelas", basicos);
  }
}
