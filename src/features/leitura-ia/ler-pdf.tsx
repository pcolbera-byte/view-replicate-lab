// "Ler PDF": o corretor escolhe a proposta / apólice / endosso em PDF, a IA lê, ele confere o
// resumo e o cadastro abre preenchido. Cliente e veículo novos são cadastrados antes; o PDF
// fica anexado à apólice ao salvar.
import { useRef, useState } from "react";
import { FileText, Loader2, Sparkles, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useWorkspace } from "@/components/app/workspace-context";
import { saveCoberturas, saveRecord, uploadDocument } from "@/lib/data/workspace";
import { dateBR, money, todayISO } from "@/lib/format";
import { numeroApolice } from "@/lib/domain";
import { lerDocumentoSeguro } from "./leitura.functions";
import { planejarLeitura, type PlanoLeitura } from "./mapear";

type Etapa =
  | { tipo: "escolher" }
  | { tipo: "lendo"; passo: string }
  | { tipo: "erro"; msg: string }
  | { tipo: "pronto"; plano: PlanoLeitura; arquivo: File };

const NOME_TIPO: Record<PlanoLeitura["tipo"], string> = {
  proposta: "Proposta",
  apolice: "Apólice",
  endosso: "Endosso",
  outro: "Documento",
};

export function LerPdfButton({ variant = "outline" }: { variant?: "outline" | "default" }) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <Button variant={variant} onClick={() => setAberto(true)}>
        <Sparkles /> Ler PDF
      </Button>
      {aberto && <LerPdfDialog onClose={() => setAberto(false)} />}
    </>
  );
}

