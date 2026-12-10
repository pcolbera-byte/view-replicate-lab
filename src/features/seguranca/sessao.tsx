// Segurança da sessão: sai sozinho depois de um tempo sem uso (tempo definido pela corretora)
// e registra o aparelho para avisar de acesso novo. Fica montado dentro do app.
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { useWorkspace } from "@/components/app/workspace-context";
import { supabase } from "@/integrations/supabase/client";
import { signOut } from "@/lib/data/workspace";
import { registrarAcesso } from "./acessos.functions";
import { CHAVE_ATIVIDADE, gravar, idDoAparelho, ler } from "./sessao-util";

export function SegurancaSessao() {
  const { ws } = useWorkspace();
  const limiteMin = (ws.empresa as { sessao_inatividade_min?: number }).sessao_inatividade_min;
  const avisado = useRef(false);

  // Aparelho: registra uma vez por sessão do navegador.
  useEffect(() => {
    if (ws.offlineDesde || ler("corretix-acesso-registrado", sessionStorage) === ws.userId) return;
    gravar("corretix-acesso-registrado", ws.userId, sessionStorage);
    void registrarAcesso({ data: { dispositivo: idDoAparelho() } }).catch(() => undefined);
  }, [ws.userId, ws.offlineDesde]);

  // Inatividade
  useEffect(() => {
    if (!limiteMin || ws.offlineDesde) return;
    const limite = limiteMin * 60_000;
    const sair = async () => {
      gravar(CHAVE_ATIVIDADE, String(Date.now()));
      await signOut().catch(() => undefined);
      window.location.href = `/auth?motivo=inatividade&min=${limiteMin}`;
    };
    let cancelado = false;
    void (async () => {
      const ultima = Number(ler(CHAVE_ATIVIDADE) || 0);
      // Login feito depois da última atividade registrada: começa a contar agora.
      const { data } = await supabase.auth.getSession();
      const login = Date.parse(data.session?.user.last_sign_in_at ?? "");
      if (cancelado) return;
      // Reaberto depois de muito tempo sem login novo (ex.: computador compartilhado): sai.
      if (ultima && Date.now() - ultima > limite && !(login > ultima)) return void sair();
      gravar(CHAVE_ATIVIDADE, String(Date.now()));
    })();
    let marcado = Date.now();
    const atividade = () => {
      const agora = Date.now();
      if (agora - marcado < 15_000) return;
      marcado = agora;
      avisado.current = false;
      gravar(CHAVE_ATIVIDADE, String(agora));
    };
    const eventos = ["mousemove", "mousedown", "keydown", "scroll", "touchstart", "focus"];
    for (const e of eventos) window.addEventListener(e, atividade, { passive: true });
    const t = window.setInterval(() => {
      // A atividade é compartilhada entre as abas (localStorage).
      const parado = Date.now() - Number(ler(CHAVE_ATIVIDADE) || Date.now());
      if (parado >= limite) void sair();
      else if (parado >= limite - 60_000 && !avisado.current) {
        avisado.current = true;
        toast.warning("Você vai sair por falta de uso em 1 minuto.", {
          duration: 55_000,
          action: {
            label: "Continuar conectado",
            onClick: () => {
              marcado = 0;
              atividade();
            },
          },
        });
      }
    }, 20_000);
    return () => {
      cancelado = true;
      for (const e of eventos) window.removeEventListener(e, atividade);
      window.clearInterval(t);
    };
  }, [limiteMin, ws.offlineDesde]);

  return null;
}
