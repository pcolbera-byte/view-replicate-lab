// Camada de acesso a dados: tudo que fala com o Supabase passa por aqui.
// O isolamento por corretora é garantido no banco (RLS); aqui só enviamos empresa_id nos inserts.
import { supabase } from "@/integrations/supabase/client";
import { apagarSnapshot, semConexao } from "@/lib/offline/snapshot";
import type { Database } from "@/integrations/supabase/types";
import type { Assinatura } from "@/lib/plano";
import { ehEmailDono, garantirDono } from "@/features/dono/dono.functions";
import type {
  Apolice,
  ApoliceRateio,
  Atividade,
  Cliente,
  Cobertura,
  Comissao,
  Conciliacao,
  Condutor,
  Contato,
  DataTable,
  Documento,
  Empresa,
  Endosso,
  FormTable,
  FormValues,
  Lead,
  Mensagem,
  Parcela,
  Produtor,
  Profile,
  Repasse,
  RepasseItem,
  Seguradora,
  Sinistro,
  Tarefa,
  UserRole,
  Veiculo,
} from "./types";

export type Workspace = {
  /** Preenchido quando os dados vêm da cópia local (sem conexão): data da cópia. */
  offlineDesde?: string;
  userId: string;
  email: string;
  profile: Profile;
  empresa: Empresa;
  isAdmin: boolean;
  clientes: Cliente[];
  leads: Lead[];
  veiculos: Veiculo[];
  condutores: Condutor[];
  seguradoras: Seguradora[];
  apolices: Apolice[];
  parcelas: Parcela[];
  comissoes: Comissao[];
  tarefas: Tarefa[];
  historico_contatos: Contato[];
  sinistros: Sinistro[];
  documentos: Documento[];
  mensagens: Mensagem[];
  atividades: Atividade[];
  profiles: Profile[];
  user_roles: UserRole[];
  produtores: Produtor[];
  apolice_rateio: ApoliceRateio[];
  /** false quando a migração de produtores ainda não foi aplicada no banco. */
  temProdutores: boolean;
  endossos: Endosso[];
  coberturas: Cobertura[];
  repasses: Repasse[];
  repasse_itens: RepasseItem[];
  conciliacoes: Conciliacao[];
  /** false antes da migração 20261013120000_operacao_corretora (endossos, coberturas,
   * repasses e conciliação). */
  temOperacao: boolean;
  /** Endosso com veículo, pagamento e outros dados (migração 20261013200000_endosso_detalhes). */
  temEndossoDetalhe: boolean;
  /** Prêmio líquido, IOF, adicional e custo na apólice (migração 20261013230000_premio_liquido). */
  temPremioLiquido: boolean;
  /** Comissão antecipada, baixa automática e 2FA (migração de 10/12/2026). */
  temComissaoForma: boolean;
  /** Número da proposta (migração de 15/12/2026). */
  temProposta: boolean;
  /** Assinatura da corretora (null antes da migração de assinaturas: acesso liberado). */
  assinatura: Assinatura | null;
  /** Dono da plataforma (vê o painel com todas as corretoras). */
  souDono: boolean;
};

const PAGE = 1000;

/** Acesso sem os tipos gerados: tabelas de migrações que o banco pode ainda não ter
 * (os tipos do Lovable são regerados a partir do banco publicado). */
const untyped = (table: string) => supabase.from(table as "clientes");

/** Busca todas as linhas (o PostgREST limita a 1000 por requisição). */
async function fetchAll<T>(
  table: DataTable,
  order = "created_at",
  ascending = false,
  limit?: number,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const to = limit ? Math.min(from + PAGE, limit) - 1 : from + PAGE - 1;
    const { data, error } = await untyped(table)
      .select("*")
      .order(order, { ascending })
      .range(from, to);
    if (error) throw new Error(`Falha ao carregar ${table}: ${error.message}`);
    rows.push(...((data ?? []) as T[]));
    if (!data || data.length < PAGE || (limit && rows.length >= limit)) break;
  }
  return rows;
}

