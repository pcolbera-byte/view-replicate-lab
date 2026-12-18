// Botão "Importar do PDF" no rodapé do formulário de endosso: lê o PDF (endosso ou proposta de
// endosso) e preenche os campos do formulário, sem mudar o formulário.
import { useRef, useState } from "react";
import { LoaderCircle, Sparkles } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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

  async function ler(arquivo: File) {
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
      toast.success("Campos preenchidos com os dados do PDF. Confira antes de registrar.");
      for (const x of avisos) toast.warning(x, { duration: 10000 });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível ler o PDF.");
    } finally {
      setLendo("");
      void qc.invalidateQueries({ queryKey: ["uso-leituras-ia"] });
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        disabled={!!lendo}
        onClick={() => input.current?.click()}
        title="Lê o PDF do endosso ou da proposta de endosso e preenche os campos"
      >
        {lendo ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
        {lendo || "Importar do PDF"}
      </Button>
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
    </>
  );
}
