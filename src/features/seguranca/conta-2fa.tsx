// Cartões de "Verificação em duas etapas": o do próprio usuário (Minha conta) e o da equipe
// (Usuários, para o administrador).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ShieldCheck, ShieldOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/components/app/workspace-context";
import { Badge, Card, CardHeader } from "@/components/shared/ui";
import { supabase } from "@/integrations/supabase/client";
import { rpcSemTipos, updateFields } from "@/lib/data/workspace";
import { AtivarDoisFatores } from "./ativar";
import { desativar, fatorAtivo } from "./dois-fatores";
import { removerDoisFatores } from "./dois-fatores.functions";

type ComExigir = { exigir_2fa?: boolean };

function useMeu2fa() {
  return useQuery({
    queryKey: ["meu-2fa"],
    queryFn: async () => {
      const [f, n] = await Promise.all([
        fatorAtivo(),
        supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
      ]);
      return { fator: f, aal: n.data?.currentLevel ?? "aal1" };
    },
  });
}

export function DoisFatoresConta() {
  const { ws, confirm, run, refresh } = useWorkspace();
  const qc = useQueryClient();
  const q = useMeu2fa();
  const [ativando, setAtivando] = useState(false);
  const exigida = !!(ws.empresa as ComExigir).exigir_2fa;
  const atualizar = async () => {
    await qc.invalidateQueries({ queryKey: ["meu-2fa"] });
    await qc.invalidateQueries({ queryKey: ["equipe-2fa"] });
    await refresh();
  };
  const fator = q.data?.fator;
  return (
    <Card className="mt-5" data-testid="conta-2fa">
      <CardHeader
        title="Verificação em duas etapas"
        subtitle="Além da senha, o login pede um código de 6 números do aplicativo autenticador do seu celular. Mesmo que alguém descubra a sua senha, não entra sem o celular."
        action={
          fator ? (
            <Badge tone="good">
              <ShieldCheck size={13} /> Ativa
            </Badge>
          ) : (
            <Badge tone="neutral">Desativada</Badge>
          )
        }
      />
      <div className="p-4 lg:p-5">
        {q.isLoading ? null : fator ? (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              Ativada em {new Date(fator.created_at).toLocaleDateString("pt-BR")}. Ao entrar no
              Corretix, tenha o celular por perto.
            </p>
            {exigida ? (
              <p className="text-xs text-muted-foreground">
                A sua corretora exige a verificação; ela não pode ser desativada.
              </p>
            ) : (
              <Button
                variant="outline"
                size="sm"
                data-testid="desativar-2fa"
                onClick={async () => {
                  const ok = await confirm({
                    title: "Desativar a verificação em duas etapas?",
                    description: "O login volta a pedir só a senha.",
                    confirmLabel: "Desativar",
                    destructive: true,
                  });
                  if (ok)
                    await run(async () => {
                      await desativar(fator.id);
                      await atualizar();
                    }, "Verificação em duas etapas desativada.");
                }}
              >
                <ShieldOff /> Desativar
              </Button>
            )}
          </div>
        ) : ativando ? (
          <AtivarDoisFatores
            onAtivada={() => {
              setAtivando(false);
              void atualizar();
            }}
          />
        ) : (
          <Button onClick={() => setAtivando(true)} data-testid="ativar-2fa-botao">
            <ShieldCheck /> Ativar a verificação em duas etapas
          </Button>
        )}
      </div>
    </Card>
  );
}

export function DoisFatoresEquipe() {
  const { ws, run, confirm, refresh } = useWorkspace();
  const qc = useQueryClient();
  const meu = useMeu2fa();
  const equipe = useQuery({
    queryKey: ["equipe-2fa", ws.empresa.id],
    enabled: ws.isAdmin,
    queryFn: () =>
      rpcSemTipos<{ user_id: string; ativa: boolean }[]>("equipe_2fa").catch(() => null),
  });
  if (!ws.isAdmin || !("exigir_2fa" in ws.empresa) || equipe.data === null) return null;
  const exigida = !!(ws.empresa as ComExigir).exigir_2fa;
  const ativa = new Map((equipe.data ?? []).map((r) => [r.user_id, r.ativa]));
  const podeExigir = !!meu.data?.fator && meu.data.aal === "aal2";
  return (
    <Card className="mt-5" data-testid="equipe-2fa">
      <CardHeader
        title="Verificação em duas etapas da equipe"
        subtitle="Quem ativou precisa do código do celular para entrar. Você pode exigir de todos."
      />
      <div className="space-y-4 p-4 lg:p-5">
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            className="mt-1 size-4"
            checked={exigida}
            disabled={!podeExigir && !exigida}
            data-testid="exigir-2fa"
            onChange={(e) =>
              void run(
                async () => {
                  await updateFields("empresas", ws.empresa.id, {
                    exigir_2fa: e.target.checked,
                  } as never);
                  await refresh();
                },
                e.target.checked
                  ? "Verificação exigida de toda a equipe."
                  : "Verificação deixou de ser obrigatória.",
              )
            }
          />
          <span>
            <span className="font-semibold">Exigir de todos os usuários da corretora</span>
            <span className="block text-xs text-muted-foreground">
              {podeExigir || exigida
                ? "Quem ainda não ativou terá de ativar no próximo login."
                : "Ative primeiro na sua conta (Minha conta) para poder exigir da equipe."}
            </span>
          </span>
        </label>
        <div className="divide-y rounded-md border">
          {ws.profiles.map((p) => (
            <div key={p.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate">
                {p.nome || p.email}
                {p.id === ws.userId && " (você)"}
              </span>
              {ativa.get(p.id) ? (
                <>
                  <Badge tone="good">Ativa</Badge>
                  {p.id !== ws.userId && (
                    <button
                      type="button"
                      className="text-xs text-muted-foreground underline"
                      data-testid={`remover-2fa-${p.id}`}
                      onClick={async () => {
                        const ok = await confirm({
                          title: `Remover a verificação de ${p.nome || p.email}?`,
                          description:
                            "Use quando a pessoa perdeu ou trocou o celular. Ela entra só com a senha e pode ativar de novo (ou terá de ativar, se a corretora exige).",
                          confirmLabel: "Remover",
                          destructive: true,
                        });
                        if (ok)
                          await run(async () => {
                            await removerDoisFatores({ data: { userId: p.id } });
                            await qc.invalidateQueries({ queryKey: ["equipe-2fa"] });
                          }, "Verificação removida.");
                      }}
                    >
                      Remover
                    </button>
                  )}
                </>
              ) : (
                <Badge tone="neutral">Desativada</Badge>
              )}
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}