/** Tabela que depende de uma migração mais nova: se ainda não existir no banco, devolve null
 * em vez de derrubar o app inteiro. */
async function fetchOptional<T>(
  table: DataTable,
  order = "created_at",
  ascending = true,
): Promise<T[] | null> {
  try {
    return await fetchAll<T>(table, order, ascending);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (/does not exist|could not find the table|schema cache|PGRST205|42P01/i.test(msg))
      return null;
    throw e;
  }
}

export async function loadWorkspace(): Promise<Workspace> {
  const { data: auth, error: authErr } = await supabase.auth.getUser();
  // Sem conexão o getUser falha sem que a sessão tenha terminado.
  if (authErr && semConexao(authErr)) throw new TypeError("Failed to fetch");
  if (!auth.user) throw new Error("Sua sessão terminou. Entre novamente.");
  const { data: profile, error: pErr } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", auth.user.id)
    .maybeSingle();
  if (pErr) throw new Error(pErr.message);
  if (!profile) throw new Error("Seu usuário ainda não está vinculado a uma corretora.");
  if (!profile.ativo) throw new Error("Seu acesso foi desativado pelo administrador da corretora.");
  const { data: empresa, error: eErr } = await supabase
    .from("empresas")
    .select("*")
    .eq("id", profile.empresa_id)
    .single();
  if (eErr || !empresa) throw new Error("Não foi possível carregar sua corretora.");

  const [
    clientes,
    leads,
    veiculos,
    condutores,
    seguradoras,
    apolices,
    parcelas,
    comissoes,
    tarefas,
    historico,
    sinistros,
    documentos,
    mensagens,
    atividades,
    profiles,
    roles,
    produtores,
    rateio,
    endossos,
    coberturas,
    repasses,
    repasseItens,
    conciliacoes,
  ] = await Promise.all([
    fetchAll<Cliente>("clientes"),
    fetchAll<Lead>("leads"),
    fetchAll<Veiculo>("veiculos"),
    fetchAll<Condutor>("condutores", "created_at", true),
    fetchAll<Seguradora>("seguradoras", "nome", true),
    fetchAll<Apolice>("apolices"),
    fetchAll<Parcela>("parcelas", "vencimento", true),
    fetchAll<Comissao>("comissoes", "data_prevista", true),
    fetchAll<Tarefa>("tarefas", "data", true),
    fetchAll<Contato>("historico_contatos"),
    fetchAll<Sinistro>("sinistros"),
    fetchAll<Documento>("documentos"),
    fetchAll<Mensagem>("mensagens", "created_at", true),
    fetchAll<Atividade>("atividades", "created_at", false, 200),
    fetchAll<Profile>("profiles", "nome", true),
    fetchAll<UserRole>("user_roles", "id", true),
    fetchOptional<Produtor>("produtores", "nome"),
    fetchOptional<ApoliceRateio>("apolice_rateio"),
    fetchOptional<Endosso>("endossos", "data_emissao"),
    fetchOptional<Cobertura>("apolice_coberturas", "ordem"),
    fetchOptional<Repasse>("repasses", "competencia", false),
    fetchOptional<RepasseItem>("repasse_itens"),
    fetchOptional<Conciliacao>("conciliacoes", "created_at", false),
  ]);
  const assinatura = await untyped("assinaturas")
    .select("*")
    .maybeSingle()
    .then(({ data, error }) => (error ? null : (data as unknown as Assinatura | null)));
  let souDono = await rpcSemTipos<boolean>("sou_dono").catch(() => false);
  // Conta do proprietário ainda não marcada como dona: marca agora (no servidor) e confere.
  if (souDono !== true && ehEmailDono(auth.user.email)) {
    const r = await garantirDono().catch(() => ({ dono: false }));
    if (r.dono) souDono = await rpcSemTipos<boolean>("sou_dono").catch(() => false);
  }
  const temPremioLiquido = await untyped("apolices")
    .select("premio_liquido")
    .limit(1)
    .then(({ error }) => !error);
  const temProposta = await untyped("apolices")
    .select("proposta")
    .limit(1)
    .then(({ error }) => !error);
  const temComissaoForma = await untyped("apolices")
    .select("comissao_forma")
    .limit(1)
    .then(({ error }) => !error);
  const temEndossoDetalhe =
    endossos !== null &&
    (await untyped("endossos")
      .select("dados")
      .limit(1)
      .then(({ error }) => !error));

  return {
    userId: auth.user.id,
    email: auth.user.email ?? profile.email,
    profile,
    empresa,
    isAdmin: roles.some((r) => r.user_id === auth.user.id && r.role === "admin"),
    clientes,
    leads,
    veiculos,
    condutores,
    seguradoras,
    apolices,
    parcelas,
    comissoes,
    tarefas,
    historico_contatos: historico,
    sinistros,
    documentos,
    mensagens,
    atividades,
    profiles,
    user_roles: roles,
    produtores: produtores ?? [],
    apolice_rateio: rateio ?? [],
    temProdutores: produtores !== null,
    endossos: endossos ?? [],
    coberturas: coberturas ?? [],
    repasses: repasses ?? [],
    repasse_itens: repasseItens ?? [],
    conciliacoes: conciliacoes ?? [],
    temOperacao: endossos !== null,
    temEndossoDetalhe,
    temPremioLiquido,
    temComissaoForma,
    temProposta,
    assinatura,
    souDono: souDono === true,
  };
}

