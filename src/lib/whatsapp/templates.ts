// Modelos de mensagem padrão enviados para aprovação da Meta no setup (etapa 7).
// Fora da janela de 24 h aberta pelo cliente, só modelos aprovados podem ser enviados.

export type TemplateDef = {
  name: string;
  label: string;
  category: "UTILITY" | "MARKETING";
  body: string;
  example: string[];
  buttons?: string[];
};

export const STANDARD_TEMPLATES: TemplateDef[] = [
  {
    name: "confirmacao_agendamento",
    label: "Confirmação de agendamento",
    category: "UTILITY",
    body: "Olá, {{1}}! Seu horário de {{2}} na {{3}} está confirmado para {{4}}. Se precisar remarcar, é só responder esta mensagem.",
    example: ["Ana", "limpeza de pele", "Clínica Bella Pele", "terça, 02/12 às 14h"],
  },
  {
    name: "lembrete_agendamento",
    label: "Lembrete 24 h antes",
    category: "UTILITY",
    body: "Olá, {{1}}! Lembrete: amanhã, {{2}}, você tem {{3}} na {{4}}. Podemos confirmar sua presença?",
    example: ["Ana", "02/12 às 14h", "limpeza de pele", "Clínica Bella Pele"],
    buttons: ["Confirmar", "Remarcar", "Cancelar"],
  },
  {
    name: "recibo_atendimento",
    label: "Recibo do atendimento",
    category: "UTILITY",
    body: "Olá, {{1}}! Recebemos {{2}} referente a {{3}} em {{4}}. Obrigado pela preferência!",
    example: ["Ana", "R$ 150,00", "limpeza de pele", "02/12/2026"],
  },
];

/** Corpo da chamada de criação de modelo na API da Meta. */
export function templatePayload(t: TemplateDef, language = "pt_BR") {
  return {
    name: t.name,
    language,
    category: t.category,
    components: [
      { type: "BODY", text: t.body, example: { body_text: [t.example] } },
      ...(t.buttons ? [{ type: "BUTTONS", buttons: t.buttons.map((text) => ({ type: "QUICK_REPLY", text })) }] : []),
    ],
  };
}

export const TEMPLATE_STATUS_LABELS: Record<string, string> = {
  NOT_SUBMITTED: "Não enviado",
  PENDING: "Em análise na Meta",
  APPROVED: "Aprovado",
  REJECTED: "Recusado",
  PAUSED: "Pausado pela Meta",
  DISABLED: "Desativado pela Meta",
};