function LerPdfDialog({ onClose }: { onClose: () => void }) {
  const { ws, openForm, openRecord, run, get } = useWorkspace();
  const [etapa, setEtapa] = useState<Etapa>({ tipo: "escolher" });
  const [arrastando, setArrastando] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [anexar, setAnexar] = useState(true);

  async function ler(arquivo: File) {
    if (!/\.pdf$/i.test(arquivo.name) && arquivo.type !== "application/pdf") {
      setEtapa({ tipo: "erro", msg: "Escolha um arquivo PDF." });
      return;
    }
    try {
      setEtapa({ tipo: "lendo", passo: "Abrindo o PDF…" });
      const { prepararPdf } = await import("./pdf");
      const pedido = await prepararPdf(arquivo);
      setEtapa({ tipo: "lendo", passo: "Lendo os dados com IA… (uns 10 a 30 segundos)" });
      const doc = await lerDocumentoSeguro({
        data: { arquivo: pedido.arquivo, texto: pedido.texto, imagens: pedido.imagens },
      });
      const plano = planejarLeitura(doc, ws, todayISO());
      setEtapa({ tipo: "pronto", plano, arquivo });
    } catch (e) {
      setEtapa({ tipo: "erro", msg: e instanceof Error ? e.message : "Falha ao ler o PDF." });
    }
  }

  async function anexarPdf(
    arquivo: File,
    apoliceId: string,
    clienteId: string | null,
    tipo: string,
  ) {
    if (!anexar) return;
    try {
      await uploadDocument(
        arquivo,
        ws.empresa.id,
        ws.userId,
        { apolice_id: apoliceId, cliente_id: clienteId },
        tipo === "proposta" ? "Proposta" : "Apólice",
      );
    } catch (e) {
      toast.error(
        `Apólice salva, mas o PDF não foi anexado: ${e instanceof Error ? e.message : ""}`,
      );
    }
  }

  async function continuar(plano: PlanoLeitura, arquivo: File) {
    // Endosso: anexa à apólice e abre a ficha para registrar o endosso.
    if (plano.tipo === "endosso" && plano.endossoDe) {
      const alvo = plano.endossoDe;
      await anexarPdf(arquivo, alvo.id, alvo.cliente_id, "endosso");
      onClose();
      openRecord("apolice", alvo.id);
      const d = plano.doc;
      toast.info(
        [
          `Endosso ${d.numero_endosso ?? ""} da apólice ${numeroApolice(alvo)}${anexar ? " (PDF anexado)" : ""}.`,
          d.endosso_descricao ? `Alteração: ${d.endosso_descricao}.` : "",
          plano.apolice["premio"] != null
            ? `Prêmio: ${money(Number(plano.apolice["premio"]))}.`
            : "",
          "Registre na aba Endossos.",
        ]
          .filter(Boolean)
          .join(" "),
        { duration: 12000 },
      );
      return;
    }

    let clienteId = plano.cliente.existente?.id ?? null;
    let veiculoId = plano.veiculo?.existente?.id ?? null;
    let seguradoraId = plano.seguradora.id;
    const ok = await run(async () => {
      if (!seguradoraId && plano.seguradora.nome) {
        seguradoraId = await saveRecord(
          "seguradoras",
          { nome: plano.seguradora.nome, ativo: true },
          ws.empresa.id,
        );
      }
      if (!clienteId && plano.cliente.novo) {
        clienteId = await saveRecord(
          "clientes",
          { ...plano.cliente.novo, responsavel_id: ws.userId },
          ws.empresa.id,
        );
      }
      if (clienteId && !veiculoId && plano.veiculo?.novo && plano.veiculo.novo["placa"]) {
        veiculoId = await saveRecord(
          "veiculos",
          { ...plano.veiculo.novo, cliente_id: clienteId },
          ws.empresa.id,
        );
      }
    });
    if (!ok) return;

    const base = plano.existente;
    const anterior = plano.anterior;
    const herdado = anterior
      ? {
          comissao_percentual:
            (anterior as { comissao_percentual?: number | null }).comissao_percentual ?? null,
          ...(ws.temProdutores && (anterior as { produtor_id?: string | null }).produtor_id
            ? { produtor_id: (anterior as { produtor_id?: string | null }).produtor_id ?? null }
            : {}),
        }
      : {};
    const initial = {
      ...herdado,
      ...plano.apolice,
      ...(clienteId ? { cliente_id: clienteId } : {}),
      ...(veiculoId ? { veiculo_id: veiculoId } : {}),
      ...(seguradoraId ? { seguradora_id: seguradoraId, seguradora: plano.seguradora.nome } : {}),
      responsavel_id: ws.userId,
    };
    if (base) {
      // Já cadastrada (normalmente a proposta): completa com o nº da apólice e os valores.
      delete (initial as Record<string, unknown>)["_gerar_parcelas"];
      delete (initial as Record<string, unknown>)["apolice_anterior_id"];
      delete (initial as Record<string, unknown>)["responsavel_id"];
      delete (initial as Record<string, unknown>)["observacoes"];
    }
    onClose();
    openForm({
      table: "apolices",
      ...(base ? { id: base.id } : {}),
      title: base
        ? "Completar apólice com o PDF"
        : `Cadastrar ${NOME_TIPO[plano.tipo].toLowerCase()} lida do PDF`,
      initial,
      ...(anterior ? { rateio: get.rateio(anterior.id) } : {}),
      onSaved: (id) => {
        void (async () => {
          if (plano.coberturas.length && ws.temOperacao) {
            try {
              await saveCoberturas(id, ws.empresa.id, plano.coberturas);
            } catch {
              /* coberturas são complemento: não atrapalham o cadastro */
            }
          }
          await anexarPdf(arquivo, id, clienteId, plano.tipo);
        })();
      },
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && etapa.tipo !== "lendo" && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="size-5 text-primary" /> Ler proposta, apólice ou endosso (PDF)
          </DialogTitle>
          <DialogDescription>
            A IA lê o PDF e preenche o cadastro. Você confere tudo antes de salvar.
          </DialogDescription>
        </DialogHeader>

        {etapa.tipo === "escolher" || etapa.tipo === "erro" ? (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => input.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setArrastando(true);
              }}
              onDragLeave={() => setArrastando(false)}
              onDrop={(e) => {
                e.preventDefault();
                setArrastando(false);
                const f = e.dataTransfer.files[0];
                if (f) void ler(f);
              }}
              className={`flex w-full flex-col items-center gap-2 rounded-lg border-2 border-dashed p-8 text-sm transition ${
                arrastando
                  ? "border-primary bg-primary/5"
                  : "border-muted-foreground/30 hover:bg-muted/50"
              }`}
            >
              <Upload className="size-8 text-muted-foreground" />
              <span className="font-medium">Arraste o PDF aqui ou clique para escolher</span>
              <span className="text-xs text-muted-foreground">
                Porto, Azul, Tokio, Yelum, Allianz, HDI… Propostas, apólices e endossos.
              </span>
            </button>
            <input
              ref={input}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              aria-label="Arquivo PDF"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void ler(f);
              }}
            />
            {etapa.tipo === "erro" && (
              <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
                {etapa.msg}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              O texto e as imagens das páginas são enviados ao serviço de IA só para a leitura.
              Dados de cartão e conta bancária não são cadastrados.
            </p>
          </div>
        ) : etapa.tipo === "lendo" ? (
          <div className="flex flex-col items-center gap-3 py-10 text-sm text-muted-foreground">
            <Loader2 className="size-8 animate-spin text-primary" />
            {etapa.passo}
          </div>
        ) : (
          <Resumo
            plano={etapa.plano}
            arquivo={etapa.arquivo}
            anexar={anexar}
            setAnexar={setAnexar}
          />
        )}

        {etapa.tipo === "pronto" && (
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setEtapa({ tipo: "escolher" })}>
              Ler outro PDF
            </Button>
            {etapa.plano.tipo === "endosso" && !etapa.plano.endossoDe ? null : (
              <Button onClick={() => void continuar(etapa.plano, etapa.arquivo)}>
                <FileText />
                {etapa.plano.tipo === "endosso"
                  ? "Abrir a apólice"
                  : etapa.plano.existente
                    ? "Atualizar a apólice existente"
                    : "Continuar no cadastro"}
              </Button>
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Linha({ rotulo, valor }: { rotulo: string; valor: React.ReactNode }) {
  if (valor === "" || valor == null) return null;
  return (
    <div className="flex justify-between gap-4 border-b py-1.5 text-sm last:border-0">
      <span className="text-muted-foreground">{rotulo}</span>
      <span className="text-right font-medium">{valor}</span>
    </div>
  );
}

function Tag({ tom, children }: { tom: "novo" | "ok" | "aviso"; children: React.ReactNode }) {
  const cls =
    tom === "ok"
      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
      : tom === "novo"
        ? "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300"
        : "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300";
  return <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${cls}`}>{children}</span>;
}

function Resumo({
  plano,
  arquivo,
  anexar,
  setAnexar,
}: {
  plano: PlanoLeitura;
  arquivo: File;
  anexar: boolean;
  setAnexar: (v: boolean) => void;
}) {
  const { get } = useWorkspace();
  const a = plano.apolice;
  const cli = plano.cliente.existente;
  const novoCli = plano.cliente.novo;
  const v = plano.veiculo;
  const valor = (k: string) => (a[k] != null && a[k] !== "" ? money(Number(a[k])) : "");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Tag tom="ok">{NOME_TIPO[plano.tipo]}</Tag>
        {plano.doc.tipo_seguro === "renovacao" && <Tag tom="ok">Renovação</Tag>}
        <span className="truncate text-muted-foreground">{arquivo.name}</span>
      </div>

      {plano.existente && (
        <p className="rounded-md bg-sky-50 p-3 text-sm text-sky-900 dark:bg-sky-950 dark:text-sky-200">
          Já existe no Corretix: {get.clienteNome(plano.existente.cliente_id)} ·{" "}
          {plano.existente.seguradora} {numeroApolice(plano.existente)}. Os dados do PDF vão
          completar esse cadastro (sem duplicar).
        </p>
      )}
      {plano.anterior && (
        <p className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
          Renovação da apólice {numeroApolice(plano.anterior)} ({plano.anterior.seguradora}, vence{" "}
          {dateBR(plano.anterior.vencimento)}). Ao salvar, ela fica como renovada.
        </p>
      )}
      {plano.endossoDe && (
        <p className="rounded-md bg-sky-50 p-3 text-sm text-sky-900 dark:bg-sky-950 dark:text-sky-200">
          Endosso da apólice {numeroApolice(plano.endossoDe)} de{" "}
          {get.clienteNome(plano.endossoDe.cliente_id)}.
          {plano.doc.endosso_descricao ? ` ${plano.doc.endosso_descricao}` : ""}
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <h4 className="mb-1 flex items-center gap-2 text-sm font-semibold">
            Segurado {cli ? <Tag tom="ok">já cadastrado</Tag> : <Tag tom="novo">novo</Tag>}
          </h4>
          <Linha rotulo="Nome" valor={cli?.nome ?? String(novoCli?.["nome"] ?? "")} />
          <Linha rotulo="CPF/CNPJ" valor={cli?.documento ?? String(novoCli?.["documento"] ?? "")} />
          {novoCli && (
            <>
              <Linha rotulo="Celular" valor={String(novoCli["whatsapp"] ?? "")} />
              <Linha rotulo="E-mail" valor={String(novoCli["email"] ?? "")} />
              <Linha
                rotulo="Cidade"
                valor={[novoCli["cidade"], novoCli["estado"]].filter(Boolean).join("/")}
              />
            </>
          )}
          {v && (
            <>
              <h4 className="mb-1 mt-3 flex items-center gap-2 text-sm font-semibold">
                Veículo{" "}
                {v.existente ? <Tag tom="ok">já cadastrado</Tag> : <Tag tom="novo">novo</Tag>}
              </h4>
              <Linha
                rotulo="Veículo"
                valor={
                  v.existente
                    ? `${v.existente.marca} ${v.existente.modelo}`
                    : `${v.novo?.["marca"] ?? ""} ${v.novo?.["modelo"] ?? ""}`
                }
              />
              <Linha rotulo="Placa" valor={v.existente?.placa ?? String(v.novo?.["placa"] ?? "")} />
              {v.novo && (
                <Linha
                  rotulo="Ano"
                  valor={[v.novo["ano_fabricacao"], v.novo["ano_modelo"]].filter(Boolean).join("/")}
                />
              )}
            </>
          )}
        </div>
        <div>
          <h4 className="mb-1 text-sm font-semibold">Seguro</h4>
          <Linha
            rotulo="Seguradora"
            valor={
              plano.seguradora.id ? (
                plano.seguradora.nome
              ) : plano.seguradora.nome ? (
                <>
                  {plano.seguradora.nome} <Tag tom="novo">nova</Tag>
                </>
              ) : (
                <Tag tom="aviso">não identificada</Tag>
              )
            }
          />
          <Linha rotulo="Ramo" valor={String(a["ramo"] ?? "")} />
          <Linha rotulo="Proposta" valor={String(a["proposta"] ?? "")} />
          <Linha rotulo="Apólice" valor={String(a["numero"] ?? "") || "aguardando emissão"} />
          <Linha
            rotulo="Vigência"
            valor={`${dateBR(String(a["inicio"]))} a ${dateBR(String(a["vencimento"]))}`}
          />
          <Linha rotulo="Prêmio líquido" valor={valor("premio_liquido")} />
          <Linha rotulo="Prêmio total" valor={valor("premio")} />
          <Linha
            rotulo="Pagamento"
            valor={[a["forma_pagamento"], a["parcelas_qtd"] ? `${a["parcelas_qtd"]}x` : ""]
              .filter(Boolean)
              .join(" · ")}
          />
          {plano.coberturas.length > 0 && (
            <Linha rotulo="Coberturas" valor={`${plano.coberturas.length} lidas`} />
          )}
        </div>
      </div>

      {plano.avisos.length > 0 && (
        <div className="rounded-md bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <p className="font-medium">Confira:</p>
          <ul className="list-disc pl-5">
            {plano.avisos.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
      )}

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={anexar} onChange={(e) => setAnexar(e.target.checked)} />
        Anexar o PDF aos documentos da apólice
      </label>
      <p className="text-xs text-muted-foreground">
        {plano.tipo === "endosso"
          ? "A ficha da apólice abre para você registrar o endosso."
          : `${!cli && novoCli ? "O cliente" : ""}${!cli && novoCli && v?.novo ? " e o veículo" : !cli ? "" : v?.novo ? "O veículo" : ""}${(!cli && novoCli) || v?.novo ? " serão cadastrados e o" : "O"} formulário da apólice abre preenchido para você conferir e salvar.`}
      </p>
    </div>
  );
}
