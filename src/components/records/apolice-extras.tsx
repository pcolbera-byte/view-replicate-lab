// Partes da ficha da apólice ligadas à operação: dados do ramo e coberturas.
import { useState } from "react";
import { Ban, FilePlus2, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/shared/panel";
import { EmptyState, KeyValues } from "@/components/shared/ui";
import { useWorkspace } from "@/components/app/workspace-context";
import { ENDOSSO_TIPOS, type Apolice, type Cobertura, type Endosso } from "@/lib/data/types";
import { premioAtual, numeroApolice } from "@/lib/domain";
import { deleteRecord, rpcSemTipos, saveCoberturas } from "@/lib/data/workspace";
import {
  camposItens,
  COBERTURAS_SUGERIDAS,
  dadosDoRamo,
  grupoDoRamo,
  itensDoRamo,
  totalItens,
  valorCampo,
  type CampoRamo,
  type ItemRamo,
} from "@/lib/ramos";
import { dateBR, money, todayISO } from "@/lib/format";
import { cn } from "@/lib/utils";

const box = "h-10 w-full rounded-md border bg-background px-3 text-sm font-normal";
const lbl = "block text-xs font-semibold text-muted-foreground";

export function AvisoMigracao() {
  return (
    <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
      Para usar esta função, aplique a atualização do banco{" "}
      <strong>20261013120000_operacao_corretora</strong> (Lovable Cloud → SQL).
    </p>
  );
}

// ---------------------------------------------------------------- Dados do ramo
export function DadosRamo({ a }: { a: Apolice }) {
  const itens = dadosDoRamo(a);
  const defItens = camposItens(a.ramo);
  const bens = itensDoRamo(a);
  if (!itens.length && !bens.length) return null;
  return (
    <div className="mt-6" data-testid="dados-ramo">
      <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-celeste">
        Dados do seguro {a.ramo}
      </h3>
      {itens.length > 0 && (
        <KeyValues
          items={itens.map(([k, v]) => [k, v, k === "Beneficiários" || v.length > 40] as const)}
        />
      )}
      {defItens && bens.length > 0 && (
        <TabelaItens titulo={defItens.titulo} campos={defItens.campos} itens={bens} />
      )}
    </div>
  );
}

function TabelaItens({
  titulo,
  campos,
  itens,
}: {
  titulo: string;
  campos: CampoRamo[];
  itens: ItemRamo[];
}) {
  const temValor = campos.some((c) => c.key === "valor");
  return (
    <div className="mt-4" data-testid="itens-apolice">
      <p className="mb-2 text-xs font-semibold text-muted-foreground">
        {titulo} ({itens.length})
      </p>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-xs text-muted-foreground">
            <tr>
              <th className="px-2.5 py-1.5 text-left font-semibold">Nº</th>
              {campos.map((c) => (
                <th
                  key={c.key}
                  className={cn(
                    "px-2.5 py-1.5 font-semibold",
                    c.type === "money" ? "text-right" : "text-left",
                  )}
                >
                  {c.label.replace(" (R$)", "")}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {itens.map((i, n) => (
              <tr key={n} className="border-t">
                <td className="px-2.5 py-1.5 text-muted-foreground">{n + 1}</td>
                {campos.map((c) => (
                  <td
                    key={c.key}
                    className={cn(
                      "px-2.5 py-1.5",
                      c.type === "money" && "whitespace-nowrap text-right tabular-nums",
                    )}
                  >
                    {valorCampo(c, i[c.key]) || "—"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {temValor && itens.length > 1 && (
            <tfoot className="border-t bg-muted/40 font-semibold">
              <tr>
                <td className="px-2.5 py-1.5" colSpan={campos.length}>
                  Total
                </td>
                <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums">
                  {money(totalItens(itens))}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Coberturas
type LinhaCob = { nome: string; limite: string; franquia: string; premio: string };
const paraLinha = (c: Cobertura): LinhaCob => ({
  nome: c.nome,
  limite: c.limite == null ? "" : String(c.limite),
  franquia: c.franquia ?? "",
  premio: c.premio == null ? "" : String(c.premio),
});

export function CoberturasSection({ a }: { a: Apolice }) {
  const { ws, run } = useWorkspace();
  const lista = ws.coberturas
    .filter((c) => c.apolice_id === a.id)
    .sort((x, y) => x.ordem - y.ordem);
  const [editando, setEditando] = useState<LinhaCob[] | null>(null);
  const sugestoes = COBERTURAS_SUGERIDAS[grupoDoRamo(a.ramo)];
  const lmiTotal = lista.reduce((t, c) => t + Number(c.premio || 0), 0);

  async function salvar() {
    if (!editando) return;
    const ok = await run(
      () =>
        saveCoberturas(
          a.id,
          ws.empresa.id,
          editando.map((l) => ({
            nome: l.nome,
            limite: l.limite.trim() ? Number(l.limite) : null,
            franquia: l.franquia,
            premio: l.premio.trim() ? Number(l.premio) : null,
          })),
        ),
      "Coberturas salvas.",
    );
    if (ok) setEditando(null);
  }

  return (
    <div className="mt-6" data-testid="coberturas">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-xs font-bold uppercase tracking-wide text-celeste">Coberturas</h3>
        {ws.temOperacao && (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setEditando(
                lista.length
                  ? lista.map(paraLinha)
                  : [{ nome: "", limite: "", franquia: "", premio: "" }],
              )
            }
          >
            <Pencil /> {lista.length ? "Editar" : "Cadastrar"}
          </Button>
        )}
      </div>
      {!ws.temOperacao ? (
        <AvisoMigracao />
      ) : lista.length ? (
        <div className="overflow-hidden rounded-md border text-sm">
          <div className="grid grid-cols-[1fr_7rem_6.5rem] gap-2 bg-muted/50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            <span>Cobertura</span>
            <span className="text-right">Limite (LMI)</span>
            <span className="text-right">Franquia</span>
          </div>
          {lista.map((c) => (
            <div key={c.id} className="grid grid-cols-[1fr_7rem_6.5rem] gap-2 border-t px-3 py-2">
              <span className="min-w-0">
                {c.nome}
                {c.premio != null && (
                  <span className="block text-xs text-muted-foreground">
                    prêmio {money(c.premio)}
                  </span>
                )}
              </span>
              <span className="text-right tabular-nums">
                {c.limite != null ? money(c.limite) : "—"}
              </span>
              <span className="truncate text-right text-muted-foreground">{c.franquia || "—"}</span>
            </div>
          ))}
          {lmiTotal > 0 && (
            <p className="border-t bg-muted/30 px-3 py-2 text-right text-xs text-muted-foreground">
              Soma dos prêmios por cobertura: {money(lmiTotal)}
            </p>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Nenhuma cobertura cadastrada.</p>
      )}

      <Modal
        open={!!editando}
        onClose={() => setEditando(null)}
        title="Coberturas da apólice"
        description={`${a.seguradora} ${numeroApolice(a)} · ${a.ramo}`}
        width="w-[min(96vw,760px)]"
        footer={
          <>
            <Button variant="outline" onClick={() => setEditando(null)}>
              Cancelar
            </Button>
            <Button onClick={() => void salvar()} data-testid="salvar-coberturas">
              Salvar coberturas
            </Button>
          </>
        }
      >
        {editando && (
          <div className="space-y-3">
            <datalist id={`cob-${a.id}`}>
              {sugestoes.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
            <div className="hidden grid-cols-[1fr_8rem_7rem_7rem_2.25rem] gap-2 text-xs font-semibold text-muted-foreground sm:grid">
              <span>Cobertura</span>
              <span>Limite / LMI (R$)</span>
              <span>Franquia</span>
              <span>Prêmio (R$)</span>
              <span />
            </div>
            {editando.map((l, i) => {
              const upd = (patch: Partial<LinhaCob>) =>
                setEditando(editando.map((x, j) => (j === i ? { ...x, ...patch } : x)));
              return (
                <div
                  key={i}
                  className="grid grid-cols-2 gap-2 rounded-md border p-2 sm:grid-cols-[1fr_8rem_7rem_7rem_2.25rem] sm:border-0 sm:p-0"
                >
                  <input
                    aria-label={`Cobertura ${i + 1}`}
                    list={`cob-${a.id}`}
                    value={l.nome}
                    placeholder="Ex.: Incêndio, raio e explosão"
                    onChange={(e) => upd({ nome: e.target.value })}
                    className={cn(box, "col-span-2 sm:col-span-1")}
                  />
                  <input
                    aria-label={`Limite ${i + 1}`}
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min={0}
                    placeholder="Limite"
                    value={l.limite}
                    onChange={(e) => upd({ limite: e.target.value })}
                    className={box}
                  />
                  <input
                    aria-label={`Franquia ${i + 1}`}
                    placeholder="Franquia"
                    value={l.franquia}
                    onChange={(e) => upd({ franquia: e.target.value })}
                    className={box}
                  />
                  <input
                    aria-label={`Prêmio ${i + 1}`}
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min={0}
                    placeholder="Prêmio"
                    value={l.premio}
                    onChange={(e) => upd({ premio: e.target.value })}
                    className={box}
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="Remover cobertura"
                    onClick={() => setEditando(editando.filter((_, j) => j !== i))}
                  >
                    <Trash2 />
                  </Button>
                </div>
              );
            })}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setEditando([...editando, { nome: "", limite: "", franquia: "", premio: "" }])
                }
              >
                <Plus /> Adicionar cobertura
              </Button>
              {sugestoes
                .filter((s) => !editando.some((l) => l.nome === s))
                .slice(0, 4)
                .map((s) => (
                  <Button
                    key={s}
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-xs"
                    onClick={() =>
                      setEditando([
                        ...editando.filter((l) => l.nome.trim()),
                        { nome: s, limite: "", franquia: "", premio: "" },
                      ])
                    }
                  >
                    + {s}
                  </Button>
                ))}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
