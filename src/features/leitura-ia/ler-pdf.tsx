// "Ler PDF": o corretor escolhe a proposta / apólice / endosso em PDF, a IA lê, ele confere o
// resumo e o cadastro abre preenchido. Cliente e veículo novos são cadastrados antes. O PDF
// não é guardado. Cada corretora tem um limite de leituras por mês.
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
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
import { saveCoberturas, saveRecord } from "@/lib/data/workspace";
import { dateBR, money, todayISO } from "@/lib/format";
import { numeroApolice } from "@/lib/domain";
import { lerDocumentoSeguro, usoLeiturasIa } from "./leitura.functions";
import { guardarEndossoPendente } from "./endosso-pendente";
import { combustivel, dataISO } from "./mapear";
import { ENDOSSO_TIPOS } from "@/lib/data/types";
import { maskPlate, normalize } from "@/lib/format";
import { abrirLeituraPdf, ouvirLeituraPdf, type PedidoLeituraPdf } from "./abrir";
import { ComprarPacoteButton } from "./leituras-card";
import { isNativeApp } from "@/lib/native";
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

export function LerPdfButton({
  variant = "outline",
  rotulo = "Ler PDF",
}: {
  variant?: "outline" | "default";
  rotulo?: string;
}) {
  return (
    <Button variant={variant} onClick={() => abrirLeituraPdf()}>
      <Sparkles /> {rotulo}
    </Button>
  );
}

/** Fica no layout e abre o diálogo quando alguém chama abrirLeituraPdf(). */
export function LerPdfHost() {
  const [pedido, setPedido] = useState<PedidoLeituraPdf | null>(null);
  useEffect(() => ouvirLeituraPdf((p) => setPedido(p)), []);
  if (!pedido) return null;
  return <LerPdfDialog renovacaoDe={pedido.renovacaoDe} onClose={() => setPedido(null)} />;
}