// ---------- Escrita ----------------------------------------------------------
type AnyTable =
  | FormTable
  | "empresas"
  | "mensagens"
  | "convites"
  | "profiles"
  | "documentos"
  | "apolice_rateio"
  | "endossos"
  | "apolice_coberturas"
  | "repasses";

function translateError(message: string): string {
  if (/row-level security|violates row-level/i.test(message))
    return "Você não tem permissão para esta ação ou o registro vinculado não pertence à sua corretora.";
  if (/duplicate key/i.test(message)) {
    if (/apolices_renovacao_unica/.test(message))
      return "Esta apólice já foi renovada por outra apólice.";
    if (/convites_email_pendente/.test(message))
      return "Já existe um convite pendente para este e-mail.";
    return "Já existe um registro com estes dados.";
  }
  if (/foreign key/i.test(message))
    return "Este registro possui vínculos (veículos, apólices, tarefas...) e não pode ser excluído.";
  if (/permission denied/i.test(message)) return "Você não tem permissão para esta ação.";
  return message;
}

function fail(error: { message: string } | null): void {
  if (error) throw new Error(translateError(error.message));
}

/** Insere ou atualiza. `empresa_id` é sempre o da corretora do usuário. Retorna o id salvo. */
export async function saveRecord(
  table: AnyTable,
  values: FormValues,
  empresaId: string,
  id?: string,
): Promise<string> {
  const payload: FormValues = { ...values };
  delete payload["id"];
  delete payload["created_at"];
  delete payload["updated_at"];
  if (table !== "profiles") payload["empresa_id"] = empresaId;
  // O cliente tipado exige a tabela literal; a validação de colunas acontece no banco.
  const from = supabase.from(table as "clientes");
  if (id) {
    const { error } = await from.update(payload as never).eq("id", id);
    fail(error);
    return id;
  }
  const { data, error } = await from
    .insert(payload as never)
    .select("id")
    .single();
  fail(error);
  return (data as { id: string }).id;
}

export async function updateFields(table: AnyTable, id: string, values: FormValues): Promise<void> {
  const { error } = await supabase
    .from(table as "clientes")
    .update(values as never)
    .eq("id", id);
  fail(error);
}

export async function deleteRecord(table: AnyTable, id: string): Promise<void> {
  const { data, error } = await supabase
    .from(table as "clientes")
    .delete()
    .eq("id", id)
    .select("id");
  fail(error);
  if (!data?.length)
    throw new Error(
      "Não foi possível excluir. Apenas administradores podem excluir este tipo de registro.",
    );
}

