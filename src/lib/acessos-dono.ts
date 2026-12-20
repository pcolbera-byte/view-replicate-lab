// Texto das ações do dono da plataforma, no registro de acessos (que não pode ser apagado).

export function descreverAcessoDono(acao: string, detalhes: unknown): string {
  let d: Record<string, unknown> = {};
  try {
    d = (typeof detalhes === "string" ? JSON.parse(detalhes) : detalhes) ?? {};
  } catch {
    d = {};
  }
  switch (acao) {
    case "ver_painel":
      return "Consultou a lista de corretoras (nome, assinatura e totais, sem dados de clientes)";
    case "exportar_lista":
      return "Exportou a lista de corretoras (sem dados de clientes)";
    case "assinatura_estender":
      return `Estendeu o período de teste em ${Number(d["dias"] ?? 0)} dias`;
    case "assinatura_isentar":
      return "Isentou a assinatura";
    case "assinatura_remover_isencao":
      return "Removeu a isenção da assinatura";
    case "excluir_corretora":
      return `Excluiu a conta da corretora ${String(d["nome"] ?? "")} (${Number(d["usuarios"] ?? 0)} usuário(s))`;
    case "excluir_cadastro":
      return `Excluiu o cadastro sem corretora ${String(d["email"] ?? "")}`;
    case "limite_ia":
      return d["limite"] === null || d["limite"] === undefined
        ? "Voltou o limite de leituras de PDF com IA para o padrão"
        : `Definiu o limite de leituras de PDF com IA em ${Number(d["limite"])} por mês`;
    case "remover_2fa":
      return "Removeu a verificação em duas etapas de um usuário (a pedido da corretora)";
    default:
      return acao;
  }
}
