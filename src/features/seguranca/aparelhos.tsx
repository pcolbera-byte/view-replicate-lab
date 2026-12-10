// "Aparelhos que acessaram sua conta" (Minha conta) e o tempo de saída automática (Preferências).
import { useQuery } from "@tanstack/react-query";
import { LogOut, MonitorSmartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/components/app/workspace-context";
import { Badge, Card, CardHeader } from "@/components/shared/ui";
import { supabase } from "@/integrations/supabase/client";
import { updateFields } from "@/lib/data/workspace";
import { dateTimeBR } from "@/lib/format";
import { idDoAparelho, OPCOES_INATIVIDADE } from "./sessao-util";

type Aparelho = {
  id: string;
  dispositivo: string;
  descricao: string | null;
  ip: string | null;
  primeiro_acesso: string;
  ultimo_acesso: string;
};

export function AparelhosConta() {
  const { run, confirm } = useWorkspace();
  const q = useQuery({
    queryKey: ["meus-aparelhos"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("acessos_dispositivos" as "clientes")
        .select("*")
        .order("ultimo_acesso", { ascending: false })
        .limit(30);
      return error ? null : (data as unknown as Aparelho[]);
    },
  });
  if (q.data === null) return null; // atualização do banco ainda não aplicada
  const este = idDoAparelho();
  return (
    <Card className="mt-5" data-testid="aparelhos">
      <CardHeader
        title="Aparelhos que acessaram sua conta"
        subtitle="Quando a conta é acessada de um aparelho novo, você recebe um aviso por e-mail."
        action={
          <Button
            size="sm"
            variant="outline"
            data-testid="sair-outros"
            onClick={async () => {
              const ok = await confirm({
                title: "Sair de todos os outros aparelhos?",
                description:
                  "Quem estiver usando a sua conta em outro computador ou celular será desconectado e terá de entrar de novo. Se você suspeita de acesso indevido, troque também a senha.",
                confirmLabel: "Sair dos outros",
              });
              if (ok)
                await run(async () => {
                  const { error } = await supabase.auth.signOut({ scope: "others" });
                  if (error) throw error;
                }, "Os outros aparelhos foram desconectados.");
            }}
          >
            <LogOut /> Sair dos outros aparelhos
          </Button>
        }
      />
      <div className="divide-y">
        {(q.data ?? []).map((a) => (
          <div key={a.id} className="flex items-center gap-3 px-4 py-3 text-sm lg:px-5">
            <MonitorSmartphone size={18} className="shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{a.descricao || "Aparelho"}</p>
              <p className="text-xs text-muted-foreground">
                Último acesso {dateTimeBR(a.ultimo_acesso)} · primeiro em{" "}
                {dateTimeBR(a.primeiro_acesso)}
                {a.ip ? ` · IP ${a.ip}` : ""}
              </p>
            </div>
            {a.dispositivo === este && <Badge tone="info">Este aparelho</Badge>}
          </div>
        ))}
        {q.data && !q.data.length && (
          <p className="px-4 py-3 text-sm text-muted-foreground lg:px-5">
            Nenhum acesso registrado ainda.
          </p>
        )}
      </div>
    </Card>
  );
}

export function InatividadeField() {
  const { ws, run } = useWorkspace();
  const atual = (ws.empresa as { sessao_inatividade_min?: number }).sessao_inatividade_min ?? 240;
  return (
    <label className="block text-sm font-semibold">
      Sair automaticamente sem uso
      <select
        disabled={!ws.isAdmin}
        value={atual}
        data-testid="inatividade"
        onChange={(e) => {
          const min = Number(e.target.value);
          void run(
            () =>
              updateFields("empresas", ws.empresa.id, {
                sessao_inatividade_min: min,
              } as never),
            "Tempo de saída automática salvo.",
          );
        }}
        className="mt-1.5 block h-11 w-full rounded-md border bg-background px-3 text-sm font-normal sm:max-w-xs"
      >
        {OPCOES_INATIVIDADE.map((o) => (
          <option key={o.min} value={o.min}>
            {o.rotulo}
          </option>
        ))}
      </select>
      <span className="mt-1 block text-xs font-normal text-muted-foreground">
        Depois desse tempo sem mexer no Corretix, a pessoa sai e precisa entrar de novo. Protege
        computadores compartilhados ou esquecidos abertos. Vale para toda a equipe.
      </span>
    </label>
  );
}
