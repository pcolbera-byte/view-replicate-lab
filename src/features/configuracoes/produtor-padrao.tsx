// Produtor que já vem escolhido nos cadastros novos (apólices, clientes, leads).
import { useWorkspace } from "@/components/app/workspace-context";
import { updateFields } from "@/lib/data/workspace";

export function ProdutorPadraoField() {
  const { ws, run, get } = useWorkspace();
  const atual = (ws.empresa as { produtor_padrao_id?: string | null }).produtor_padrao_id ?? "";
  const ativos = ws.produtores.filter((p) => p.ativo);
  const automatico = (get.meuProdutor ?? get.produtorCorretora)?.nome;
  return (
    <label className="block text-sm font-semibold">
      Produtor padrão nos cadastros novos
      <select
        disabled={!ws.isAdmin}
        value={atual}
        data-testid="produtor-padrao"
        onChange={(e) => {
          const novo = e.target.value || null;
          void run(
            () => updateFields("empresas", ws.empresa.id, { produtor_padrao_id: novo } as never),
            "Produtor padrão salvo.",
          );
        }}
        className="mt-1.5 block h-11 w-full rounded-md border bg-background px-3 text-sm font-normal sm:max-w-md"
      >
        <option value="">Automático{automatico ? ` (hoje: ${automatico})` : ""}</option>
        {ativos.map((p) => (
          <option key={p.id} value={p.id}>
            {p.nome}
            {p.tipo === "Corretora" ? " (corretora)" : ""}
          </option>
        ))}
      </select>
      <span className="mt-1 block text-xs font-normal text-muted-foreground">
        Já vem escolhido em apólices, clientes e leads novos (você pode trocar em cada cadastro). Na
        renovação, continua o produtor da apólice anterior. Automático: o produtor ligado ao seu
        usuário ou, na falta, a própria corretora.
      </span>
    </label>
  );
}
