// Ações de renovação compartilhadas entre a tela de Renovações, o Dashboard e a ficha da apólice.
import { useWorkspace } from "@/components/app/workspace-context";
import { saveRecord, updateFields } from "@/lib/data/workspace";
import { MOTIVOS_NAO_RENOVACAO, numeroApolice } from "@/lib/domain";
import { itensDoRamo } from "@/lib/ramos";
import { addYears, dateBR, normalize, onlyDigits, todayISO } from "@/lib/format";
import { abrirLeituraPdf } from "@/features/leitura-ia/abrir";
import type { Apolice } from "@/lib/data/types";

export function useRenewalActions() {
  const { ws, openForm, run, confirm, get } = useWorkspace();

  /** Renovada: se a nova apólice já foi cadastrada (ex.: pelo PDF), só liga as duas; senão abre
   * o cadastro da nova já vinculada à anterior. Ao salvar, a anterior vira "Renovada". */
  async function renew(a: Apolice) {
    // O mesmo cliente, ou um cadastro repetido dele (mesmo CPF/CNPJ ou mesmo nome).
    const dono = get.cliente(a.cliente_id);
    const docDono = onlyDigits(dono?.documento);
    const mesmoCliente = (id: string) => {
      if (id === a.cliente_id) return true;
      const c = get.cliente(id);
      if (!c || !dono) return false;
      return docDono.length >= 11
        ? onlyDigits(c.documento) === docDono
        : normalize(c.nome).trim() === normalize(dono.nome).trim();
    };
    const ligadas = new Set(ws.apolices.map((x) => x.apolice_anterior_id).filter(Boolean));
    const dias = (x: string) => Math.abs(Date.parse(x) - Date.parse(a.vencimento)) / 86_400_000;
    const jaCadastradas = ws.apolices.filter(
      (x) =>
        x.id !== a.id &&
        mesmoCliente(x.cliente_id) &&
        !x.apolice_anterior_id &&
        !ligadas.has(a.id) &&
        x.status !== "Cancelada" &&
        x.inicio >= a.inicio &&
        dias(x.inicio) <= 60,
    );
    const rotulo = (x: Apolice) =>
      `Já cadastrada: ${x.seguradora} ${numeroApolice(x)} · ${x.ramo} · início ${dateBR(x.inicio)}${
        x.cliente_id !== a.cliente_id ? " (cadastro repetido do cliente)" : ""
      }`;
    const PDF = "Importar do PDF da renovação (leitura com IA)";
    const MANUAL = "Cadastrar manualmente";
    const escolha = await confirm({
      title: `Renovação de ${get.clienteNome(a.cliente_id)}`,
      description: jaCadastradas.length
        ? "Este cliente já tem apólice cadastrada perto do vencimento desta. Se for a renovada, escolha para ligar as duas (a anterior sai da lista de renovações). Ou cadastre a nova."
        : "Como você quer cadastrar a apólice renovada?",
      confirmLabel: "Continuar",
      choices: [...jaCadastradas.map(rotulo), PDF, MANUAL],
      choiceLabel: "Apólice renovada",
    });
    if (escolha === false) return;
    const nova = jaCadastradas.find((x) => escolha.startsWith(rotulo(x)));
    if (nova) {
      await run(async () => {
        await updateFields("apolices", nova.id, { apolice_anterior_id: a.id });
        await updateFields("apolices", a.id, {
          status: "Renovada",
          renovacao_status: "Renovada",
        });
      }, "Renovação registrada.");
      return;
    }
    if (escolha.startsWith(PDF)) {
      abrirLeituraPdf({ renovacaoDe: a.id });
      return;
    }
    abrirRenovacao(a);
  }

  function abrirRenovacao(a: Apolice) {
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