type Rpc = Database["public"]["Functions"];
export async function rpc<K extends keyof Rpc>(
  fn: K,
  args?: Rpc[K]["Args"],
): Promise<Rpc[K]["Returns"]> {
  const { data, error } = await (
    supabase.rpc as unknown as (
      f: string,
      a?: unknown,
    ) => Promise<{ data: unknown; error: { message: string } | null }>
  )(fn, args);
  fail(error);
  return data as Rpc[K]["Returns"];
}

/** Chama uma função do banco que pode ainda não estar nos tipos gerados. */
export async function rpcSemTipos<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const call = supabase.rpc as unknown as (
    f: string,
    a?: unknown,
  ) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>;
  const { data, error } = await call.call(supabase, fn, args);
  if (error) {
    if (
      error.code === "PGRST202" ||
      /could not find the function|does not exist/i.test(error.message)
    )
      throw new Error("Esta função ainda não existe no banco de dados (falta uma atualização).");
    fail(error);
  }
  return data as T;
}

/** Funções que dependem da migração complementar (dados de demonstração). Não usam os tipos
 * gerados, para o app compilar mesmo antes de a migração ser aplicada, e avisam se ela faltar. */
export async function rpcComplemento(fn: "gerar_dados_demo" | "limpar_dados_demo"): Promise<void> {
  // .call(supabase, …): o método precisa do próprio cliente como "this".
  const call = supabase.rpc as unknown as (
    f: string,
  ) => Promise<{ error: { message: string; code?: string } | null }>;
  const { error } = await call.call(supabase, fn);
  if (!error) return;
  if (
    error.code === "PGRST202" ||
    /could not find the function|does not exist/i.test(error.message)
  ) {
    throw new Error(
      "Esta função ainda não existe no banco de dados (falta a atualização 20260930120000_complementos_gestao).",
    );
  }
  fail(error);
}

/** Substitui o rateio de comissão da apólice pelas linhas informadas (vazio = sem rateio). */
export async function saveRateio(
  apoliceId: string,
  empresaId: string,
  linhas: { produtor_id: string; percentual: number }[],
): Promise<void> {
  const rateio = untyped("apolice_rateio");
  const del = await rateio.delete().eq("apolice_id" as "id", apoliceId);
  fail(del.error);
  const validas = linhas.filter((l) => l.produtor_id && l.percentual > 0);
  if (!validas.length) return;
  const { error } = await untyped("apolice_rateio").insert(
    validas.map((l) => ({ ...l, apolice_id: apoliceId, empresa_id: empresaId })) as never,
  );
  fail(error);
}

/** Substitui as coberturas da apólice pelas linhas informadas. */
export async function saveCoberturas(
  apoliceId: string,
  empresaId: string,
  linhas: Pick<Cobertura, "nome" | "limite" | "franquia" | "premio">[],
): Promise<void> {
  const del = await untyped("apolice_coberturas")
    .delete()
    .eq("apolice_id" as "id", apoliceId);
  fail(del.error);
  const validas = linhas.filter((l) => l.nome.trim());
  if (!validas.length) return;
  const { error } = await untyped("apolice_coberturas").insert(
    validas.map((l, i) => ({
      nome: l.nome.trim(),
      limite: l.limite,
      franquia: l.franquia ?? "",
      premio: l.premio,
      ordem: i,
      apolice_id: apoliceId,
      empresa_id: empresaId,
    })) as never,
  );
  fail(error);
}

// ---------- Documentos (Storage privado) --------------------------------------
export const DOCS_BUCKET = "documentos";
const MAX_FILE = 20 * 1024 * 1024;

