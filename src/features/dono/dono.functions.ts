// Marca como dono da plataforma a conta do proprietário do Corretix, sem precisar do
// editor SQL. Só funciona para os e-mails abaixo, com e-mail confirmado.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { LIMITE_PADRAO_MES, inicioDoMesSP } from "@/features/leitura-ia/esquema";

/** Contas do proprietário da plataforma. */
const EMAILS_DONO = ["paulo@prevpluscorretora.com.br"];

export const garantirDono = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.auth.admin.getUserById(context.userId);
    const user = data?.user;
    if (error || !user?.email) return { dono: false };
    const email = user.email.trim().toLowerCase();
    if (!EMAILS_DONO.includes(email) || !user.email_confirmed_at) return { dono: false };
    const ins = await supabaseAdmin
      .from("plataforma_donos" as "profiles")
      .upsert({ user_id: user.id } as never, { onConflict: "user_id", ignoreDuplicates: true });
    if (ins.error) {
      console.error("[dono]", ins.error.message);
      return { dono: false, erro: ins.error.message };
    }
    return { dono: true };
  });

/** O e-mail é de uma conta de dono (para o app tentar se marcar sozinho). */
export const ehEmailDono = (email: string | null | undefined) =>
  !!email && EMAILS_DONO.includes(email.trim().toLowerCase());

type Admin = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];
// Tabelas lidas pelo painel sem os tipos gerados (algumas ficaram fora deles).
const tabela = (adm: Admin, nome: string) => adm.from(nome as "profiles");

/** Só o dono (marcado no banco, ou a conta do proprietário com e-mail confirmado). */
async function conferirDono(adm: Admin, userId: string, claims?: unknown) {
  // Com a verificação em duas etapas ativa, o painel só abre depois do código (sessão aal2).
  const aal = (claims as { aal?: string } | undefined)?.aal ?? "aal1";
  if (aal !== "aal2") {
    const { data: f } = await adm.auth.admin.mfa.listFactors({ userId });
    if (f?.factors?.some((x) => x.status === "verified")) return false;
  }
  const { data } = await tabela(adm, "plataforma_donos")
    .select("user_id")
    .eq("user_id" as never, userId as never)
    .limit(1);
  if (data?.length) return true;
  const { data: u } = await adm.auth.admin.getUserById(userId);
  return !!u?.user?.email_confirmed_at && ehEmailDono(u.user.email);
}

/** Grava no registro de acessos do dono (que não pode ser apagado). Sem a tabela, só ignora. */
async function registrar(
  adm: Admin,
  userId: string,
  acao: string,
  detalhes: Record<string, unknown> = {},
  corretoraId: string | null = null,
) {
  try {
    const { data: u } = await adm.auth.admin.getUserById(userId);
    const r = await tabela(adm, "dono_acessos").insert({
      user_id: userId,
      email: u?.user?.email ?? null,
      acao,
      corretora_id: corretoraId,
      detalhes,
    } as never);
    if (r.error) console.error("[dono] registro", r.error.message);
  } catch (e) {
    console.error("[dono] registro", e);
  }
}

type UsuarioAuth = {
  id: string;
  email: string | null;
  nome: string | null;
  criado_em: string | null;
  confirmado: boolean;
  ultimo_acesso: string | null;
};

async function todosUsuarios(adm: Admin): Promise<UsuarioAuth[]> {
  const out: UsuarioAuth[] = [];
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await adm.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(error.message);
    const lista = data?.users ?? [];
    for (const u of lista)
      out.push({
        id: u.id,
        email: u.email ?? null,
        nome: (u.user_metadata?.["nome"] ??
          u.user_metadata?.["full_name"] ??
          u.user_metadata?.["name"] ??
          null) as string | null,
        criado_em: u.created_at ?? null,
        confirmado: !!u.email_confirmed_at,
        ultimo_acesso: u.last_sign_in_at ?? null,
      });
    if (lista.length < 1000) break;
  }
  return out;
}

async function contar(adm: Admin, nome: string, empresa: string) {
  const { count } = await tabela(adm, nome)
    .select("id", { count: "exact", head: true })
    .eq("empresa_id", empresa);
  return count ?? 0;
}

/**
 * Lista das corretoras para o Painel do dono, montada no servidor com a chave de serviço
 * (não depende de função SQL nem de permissões do banco). Traz também quem se cadastrou
 * mas ainda não tem corretora (e-mail não confirmado, cadastro incompleto).
 */
