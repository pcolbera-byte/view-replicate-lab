// Dúvidas frequentes da página inicial (também vão para o Google como FAQ).
import { LEGAL } from "@/lib/legal";
import { PLANO } from "@/lib/plano";

export const FAQ = [
  [
    "O que é um sistema para corretora de seguros?",
    "É o programa onde a corretora guarda clientes, apólices, renovações, parcelas e comissões. O Corretix avisa o que vence, prepara a mensagem de WhatsApp e mostra quanto você tem a receber.",
  ],
  [
    "Serve para corretor autônomo ou só para corretora grande?",
    "Serve para os dois. O corretor autônomo usa sozinho; a corretora com equipe cadastra produtores, cada um vê a própria carteira e o administrador vê tudo.",
  ],
  [
    "Preciso cadastrar cartão para testar?",
    `Não. São ${PLANO.testeDias} dias grátis com tudo liberado. Se gostar, assine pelo site.`,
  ],
  ["Posso cancelar quando quiser?", "Pode. Sem multa: o acesso segue até o fim do mês já pago."],
  [
    "Meus dados ficam protegidos?",
    "Cada corretora só enxerga os próprios dados, com acesso por senha, verificação em duas etapas opcional e conexão criptografada.",
  ],
  [
    "O sistema lê proposta e apólice em PDF?",
    "Lê. Você envia o PDF da proposta, da apólice ou do endosso e o Corretix preenche o cadastro para você conferir. O plano inclui leituras por mês.",
  ],
  [
    "Consigo trazer minha carteira de outro sistema?",
    `Sim. Fale com a gente pelo ${LEGAL.email} que ajudamos a trazer clientes e apólices.`,
  ],
  [
    "Funciona no celular?",
    "Funciona no navegador do computador e do celular, e tem app para Android e iPhone.",
  ],
] as const;
