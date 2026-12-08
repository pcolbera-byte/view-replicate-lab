// Envio do Corretix para o Mais Corret (backup no sistema antigo). Só para o dono da plataforma.
import { useRef, useState } from "react";
import { AlertTriangle, Download, FileUp, LoaderCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/components/app/workspace-context";
import { Card, CardHeader } from "@/components/shared/ui";
import { baixar } from "@/lib/backup/backup";
import { impostoComissao } from "@/lib/domain";
import { todayISO } from "@/lib/format";
import { gerarExecutor } from "./executor";
import { lerBancoMais } from "./ler";
import { planejarEnvio, type Pacote } from "./planejar";

type Etapa =
  | { tipo: "inicio" }
  | { tipo: "lendo"; arquivo: string }
  | { tipo: "pronto"; arquivo: string; pacote: Pacote }
  | { tipo: "erro"; mensagem: string };

export function ExportarMaisSection() {
  const { ws } = useWorkspace();
  const input = useRef<HTMLInputElement>(null);
  const [etapa, setEtapa] = useState<Etapa>({ tipo: "inicio" });
  const [verTudo, setVerTudo] = useState(false);

  async function escolher(file: File | undefined) {
    if (!file) return;
    setEtapa({ tipo: "lendo", arquivo: file.name });
    try {
      const banco = await lerBancoMais(file);
      const pacote = planejarEnvio(
        banco,
        {
          empresaId: ws.empresa.id,
          empresaNome: ws.empresa.nome,
          impostoComissao: impostoComissao(ws.empresa),
          clientes: ws.clientes,
          veiculos: ws.veiculos,
          apolices: ws.apolices,
          parcelas: ws.parcelas,
          comissoes: ws.comissoes,
          produtores: ws.produtores,
        },
        new Date(),
        file.name,
      );
      setEtapa({ tipo: "pronto", arquivo: file.name, pacote });
    } catch (e) {
      setEtapa({
        tipo: "erro",
        mensagem: e instanceof Error ? e.message : "Não foi possível ler o arquivo.",
      });
    } finally {
      if (input.current) input.current.value = "";
    }
  }

  function baixarEnvio(p: Pacote) {
    baixar(
      new Blob([gerarExecutor(p)], { type: "application/octet-stream" }),
      `corretix-para-mais-${todayISO()}.cmd`,
    );
  }

  const pacote = etapa.tipo === "pronto" ? etapa.pacote : null;
  const resumo = pacote ? Object.entries(pacote.resumo) : [];
  return (
    <Card className="mt-5" data-testid="exportar-mais">
      <CardHeader
        title="Enviar para o Mais Corret"
        subtitle="Cópia de segurança no sistema antigo: leva para o Mais Corret os clientes, apólices, renovações, parcelas e comissões cadastrados aqui. Nada é apagado no Mais. Visível só para você."
      />
      <div className="space-y-4 p-4 lg:p-5">
        <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
          <li>
            Escolha o banco <strong>atual</strong> do Mais Corret (o arquivo .mdb que o programa
            usa, ou uma cópia feita agora).
          </li>
          <li>Confira o resumo e baixe o arquivo de envio (.cmd).</li>
          <li>
            No computador do Mais Corret, feche o programa e dê dois cliques no arquivo. Se o
            Windows avisar &quot;O Windows protegeu o computador&quot;, clique em{" "}
            <em>Mais informações → Executar assim mesmo</em>.
          </li>
          <li>
            Ele faz uma cópia do banco antes de gravar e grava tudo de uma vez: se algo der errado,
            nada é alterado.
          </li>
        </ol>
        <input
          ref={input}
          type="file"
          accept=".mdb"
          className="hidden"
          onChange={(e) => void escolher(e.target.files?.[0])}
          data-testid="exportar-mais-arquivo"
        />
        {etapa.tipo === "lendo" ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle className="animate-spin" size={16} /> Comparando com {etapa.arquivo}…
          </p>
        ) : (
          <Button variant={pacote ? "outline" : "default"} onClick={() => input.current?.click()}>
            {pacote ? <RefreshCw /> : <FileUp />}
            {pacote ? "Escolher outro banco" : "Escolher o banco do Mais Corret (.mdb)"}
          </Button>
        )}
        {etapa.tipo === "erro" && (
          <p className="flex items-center gap-2 text-sm text-destructive">
            <AlertTriangle size={16} /> {etapa.mensagem}
          </p>
        )}
        {etapa.tipo === "pronto" && pacote && (
          <div
            className="space-y-3 rounded-lg border bg-muted/30 p-4"
            data-testid="exportar-mais-resumo"
          >
            <p className="text-sm">
              Comparado com <strong>{etapa.arquivo}</strong>:{" "}
              {pacote.ops.length
                ? `${pacote.ops.length} alteração(ões) para gravar no Mais Corret.`
                : "o Mais Corret já está em dia com o Corretix."}
            </p>
            {resumo.length > 0 && (
              <ul className="grid grid-cols-1 gap-1 text-sm sm:grid-cols-2">
                {resumo.map(([k, n]) => (
                  <li
                    key={k}
                    className="flex justify-between gap-3 rounded bg-background px-3 py-1.5"
                  >
                    <span className="first-letter:uppercase">{k}</span>
                    <strong className="tabular-nums">{n}</strong>
                  </li>
                ))}
              </ul>
            )}
            {pacote.avisos.map((a) => (
              <p key={a} className="flex gap-2 text-sm text-amber-700 dark:text-amber-300">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" /> {a}
              </p>
            ))}
            {pacote.ops.length > 0 && (
              <>
                <details
                  className="text-xs text-muted-foreground"
                  onToggle={(e) => setVerTudo((e.target as HTMLDetailsElement).open)}
                >
                  <summary className="cursor-pointer">Ver a lista de alterações</summary>
                  {verTudo && (
                    <ul className="mt-2 max-h-64 space-y-0.5 overflow-auto">
                      {pacote.ops.slice(0, 500).map((o, i) => (
                        <li key={i}>
                          {o.op === "insert" ? "Incluir" : "Atualizar"} · {o.descricao}
                        </li>
                      ))}
                      {pacote.ops.length > 500 && <li>… e mais {pacote.ops.length - 500}.</li>}
                    </ul>
                  )}
                </details>
                <Button onClick={() => baixarEnvio(pacote)} data-testid="exportar-mais-baixar">
                  <Download /> Baixar arquivo de envio (.cmd)
                </Button>
              </>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
