// Botão dentro do formulário de endosso: lê o PDF (endosso ou proposta de endosso) e preenche
// os campos, que continuam editáveis.
import { useRef, useState } from "react";
import { LoaderCircle, Sparkles } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useWorkspace } from "@/components/app/workspace-context";
import type { Apolice } from "@/lib/data/types";
import { lerDocumentoSeguro } from "./leitura.functions";
import { endossoDoPdf } from "./endosso-do-pdf";
import type { EndossoPendente } from "./endosso-pendente";

export function PreencherEndossoPdf({
  a,
  onLido,
}: {
  a: Apolice;
  onLido: (e: EndossoPendente, avisos: string[]) => void;
}) {
  const { ws } = useWorkspace();
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [lendo, setLendo] = useState("");
  const [erro, setErro] = useState("");

  async function ler(arquivo: File) {
    setErro("");
    try {
      setLendo("Abrindo o PDF…");
      const { prepararPdf } = await import("./pdf");
      const pedido = await prepararPdf(arquivo);
      setLendo("Lendo com IA…");
      const doc = await lerDocumentoSeguro({
        data: { arquivo: pedido.arquivo, texto: pedido.texto, imagens: pedido.imagens },
      });
      const avisos = [...(doc.avisos ?? [])];
      const num = (v: unknown) =>
        String(v ?? "")
          .replace(/\D/g, "")
          .replace(/^0+/, "");
      const nPdf = num(doc.numero_apolice);
      const nApo = num(a.numero);
      if (nPdf.length >= 6 && nApo.length >= 6 && !nApo.endsWith(nPdf) && !nPdf.endsWith(nApo))
        avisos.push(`O PDF é da apólice ${doc.numero_apolice}, não desta. Confira.`);
      onLido(endossoDoPdf(doc, a, ws.veiculos), avisos);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível ler o PDF.");
    } finally {
      setLendo("");
      void qc.invalidateQueries({ queryKey: ["uso-leituras-ia"] });
    }
  }

  return (
    <div className="col-span-full rounded-md border border-dashed bg-muted/40 p-3 text-xs">
      <button
        type="button"
        disabled={!!lendo}
        onClick={() => input.current?.click()}
        className="inline-flex items-center gap-1.5 font-semibold text-primary disabled:opacity-60"
      >
        {lendo ? <LoaderCircle className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
        {lendo || "Preencher pelo PDF do endosso (IA)"}
      </button>
      <span className="mt-0.5 block text-muted-foreground">
        Escolha o PDF do endosso ou da proposta de endosso: os campos abaixo são preenchidos e você
        pode editar tudo antes de registrar.
      </span>
      {erro && <span className="mt-1 block font-medium text-destructive">{erro}</span>}
      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        aria-label="PDF do endosso"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void ler(f);
        }}
      />
    </div>
  );
}
