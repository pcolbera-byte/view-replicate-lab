// Contexto da área de trabalho: dados carregados, busca de relacionamentos e ações globais
// (abrir formulário, abrir ficha, confirmar, executar ação com aviso).
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { loadWorkspace, type Workspace } from "@/lib/data/workspace";
import { lerSnapshot, MSG_OFFLINE, salvarSnapshot, semConexao } from "@/lib/offline/snapshot";
import type {
  Apolice,
  Cliente,
  FormTable,
  FormValues,
  Lead,
  Produtor,
  Profile,
  Seguradora,
  Veiculo,
} from "@/lib/data/types";
import { dateBR, fillTemplate, firstName } from "@/lib/format";

export type RecordKind = "lead" | "veiculo" | "apolice" | "sinistro";
export type FormRequest = {
  table: FormTable;
  id?: string | undefined;
  initial?: FormValues | undefined;
  /** Rateio inicial de comissão (apólices), ex.: herdado na renovação. */
  rateio?: { produtor_id: string; percentual: number }[] | undefined;
  /** Na renovação: copia as coberturas da apólice anterior para a nova. */
  copiarCoberturasDe?: string | undefined;
  onSaved?: (id: string) => void;
  title?: string | undefined;
};
export type ConfirmRequest = {
  title: string;
  description?: ReactNode | undefined;
  confirmLabel?: string | undefined;
  destructive?: boolean | undefined;
  inputLabel?: string | undefined;
  inputRequired?: boolean | undefined;
  /** Lista de opções (ex.: motivos). A resposta vira "opção — texto". */
  choices?: readonly string[] | undefined;
  choiceLabel?: string | undefined;
  /** Opção que exige o texto (ex.: "Outros"). */
  detailRequiredFor?: string | undefined;
};

type Lookups = {
  cliente: (id?: string | null) => Cliente | undefined;
  lead: (id?: string | null) => Lead | undefined;
  veiculo: (id?: string | null) => Veiculo | undefined;
  apolice: (id?: string | null) => Apolice | undefined;
  seguradora: (id?: string | null) => Seguradora | undefined;
  usuario: (id?: string | null) => Profile | undefined;
  clienteNome: (id?: string | null) => string;
  veiculoNome: (id?: string | null) => string;
  usuarioNome: (id?: string | null) => string;
  produtor: (id?: string | null) => Produtor | undefined;
  produtorNome: (id?: string | null) => string;
  /** Produtor vinculado ao usuário logado (se houver). */
  meuProdutor: Produtor | undefined;
  /** Produtor do tipo "Corretora" (produção da casa). */
  produtorCorretora: Produtor | undefined;
  /** Produtor padrão para novos cadastros: o do usuário, senão a corretora. */
  produtorPadrao: string | null;
  /** Rateio da apólice (vazio quando a comissão é de um único produtor). */
  rateio: (apoliceId: string) => { produtor_id: string; percentual: number }[];
};

type Ctx = {
  ws: Workspace;
  refresh: () => Promise<unknown>;
  openForm: (req: FormRequest) => void;
  openRecord: (kind: RecordKind, id: string) => void;
  confirm: (req: ConfirmRequest) => Promise<string | false>;
  /** Executa uma ação, mostra aviso de sucesso/erro e recarrega os dados. */
  run: (action: () => Promise<unknown>, success?: string) => Promise<boolean>;
  message: (
    chave: string,
    vars: {
      nome?: string | null | undefined;
      veiculo?: string | undefined;
      vencimento?: string | null | undefined;
    },
  ) => string;
  alertDays: number;
  get: Lookups;
};

const WorkspaceContext = createContext<Ctx | null>(null);

export function useWorkspace(): Ctx {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error("useWorkspace fora do WorkspaceProvider");
  return ctx;
}

export type UiState = {
  form: FormRequest | null;
  record: { kind: RecordKind; id: string } | null;
  confirm: (ConfirmRequest & { resolve: (v: string | false) => void }) | null;
};

export const WORKSPACE_KEY = ["workspace"] as const;

/** Carrega do servidor; sem conexão, usa a última cópia guardada neste navegador (só consulta). */
async function carregarWorkspace(): Promise<Workspace> {
  try {
    const ws = await loadWorkspace();
    void salvarSnapshot(ws);
    return ws;
  } catch (e) {
    if (semConexao(e)) {
      const s = await lerSnapshot();
      if (s) return { ...s.ws, offlineDesde: s.em };
    }
    throw e;
  }
}