export const listarCorretoras = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin: adm } = await import("@/integrations/supabase/client.server");
    if (!(await conferirDono(adm, context.userId, context.claims)))
      throw new Error("Acesso restrito ao dono da plataforma.");

    const [emp, ass, prof, roles, usuarios] = await Promise.all([
      tabela(adm, "empresas")
        .select("id, nome, created_at")
        .order("created_at", { ascending: false }),
      tabela(adm, "assinaturas").select(
        "empresa_id, status, teste_ate, pago_ate, proxima_cobranca, valor, ultimo_pagamento_em",
      ),
      tabela(adm, "profiles").select("id, empresa_id, nome, email, created_at"),
      tabela(adm, "user_roles").select("user_id, role"),
      todosUsuarios(adm),
    ]);
    for (const r of [emp, prof, roles]) if (r.error) throw new Error(r.error.message);
    // Sem a tabela de assinaturas (cobrança ainda não ligada no banco), lista mesmo assim.
    const cobrancaAtiva = !ass.error;
    if (
      ass.error &&
      !/schema cache|does not exist|PGRST205|42P01/i.test(`${ass.error.code} ${ass.error.message}`)
    )
      throw new Error(ass.error.message);

    type Emp = { id: string; nome: string; created_at: string };
    type Ass = {
      empresa_id: string;
      status: string;
      teste_ate: string | null;
      pago_ate: string | null;
      proxima_cobranca: string | null;
      valor: number | null;
      ultimo_pagamento_em: string | null;
    };
    type Prof = { id: string; empresa_id: string; nome: string; email: string; created_at: string };
    const empresas = (emp.data ?? []) as unknown as Emp[];
    const assin = new Map(
      ((cobrancaAtiva ? (ass.data ?? []) : []) as unknown as Ass[]).map((a) => [a.empresa_id, a]),
    );
    const perfis = ((prof.data ?? []) as unknown as Prof[]).sort((a, b) =>
      a.created_at.localeCompare(b.created_at),
    );
    const admins = new Set(
      ((roles.data ?? []) as unknown as { user_id: string; role: string }[])
        .filter((r) => r.role === "admin")
        .map((r) => r.user_id),
    );
    const authPorId = new Map(usuarios.map((u) => [u.id, u]));

    // Leituras de PDF com IA no mês e limite de cada corretora (sem as tabelas, fica vazio).
    const [leit, lim] = await Promise.all([
      tabela(adm, "leituras_ia").select("empresa_id").gte("created_at", inicioDoMesSP()),
      tabela(adm, "empresas").select("id, limite_leituras_ia"),
    ]);
    const leiturasMes = new Map<string, number>();
    for (const r of (leit.error ? [] : (leit.data ?? [])) as unknown as { empresa_id: string }[])
      leiturasMes.set(r.empresa_id, (leiturasMes.get(r.empresa_id) ?? 0) + 1);
    const limites = new Map(
      (
        (lim.error ? [] : (lim.data ?? [])) as unknown as {
          id: string;
          limite_leituras_ia: number | null;
        }[]
      ).map((r) => [r.id, r.limite_leituras_ia]),
    );
    const limitePadrao = Number(process.env["IA_LEITURAS_MES"] || LIMITE_PADRAO_MES);

    const contagens = await Promise.all(
      empresas.map(async (e) => {
        const [clientes, apolices] = await Promise.all([
          contar(adm, "clientes", e.id),
          contar(adm, "apolices", e.id),
        ]);
        return { clientes, apolices };
      }),
    );

    const linhas = empresas.map((e, i) => {
      const n = contagens[i] ?? { clientes: 0, apolices: 0 };
      const a = assin.get(e.id);
      const daEmpresa = perfis.filter((p) => p.empresa_id === e.id);
      const adm1 = daEmpresa.find((p) => admins.has(p.id)) ?? daEmpresa[0];
      const acessos = daEmpresa
        .map((p) => authPorId.get(p.id)?.ultimo_acesso)
        .filter((x): x is string => !!x)
        .sort();
      return {
        empresa_id: e.id,
        nome: e.nome,
        criada_em: e.created_at,
        status: a?.status ?? "isenta",
        teste_ate: a?.teste_ate ?? null,
        pago_ate: a?.pago_ate ?? null,
        proxima_cobranca: a?.proxima_cobranca ?? null,
        valor: a?.valor == null ? null : Number(a.valor),
        ultimo_pagamento_em: a?.ultimo_pagamento_em ?? null,
        admin_nome: adm1?.nome || null,
        admin_email: adm1?.email || (adm1 ? (authPorId.get(adm1.id)?.email ?? null) : null),
        usuarios: daEmpresa.length,
        clientes: n.clientes,
        apolices: n.apolices,
        ultimo_acesso: acessos.at(-1) ?? null,
        leituras_ia: leiturasMes.get(e.id) ?? 0,
        limite_ia: limites.get(e.id) ?? null,
      };
    });

    const comPerfil = new Set(perfis.map((p) => p.id));
    const semCorretora = usuarios
      .filter((u) => !comPerfil.has(u.id))
      .sort((a, b) => (b.criado_em ?? "").localeCompare(a.criado_em ?? ""));

    // Registra a consulta (uma vez a cada 30 minutos, para não encher o registro).
    const desde = new Date(Date.now() - 30 * 60_000).toISOString();
    const recente = await tabela(adm, "dono_acessos")
      .select("id")
      .eq("user_id" as never, context.userId as never)
      .eq("acao" as never, "ver_painel" as never)
      .gte("created_at", desde)
      .limit(1);
    if (!recente.error && !recente.data?.length)
      await registrar(adm, context.userId, "ver_painel", { corretoras: linhas.length });

    return { linhas, semCorretora, cobrancaAtiva, limitePadrao, limiteAtivo: !lim.error };
  });