export function LerPdfDialog({
  onClose,
  renovacaoDe,
}: {
  onClose: () => void;
  renovacaoDe?: string | undefined;
}) {
  const { ws, openForm, openRecord, run, get } = useWorkspace();
  const [etapa, setEtapa] = useState<Etapa>({ tipo: "escolher" });
  const [arrastando, setArrastando] = useState(false);
  /** Apólice anterior escolhida na tela ("" = seguro novo, sem renovação). */
  const [anteriorId, setAnteriorId] = useState("");
  /** Endosso: a apólice alterada, escolhida na tela. */
  const [endossoId, setEndossoId] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();
  const uso = useQuery({
    queryKey: ["uso-leituras-ia"],
    queryFn: () => usoLeiturasIa(),
    staleTime: 0,
  });
  const esgotado = !!uso.data && uso.data.usadas >= uso.data.limite && uso.data.extras <= 0;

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
      const plano = planejarLeitura(doc, ws, todayISO(), renovacaoDe);
      setAnteriorId(plano.anterior?.id ?? "");
      setEndossoId(plano.endossoDe?.id ?? "");
      setEtapa({ tipo: "pronto", plano, arquivo });
      void qc.invalidateQueries({ queryKey: ["uso-leituras-ia"] });
    } catch (e) {
      void qc.invalidateQueries({ queryKey: ["uso-leituras-ia"] });
      setEtapa({ tipo: "erro", msg: e instanceof Error ? e.message : "Falha ao ler o PDF." });
    }
  }

  async function continuar(plano: PlanoLeitura) {
    // Endosso: abre a ficha da apólice para registrar o endosso.
    // Endosso: nunca vira apólice nova. Abre a ficha da apólice escolhida na aba Endossos,
    // com o formulário do endosso já preenchido para conferir e salvar.
    if (plano.tipo === "endosso") {
      const alvo = plano.candidatosEndosso.find((a) => a.id === endossoId);
      if (!alvo) return;
      const d = plano.doc;
      const a = plano.apolice;
      const num = (k: string) => (a[k] != null && a[k] !== "" ? Number(a[k]) : null);
      // Veículo do PDF (o de depois do endosso). Se for o mesmo já segurado, não é troca.
      const vd = d.veiculo && typeof d.veiculo === "object" ? d.veiculo : null;
      const placaLida = maskPlate(String(vd?.placa ?? ""));
      const chassiLido = String(vd?.chassi ?? "")
        .toUpperCase()
        .replace(/\s/g, "");
      const atual = alvo.veiculo_id ? ws.veiculos.find((x) => x.id === alvo.veiculo_id) : null;
      const mesmoVeiculo =
        !!atual &&
        ((!!placaLida && maskPlate(atual.placa ?? "") === placaLida) ||
          (chassiLido.length >= 10 && (atual.chassi ?? "").toUpperCase() === chassiLido));
      const novoVeic =
        vd && (placaLida || chassiLido) && !mesmoVeiculo
          ? {
              placa: placaLida,
              marca: String(vd.marca ?? "").toUpperCase(),
              modelo: String(vd.modelo ?? "").toUpperCase(),
              ano_fabricacao: vd.ano_fabricacao ? String(vd.ano_fabricacao) : "",
              ano_modelo: vd.ano_modelo ? String(vd.ano_modelo) : "",
              chassi: chassiLido,
              combustivel: combustivel(String(vd.combustivel ?? "")),
            }
          : null;
      guardarEndossoPendente(alvo.id, {
        tipo: tipoDoEndosso(d, !!novoVeic),
        numero: String(d.numero_endosso ?? "").trim(),
        data: dataISO(d.data_emissao) || todayISO(),
        inicio: dataISO(d.endosso_inicio) || dataISO(d.inicio) || todayISO(),
        premio: num("premio"),
        liquido: num("premio_liquido"),
        descricao: [
          d.endosso_descricao,
          !d.numero_endosso && d.numero_proposta ? `Proposta de endosso ${d.numero_proposta}` : "",
          d.observacoes,
        ]
          .filter(Boolean)
          .join("\n")
          .trim(),
        veiculo: novoVeic,
        forma: String(a["forma_pagamento"] ?? ""),
        parcelas: num("parcelas_qtd"),
        franquia: num("franquia"),
      });
      onClose();
      openRecord("apolice", alvo.id);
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
    // A escolha feita na tela vale mais que a sugestão: herda dados da anterior escolhida.
    const anterior = plano.candidatosAnterior.find((a) => a.id === anteriorId) ?? null;
    const daAnterior: Record<string, string | number | boolean | null> = {};
    if (anterior) {
      daAnterior["apolice_anterior_id"] = anterior.id;
      if (anterior.comissao_percentual != null && plano.doc.comissao_percentual == null)
        daAnterior["comissao_percentual"] = Number(anterior.comissao_percentual);
      if (anterior.comissao_forma) daAnterior["comissao_forma"] = anterior.comissao_forma;
      if (ws.temProdutores && anterior.produtor_id)
        daAnterior["produtor_id"] = anterior.produtor_id;
      const tf = anterior.dados_ramo?.["tipo_franquia"];
      if (typeof tf === "string" && tf && !plano.doc.tipo_franquia)
        daAnterior["ramo:tipo_franquia"] = tf;
    }
    const sugerida = { ...plano.apolice };
    if (!anterior) delete sugerida["apolice_anterior_id"];
    const initial = {
      ...sugerida,
      ...daAnterior,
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
        : anterior
          ? "Registrar apólice renovada (lida do PDF)"
          : `Cadastrar ${NOME_TIPO[plano.tipo].toLowerCase()} lida do PDF`,
      initial,
      ...(anterior ? { rateio: get.rateio(anterior.id) } : {}),
      onSaved: (id) => {
        if (!plano.coberturas.length || !ws.temOperacao) return;
        // Coberturas são complemento: uma falha aqui não atrapalha o cadastro.
        void saveCoberturas(id, ws.empresa.id, plano.coberturas).catch(() => undefined);
      },
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && etapa.tipo !== "lendo" && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="size-5 text-primary" />{" "}
            {renovacaoDe
              ? `Renovação de ${get.clienteNome(get.apolice(renovacaoDe)?.cliente_id)} pelo PDF`
              : "Ler proposta, apólice ou endosso (PDF)"}
          </DialogTitle>
          <DialogDescription>
            A IA lê o PDF e preenche o cadastro. Você confere tudo antes de salvar.
            {uso.data && (
              <span className="mt-1 block text-xs" data-testid="uso-ia">
                Leituras este mês: {uso.data.usadas} de {uso.data.limite}
                {uso.data.extras > 0 ? ` · ${uso.data.extras} extras disponíveis` : ""}
              </span>
            )}
          </DialogDescription>
        </DialogHeader>

        {esgotado && etapa.tipo !== "pronto" ? (
          <div className="space-y-3 rounded-md bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
            <p>
              {uso.data?.limite === 0
                ? "A leitura de PDF não está liberada para esta corretora."
                : `As ${uso.data?.limite} leituras incluídas neste mês já foram usadas. Elas voltam no dia 1º. Para continuar agora, compre um pacote avulso (as leituras extras não vencem).`}
            </p>
            {uso.data?.limite !== 0 &&
              (ws.isAdmin && !isNativeApp() ? (
                <ComprarPacoteButton />
              ) : (
                <p className="text-xs">Peça ao administrador da corretora para comprar o pacote.</p>
              ))}
          </div>
        ) : etapa.tipo === "escolher" || etapa.tipo === "erro" ? (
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
              O texto e as imagens das páginas são enviados ao serviço de IA só para a leitura; o
              PDF não fica guardado. Dados de cartão e conta bancária não são cadastrados.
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
            anteriorId={anteriorId}
            setAnteriorId={setAnteriorId}
            endossoId={endossoId}
            setEndossoId={setEndossoId}
          />
        )}

        {etapa.tipo === "pronto" && (
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setEtapa({ tipo: "escolher" })}>
              Ler outro PDF
            </Button>
            {etapa.plano.tipo === "endosso" && !etapa.plano.candidatosEndosso.length ? null : (
              <Button
                disabled={etapa.plano.tipo === "endosso" && !endossoId}
                onClick={() => void continuar(etapa.plano)}
              >
                <FileText />
                {etapa.plano.tipo === "endosso"
                  ? "Registrar o endosso"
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

/** Tipo do endosso: o lido pela IA; senão, pelo "tipo de operação" impresso. */
function tipoDoEndosso(d: PlanoLeitura["doc"], trocouVeiculo: boolean): string {
  if (d.endosso_tipo && (ENDOSSO_TIPOS as readonly string[]).includes(d.endosso_tipo))
    return d.endosso_tipo;
  const op = normalize(`${d.tipo_operacao ?? ""} ${d.endosso_descricao ?? ""}`);
  if (/substitu|troca/.test(op) || trocouVeiculo) return "Troca de veículo";
  if (/cancel/.test(op)) return "Cancelamento";
  if (/inclus/.test(op)) return "Inclusão";
  if (/exclus/.test(op)) return "Exclusão";
  if (/cobertura/.test(op)) return "Alteração de cobertura";
  if (/transfer/.test(op)) return "Transferência";
  return "Alteração de dados";
}

function cadastrar(cliente: boolean, veiculo: boolean): string {
  if (cliente && veiculo) return "O cliente e o veículo serão cadastrados. ";
  if (cliente) return "O cliente será cadastrado. ";
  if (veiculo) return "O veículo será cadastrado. ";
  return "";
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
  anteriorId,
  setAnteriorId,
  endossoId,
  setEndossoId,
}: {
  plano: PlanoLeitura;
  arquivo: File;
  anteriorId: string;
  setAnteriorId: (id: string) => void;
  endossoId: string;
  setEndossoId: (id: string) => void;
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
      {plano.candidatosAnterior.length > 0 && (
        <label
          className={`block rounded-md p-3 text-sm ${
            anteriorId
              ? "bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
              : "bg-muted/60"
          }`}
        >
          <span className="mb-1 block font-medium">Renovação de qual apólice?</span>
          <select
            aria-label="Apólice anterior"
            className="w-full rounded-md border bg-background px-2 py-1.5 text-sm text-foreground"
            value={anteriorId}
            onChange={(e) => setAnteriorId(e.target.value)}
          >
            <option value="">Não é renovação (seguro novo)</option>
            {plano.candidatosAnterior.map((a) => (
              <option key={a.id} value={a.id}>
                {a.seguradora} {numeroApolice(a)} · {a.ramo} · vence {dateBR(a.vencimento)}
              </option>
            ))}
          </select>
          {anteriorId && (
            <span className="mt-1 block text-xs">
              Ao salvar, essa apólice sai das renovações (fica como renovada) e a comissão, a forma
              de recebimento, o produtor e o tipo de franquia vêm dela.
            </span>
          )}
        </label>
      )}
      {plano.tipo === "endosso" && plano.candidatosEndosso.length > 0 && (
        <label className="block rounded-md bg-sky-50 p-3 text-sm text-sky-900 dark:bg-sky-950 dark:text-sky-200">
          <span className="mb-1 block font-medium">Endosso de qual apólice?</span>
          <select
            aria-label="Apólice do endosso"
            className="w-full rounded-md border bg-background px-2 py-1.5 text-sm text-foreground"
            value={endossoId}
            onChange={(e) => setEndossoId(e.target.value)}
          >
            <option value="">Escolha a apólice…</option>
            {plano.candidatosEndosso.map((a) => (
              <option key={a.id} value={a.id}>
                {get.clienteNome(a.cliente_id)} · {a.seguradora} {numeroApolice(a)} · {a.ramo} ·{" "}
                {dateBR(a.inicio)} a {dateBR(a.vencimento)}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-xs">
            {plano.doc.endosso_tipo ? `${plano.doc.endosso_tipo}. ` : ""}
            {plano.doc.endosso_descricao ?? ""} Não cria apólice nova: a ficha da apólice abre na
            aba Endossos com o endosso preenchido para você conferir e salvar.
          </span>
        </label>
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

      <p className="text-xs text-muted-foreground">
        {plano.tipo === "endosso"
          ? "A ficha da apólice abre para você registrar o endosso."
          : `${cadastrar(!cli && !!novoCli, !!v?.novo)}O formulário da apólice abre preenchido para você conferir e salvar.`}
      </p>
    </div>
  );
}