export function useWorkspaceQuery() {
  const queryClient = useQueryClient();
  const q = useQuery({
    queryKey: WORKSPACE_KEY,
    queryFn: carregarWorkspace,
    retry: (n, e) => n < 1 && !semConexao(e),
    staleTime: 30_000,
    // roda mesmo sem internet, para cair na cópia local
    networkMode: "always",
    // em modo consulta, tenta voltar ao normal de tempos em tempos
    refetchInterval: (query) => (query.state.data?.offlineDesde ? 30_000 : false),
  });
  useEffect(() => {
    const voltar = () => void queryClient.invalidateQueries({ queryKey: WORKSPACE_KEY });
    window.addEventListener("online", voltar);
    return () => window.removeEventListener("online", voltar);
  }, [queryClient]);
  return q;
}

export function WorkspaceProvider({
  ws,
  children,
  setUi,
}: {
  ws: Workspace;
  children: ReactNode;
  setUi: (fn: (s: UiState) => UiState) => void;
}) {
  const queryClient = useQueryClient();
  const refresh = useCallback(
    () => queryClient.invalidateQueries({ queryKey: WORKSPACE_KEY }),
    [queryClient],
  );

  const get = useMemo<Lookups>(() => {
    const idx = <T extends { id: string }>(rows: T[]) => new Map(rows.map((r) => [r.id, r]));
    const c = idx(ws.clientes),
      l = idx(ws.leads),
      v = idx(ws.veiculos),
      a = idx(ws.apolices),
      s = idx(ws.seguradoras),
      u = idx(ws.profiles),
      p = idx(ws.produtores);
    const rat = new Map<string, { produtor_id: string; percentual: number }[]>();
    for (const r of ws.apolice_rateio) {
      const list = rat.get(r.apolice_id) ?? [];
      list.push({ produtor_id: r.produtor_id, percentual: Number(r.percentual) });
      rat.set(r.apolice_id, list);
    }
    const meu = ws.produtores.find((x) => x.usuario_id === ws.userId && x.ativo);
    const casa = ws.produtores.find((x) => x.tipo === "Corretora" && x.ativo);
    // Produtor padrão escolhido nas Preferências (vale para todos os usuários da corretora).
    const padraoId = (ws.empresa as { produtor_padrao_id?: string | null }).produtor_padrao_id;
    const escolhido = padraoId
      ? ws.produtores.find((x) => x.id === padraoId && x.ativo)
      : undefined;
    return {
      cliente: (id) => (id ? c.get(id) : undefined),
      lead: (id) => (id ? l.get(id) : undefined),
      veiculo: (id) => (id ? v.get(id) : undefined),
      apolice: (id) => (id ? a.get(id) : undefined),
      seguradora: (id) => (id ? s.get(id) : undefined),
      usuario: (id) => (id ? u.get(id) : undefined),
      clienteNome: (id) => (id && c.get(id)?.nome) || "—",
      veiculoNome: (id) => {
        const x = id ? v.get(id) : undefined;
        return x ? `${x.marca} ${x.modelo} · ${x.placa}`.trim() : "—";
      },
      usuarioNome: (id) => (id && u.get(id)?.nome) || "—",
      produtor: (id) => (id ? p.get(id) : undefined),
      produtorNome: (id) => (id && p.get(id)?.nome) || "—",
      meuProdutor: meu,
      produtorCorretora: casa,
      produtorPadrao: (escolhido ?? meu ?? casa)?.id ?? null,
      rateio: (id) => rat.get(id) ?? [],
    };
  }, [ws]);

  const message = useCallback<Ctx["message"]>(
    (chave, vars) => {
      const tpl = ws.mensagens.find((m) => m.chave === chave)?.texto ?? "Olá, {nome}! Tudo bem?";
      return fillTemplate(tpl, {
        nome: firstName(vars.nome),
        veiculo: vars.veiculo ?? "veículo",
        vencimento: vars.vencimento ? dateBR(vars.vencimento) : "",
        corretora: ws.empresa.nome,
      });
    },
    [ws.mensagens, ws.empresa.nome],
  );

  const offline = !!ws.offlineDesde;
  const run = useCallback<Ctx["run"]>(
    async (action, success) => {
      if (offline) {
        toast.error(MSG_OFFLINE);
        return false;
      }
      try {
        await action();
        if (success) toast.success(success);
        await refresh();
        return true;
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Não foi possível concluir.");
        return false;
      }
    },
    [refresh, offline],
  );

  const value = useMemo<Ctx>(
    () => ({
      ws,
      refresh,
      get,
      message,
      run,
      alertDays: ws.empresa.dias_alerta_renovacao || 60,
      openForm: (req) => {
        if (offline) toast.error(MSG_OFFLINE);
        else setUi((s) => ({ ...s, form: req }));
      },
      openRecord: (kind, id) => setUi((s) => ({ ...s, record: { kind, id } })),
      confirm: (req) =>
        new Promise((resolve) => setUi((s) => ({ ...s, confirm: { ...req, resolve } }))),
    }),
    [ws, refresh, get, message, run, setUi, offline],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useUiState() {
  return useState<UiState>({ form: null, record: null, confirm: null });
}