export async function uploadDocument(
  file: File,
  empresaId: string,
  userId: string,
  links: {
    cliente_id?: string | null | undefined;
    veiculo_id?: string | null | undefined;
    apolice_id?: string | null | undefined;
    sinistro_id?: string | null | undefined;
  },
  categoria: string,
): Promise<void> {
  if (file.size > MAX_FILE) throw new Error("Arquivo maior que 20 MB.");
  const safe = file.name
    .normalize("NFD")
    .replace(/[^\w.-]+/g, "_")
    .slice(-80);
  const path = `${empresaId}/${crypto.randomUUID()}-${safe}`;
  const up = await supabase.storage
    .from(DOCS_BUCKET)
    .upload(path, file, { upsert: false, ...(file.type ? { contentType: file.type } : {}) });
  if (up.error) throw new Error(`Falha no envio: ${up.error.message}`);
  const { error } = await supabase.from("documentos").insert({
    empresa_id: empresaId,
    nome: file.name,
    caminho: path,
    tamanho: file.size,
    tipo_mime: file.type,
    enviado_por: userId,
    categoria,
    cliente_id: links.cliente_id ?? null,
    veiculo_id: links.veiculo_id ?? null,
    apolice_id: links.apolice_id ?? null,
    sinistro_id: links.sinistro_id ?? null,
  });
  if (error) {
    await supabase.storage.from(DOCS_BUCKET).remove([path]);
    fail(error);
  }
}

// ---------- Logo da corretora ----------
export async function enviarLogoEmpresa(file: File, empresaId: string): Promise<string> {
  if (!/^image\/(png|jpeg)$/.test(file.type)) throw new Error("Envie uma imagem PNG ou JPG.");
  if (file.size > 2 * 1024 * 1024) throw new Error("Imagem maior que 2 MB.");
  const ext = file.type === "image/png" ? "png" : "jpg";
  const path = `${empresaId}/logo-${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage
    .from(DOCS_BUCKET)
    .upload(path, file, { upsert: false, contentType: file.type });
  if (up.error) throw new Error(`Falha no envio: ${up.error.message}`);
  return path;
}

/** URL utilizável do logo (aceita caminho no armazenamento ou endereço https). */
export async function urlLogoEmpresa(logo: string | null | undefined): Promise<string | null> {
  if (!logo) return null;
  if (/^https?:\/\//.test(logo)) return logo;
  const { data } = await supabase.storage.from(DOCS_BUCKET).createSignedUrl(logo, 600);
  return data?.signedUrl ?? null;
}

export async function documentUrl(path: string, download = false): Promise<string> {
  const { data, error } = await supabase.storage
    .from(DOCS_BUCKET)
    .createSignedUrl(path, 120, download ? { download: true } : undefined);
  if (error || !data) throw new Error("Não foi possível abrir o arquivo.");
  return data.signedUrl;
}

export async function deleteDocument(doc: Documento): Promise<void> {
  await deleteRecord("documentos", doc.id);
  await supabase.storage.from(DOCS_BUCKET).remove([doc.caminho]);
}

/** Exclui a conta do usuário logado (exigência das lojas de aplicativos). Se ele for o único
 * usuário da corretora, apaga também todos os dados e arquivos dela. */
export async function excluirMinhaConta(ws: Workspace): Promise<"conta" | "conta_e_corretora"> {
  const sozinho = ws.profiles.filter((p) => p.id !== ws.userId).length === 0;
  if (sozinho && ws.documentos.length) {
    const caminhos = ws.documentos.map((d) => d.caminho);
    for (let i = 0; i < caminhos.length; i += 100)
      await supabase.storage.from(DOCS_BUCKET).remove(caminhos.slice(i, i + 100));
  }
  const call = supabase.rpc as unknown as (
    f: string,
  ) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>;
  const { data, error } = await call.call(supabase, "excluir_minha_conta");
  if (error) {
    if (error.code === "PGRST202" || /could not find the function/i.test(error.message))
      throw new Error(
        "A exclusão de conta ainda não está ativa no banco. Aplique a atualização 20260930180000_excluir_conta.sql.",
      );
    fail(error);
  }
  await supabase.auth.signOut();
  return data as "conta" | "conta_e_corretora";
}

export async function signOut(): Promise<void> {
  await apagarSnapshot();
  await supabase.auth.signOut();
}
