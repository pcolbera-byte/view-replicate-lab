// Ações de renovação compartilhadas entre a tela de Renovações, o Dashboard e a ficha da apólice.
import { useWorkspace } from "@/components/app/workspace-context";
import { saveRecord, updateFields } from "@/lib/data/workspace";
import { MOTIVOS_NAO_RENOVACAO, numeroApolice } from "@/lib/domain";
import { itensDoRamo } from "@/lib/ramos";
import { addYears, todayISO } from "@/lib/format";
import type { Apolice } from "@/lib/data/types";

export function useRenewalActions() {
  const { ws, openForm, run, confirm, get } = useWorkspace();

  /** Abre o cadastro da nova apólice já vinculada à anterior. Ao salvar, a anterior vira "Renovada". */
  function renew(a: Apolice) {
    openForm({
      table: "apolices",
      title: "Registrar apólice renovada",
      rateio: get.rateio(a.id),
      initial: {
        cliente_id: a.cliente_id,
        veiculo_id: a.veiculo_id,
        ramo: a.ramo,
        seguradora_id: a.seguradora_id,
        seguradora: a.seguradora,
        inicio: a.vencimento,
        vencimento: addYears(a.vencimento, 1),
        premio: a.premio,
        franquia: a.franquia,
        comissao_percentual: a.comissao_percentual,
        ...("comissao_forma" in a
          ? { comissao_forma: (a as { comissao_forma?: string }).comissao_forma }
          : {}),
        forma_pagamento: a.forma_pagamento,
        parcelas_qtd: a.parcelas_qtd ?? 1,
        responsavel_id: a.responsavel_id ?? ws.userId,
        ...(ws.temProdutores ? { produtor_id: a.produtor_id ?? get.produtorPadrao } : {}),
        apolice_anterior_id: a.id,
        status: "Vigente",
        numero: "",
        _gerar_parcelas: true,
        // Dados do ramo (endereço do risco, capital…) seguem para a nova apólice.
        ...Object.fromEntries(
          Object.entries(a.dados_ramo ?? {})
            .filter(([, v]) => typeof v === "string" || typeof v === "number")
            .map(([k, v]) => [`ramo:${k}`, v as string | number]),
        ),
        // Itens segurados (equipamentos, bens…) também seguem.
        _itens: JSON.stringify(itensDoRamo(a)),
      },
      copiarCoberturasDe: ws.temOperacao ? a.id : undefined,
    });
  }

  async function markNotRenewed(a: Apolice) {
    const motivo = await confirm({
      title: "Marcar como não renovada?",
      description: `${get.clienteNome(a.cliente_id)} · ${a.seguradora} ${numeroApolice(a)}. A apólice sai da lista de renovações.`,
      confirmLabel: "Marcar não renovada",
      destructive: true,
      choices: MOTIVOS_NAO_RENOVACAO,
      choiceLabel: "Motivo",
      detailRequiredFor: "Outros",
      inputLabel: "Detalhes (opcional)",
    });
    if (motivo === false) return;
    await run(async () => {
      await updateFields("apolices", a.id, {
        renovacao_status: "Não renovada",
        renovacao_obs: motivo,
      });
      await saveRecord(
        "historico_contatos",
        {
          cliente_id: a.cliente_id,
          apolice_id: a.id,
          tipo: "Outro",
          data: todayISO(),
          descricao: `Renovação não realizada (${a.seguradora} ${numeroApolice(a)}).${motivo ? ` Motivo: ${motivo}` : ""}`,
          usuario_id: ws.userId,
        },
        ws.empresa.id,
      );
    }, "Renovação marcada como não realizada.");
  }

  async function markNegotiating(a: Apolice) {
    await run(
      () => updateFields("apolices", a.id, { renovacao_status: "Em negociação" }),
      "Renovação em negociação.",
    );
  }

  async function reopen(a: Apolice) {
    await run(
      () => updateFields("apolices", a.id, { renovacao_status: "Pendente", renovacao_obs: "" }),
      "Renovação reaberta.",
    );
  }

  function logContact(a: Apolice) {
    openForm({
      table: "historico_contatos",
      initial: { cliente_id: a.cliente_id, apolice_id: a.id, descricao: "" },
    });
  }

  function createTask(a: Apolice) {
    openForm({
      table: "tarefas",
      initial: {
        cliente_id: a.cliente_id,
        apolice_id: a.id,
        tipo: "Renovação",
        prioridade: "Alta",
        titulo: `Renovação ${a.seguradora} ${numeroApolice(a)}`,
      },
    });
  }

  return { renew, markNotRenewed, markNegotiating, reopen, logContact, createTask };
}