export type AcessoDono = {
  id: string;
  email: string | null;
  acao: string;
  corretora_id: string | null;
  /** Detalhes em JSON (texto, para atravessar a função do servidor). */
  detalhes: string;
  created_at: string;
};

/** Registro de acessos do dono, para o próprio dono conferir. */
export const listarAcessosDono = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin: adm } = await import("@/integrations/supabase/client.server");
    if (!(await conferirDono(adm, context.userId, context.claims)))
      throw new Error("Acesso restrito ao dono da plataforma.");
    const { data, error } = await tabela(adm, "dono_acessos")
      .select("id, email, acao, corretora_id, detalhes, created_at")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) return { disponivel: false, itens: [] as AcessoDono[] };
    const itens = (
      (data ?? []) as unknown as (Omit<AcessoDono, "detalhes"> & { detalhes: unknown })[]
    ).map((a) => ({ ...a, detalhes: JSON.stringify(a.detalhes ?? {}) }));
    return { disponivel: true, itens: itens as AcessoDono[] };
  });

/** Registra que o dono exportou a lista de corretoras. */
export const registrarExportacao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin: adm } = await import("@/integrations/supabase/client.server");
    if (!(await conferirDono(adm, context.userId, context.claims))) return { ok: false };
    await registrar(adm, context.userId, "exportar_lista");
    return { ok: true };
  });

/** Define o limite mensal de leituras de PDF com IA de uma corretora (null = padrão). */
export const definirLimiteLeituras = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { empresaId: string; limite: number | null }) => {
    if (!d?.empresaId || typeof d.empresaId !== "string") throw new Error("Corretora inválida.");
    const l = d.limite;
    if (l !== null && (!Number.isInteger(l) || l < 0 || l > 10000))
      throw new Error("Limite deve ser um número de 0 a 10000.");
    return { empresaId: d.empresaId, limite: l };
  })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin: adm } = await import("@/integrations/supabase/client.server");
    if (!(await conferirDono(adm, context.userId, context.claims)))
      throw new Error("Acesso restrito ao dono da plataforma.");
    const r = await tabela(adm, "empresas")
      .update({ limite_leituras_ia: data.limite } as never)
      .eq("id", data.empresaId);
    if (r.error)
      throw new Error(
        /limite_leituras_ia/.test(r.error.message)
          ? "Falta rodar a atualização do banco (corretix-leitura-ia.sql)."
          : r.error.message,
      );
    await registrar(adm, context.userId, "limite_ia", { limite: data.limite }, data.empresaId);
    return { ok: true };
  });

type RpcAdm = (
  f: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>;

function erroRpc(e: { message: string; code?: string }): Error {
  return new Error(
    e.code === "PGRST202" || /could not find the function/i.test(e.message)
      ? "Falta rodar a atualização do banco (corretix-dono-excluir.sql)."
      : e.message,
  );
}

/** Exclui a conta de uma corretora: cancela a assinatura no Mercado Pago, apaga os arquivos e
 * todos os dados e usuários dela. Exige digitar o nome da corretora. Não vale para a do dono. */
export const excluirCorretora = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: { empresaId: string; confirmacao: string; semMercadoPago?: boolean | undefined }) => {
      if (!d?.empresaId || typeof d.empresaId !== "string") throw new Error("Corretora inválida.");
      return {
        empresaId: d.empresaId,
        confirmacao: String(d.confirmacao ?? ""),
        semMercadoPago: d.semMercadoPago === true,
      };
    },
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin: adm } = await import("@/integrations/supabase/client.server");
    if (!(await conferirDono(adm, context.userId, context.claims)))
      throw new Error("Acesso restrito ao dono da plataforma.");
    const eu = await adm
      .from("profiles")
      .select("empresa_id")
      .eq("id", context.userId)
      .maybeSingle();
    if (eu.data?.empresa_id === data.empresaId)
      throw new Error("Esta é a sua corretora: ela não pode ser excluída por aqui.");
    const emp = await adm
      .from("empresas")
      .select("id, nome")
      .eq("id", data.empresaId)
      .maybeSingle();
    if (!emp.data) throw new Error("Corretora não encontrada.");
    const norm = (s: string) =>
      s
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
    if (norm(data.confirmacao) !== norm(emp.data.nome))
      throw new Error("O nome digitado não confere. Nada foi excluído.");

    // 1) Assinatura: cancela no Mercado Pago para não cobrar mais.
    let assinaturaCancelada = false;
    let avisoMercadoPago = "";
    const ass = await tabela(adm, "assinaturas")
      .select("status, mp_preapproval_id")
      .eq("empresa_id", data.empresaId)
      .maybeSingle();
    const pre = (ass.data as { status?: string; mp_preapproval_id?: string | null } | null)
      ?.mp_preapproval_id;
    if (pre) {
      const { cancelarPreapproval } = await import("@/lib/billing/mercadopago.server");
      try {
        await cancelarPreapproval(pre);
        assinaturaCancelada = true;
      } catch (e) {
        const msg = e instanceof Error ? e.message : "";
        // A assinatura é de outra conta do Mercado Pago (ex.: a conta antiga): a chave atual não
        // tem acesso. O dono decide se segue mesmo assim (avisado na tela).
        const outraConta = /\((403|404)\)|not authorized|not found/i.test(msg);
        if (/cancel/i.test(msg)) {
          // já estava cancelada
        } else if (outraConta && data.semMercadoPago) {
          avisoMercadoPago =
            "A assinatura era de outra conta do Mercado Pago: confira lá se ficou cancelada.";
        } else if (outraConta) {
          throw new Error(
            "MP_OUTRA_CONTA: A assinatura desta corretora foi feita em outra conta do Mercado Pago (provavelmente a antiga), e a conta atual não consegue cancelá-la.",
          );
        } else {
          throw new Error(
            `Não consegui cancelar a assinatura no Mercado Pago (${msg}). Cancele por lá e tente de novo.`,
          );
        }
      }
    }

    // 2) Arquivos (documentos e logo) da pasta da corretora.
    const pasta = adm.storage.from("documentos");
    let arquivos = 0;
    for (let i = 0; i < 50; i++) {
      const l = await pasta.list(data.empresaId, { limit: 1000 });
      const lista = Array.isArray(l.data) ? l.data : [];
      const nomes = lista.map((f) => `${data.empresaId}/${f.name}`);
      if (!nomes.length) break;
      const r = await pasta.remove(nomes);
      if (r.error) break;
      arquivos += nomes.length;
    }

    // 3) Dados e usuários.
    const rpc = adm.rpc as unknown as RpcAdm;
    const r = await rpc.call(adm, "dono_excluir_corretora", { _empresa: data.empresaId });
    if (r.error) throw erroRpc(r.error);
    await registrar(
      adm,
      context.userId,
      "excluir_corretora",
      {
        nome: emp.data.nome,
        usuarios: Number(r.data ?? 0),
        arquivos,
        assinaturaCancelada,
        ...(avisoMercadoPago ? { aviso: avisoMercadoPago } : {}),
      },
      data.empresaId,
    );
    return { usuarios: Number(r.data ?? 0), arquivos, assinaturaCancelada, avisoMercadoPago };
  });

/** Exclui um cadastro que nunca montou corretora (ex.: e-mail não confirmado). */
export const excluirCadastroSemCorretora = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { userId: string }) => {
    if (!d?.userId || typeof d.userId !== "string") throw new Error("Cadastro inválido.");
    return { userId: d.userId };
  })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin: adm } = await import("@/integrations/supabase/client.server");
    if (!(await conferirDono(adm, context.userId, context.claims)))
      throw new Error("Acesso restrito ao dono da plataforma.");
    if (data.userId === context.userId) throw new Error("Esta é a sua conta.");
    const { data: u } = await adm.auth.admin.getUserById(data.userId);
    const rpc = adm.rpc as unknown as RpcAdm;
    const r = await rpc.call(adm, "dono_excluir_usuario", { _uid: data.userId });
    if (r.error) throw erroRpc(r.error);
    await registrar(adm, context.userId, "excluir_cadastro", { email: u?.user?.email ?? "" });
    return { ok: true };
  });
