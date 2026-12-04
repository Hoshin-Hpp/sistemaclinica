// Revisão final do setup (etapa 10): o que está pronto, o que falta e o que é só recomendação.
// Sem dependências de servidor, para ser testado à parte.

export type ReviewFacts = {
  clinicName: string;
  hasContact: boolean;
  units: number;
  unitsWithHours: number;
  rooms: number;
  professionals: number;
  professionalsWithSchedule: number;
  professionalsWithFace: number;
  services: number;
  servicesWithoutProfessional: string[];
  /** Profissionais ativos sem regra padrão de comissão. */
  professionalsWithoutCommission: number;
  whatsappConnected: boolean;
  templatesApproved: number;
  acceptedMethods: number;
  hasPixKey: boolean;
  providerStatus: string | null;
  clients: number;
  unlinkedDocuments: number;
};

export type ReviewItem = {
  step: number;
  href: string;
  label: string;
  /** ok: pronto; missing: obrigatório e falta; warn: recomendado, não impede. */
  status: "ok" | "missing" | "warn";
  detail: string;
};

const list = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(", ")} e mais ${names.length - 3}` : names.join(", "));
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function reviewItems(f: ReviewFacts): ReviewItem[] {
  const items: ReviewItem[] = [];
  const add = (step: number, href: string, label: string, status: ReviewItem["status"], detail: string) => items.push({ step, href, label, status, detail });

  add(1, "/setup/dados", "Dados da clínica", f.clinicName && f.hasContact ? "ok" : "missing", f.hasContact ? f.clinicName : "Falta um telefone ou WhatsApp da clínica.");
  add(
    2,
    "/setup/unidades",
    "Horário de funcionamento",
    f.unitsWithHours > 0 ? (f.unitsWithHours < f.units ? "warn" : "ok") : "missing",
    f.unitsWithHours === 0
      ? "Nenhuma unidade tem horário. A agenda usa esse horário para oferecer vagas."
      : f.unitsWithHours < f.units
        ? `${f.units - f.unitsWithHours} de ${f.units} unidades sem horário.`
        : plural(f.units, "unidade com horário", "unidades com horário"),
  );
  add(3, "/setup/salas", "Salas", f.rooms ? "ok" : "missing", f.rooms ? plural(f.rooms, "sala", "salas") : "Cadastre pelo menos uma sala.");
  add(
    4,
    "/setup/profissionais",
    "Profissionais",
    f.professionals ? "ok" : "missing",
    f.professionals ? plural(f.professionals, "profissional ativo", "profissionais ativos") : "Cadastre pelo menos um profissional.",
  );
  if (f.professionals && f.professionalsWithSchedule < f.professionals) {
    add(4, "/setup/profissionais", "Jornada dos profissionais", "warn", `${f.professionals - f.professionalsWithSchedule} sem jornada semanal: não aparecem com horários livres na agenda.`);
  }
  if (f.professionals && f.professionalsWithFace < f.professionals) {
    add(4, "/ponto/cadastro", "Cadastro facial do ponto", "warn", `${f.professionals - f.professionalsWithFace} sem cadastro facial: só batem ponto depois de cadastrar o rosto.`);
  }
  add(5, "/setup/servicos", "Serviços", f.services ? "ok" : "missing", f.services ? plural(f.services, "serviço ativo", "serviços ativos") : "Cadastre pelo menos um serviço.");
  if (f.servicesWithoutProfessional.length) {
    add(5, "/setup/servicos", "Quem faz cada serviço", "warn", `Sem profissional escolhido: ${list(f.servicesWithoutProfessional)}. Escolha quem faz para esses serviços aparecerem na agenda.`);
  }
  add(
    6,
    "/setup/comissoes",
    "Comissões",
    f.professionalsWithoutCommission ? "warn" : "ok",
    f.professionalsWithoutCommission
      ? `${plural(f.professionalsWithoutCommission, "profissional sem regra", "profissionais sem regra")} de comissão: nada será calculado para quem não tem regra.`
      : "Todos os profissionais com regra de comissão",
  );
  add(
    7,
    "/setup/whatsapp",
    "WhatsApp",
    f.whatsappConnected ? "ok" : "warn",
    f.whatsappConnected
      ? f.templatesApproved
        ? `Conectado, ${plural(f.templatesApproved, "modelo aprovado", "modelos aprovados")}`
        : "Conectado, modelos de mensagem ainda sem aprovação da Meta"
      : "Não conectado: confirmações e lembretes não serão enviados.",
  );
  add(
    8,
    "/setup/pagamentos",
    "Pagamentos",
    f.acceptedMethods ? (f.providerStatus === "ERROR" ? "warn" : "ok") : "warn",
    !f.acceptedMethods
      ? "Formas de pagamento não configuradas."
      : f.providerStatus === "ERROR"
        ? "O provedor de pagamentos não conectou no último teste."
        : `${plural(f.acceptedMethods, "forma aceita", "formas aceitas")}${f.hasPixKey ? ", com chave Pix" : ", sem chave Pix"}`,
  );
  add(
    9,
    "/setup/migracao",
    "Migração de dados",
    f.unlinkedDocuments ? "warn" : "ok",
    f.unlinkedDocuments
      ? `${plural(f.unlinkedDocuments, "ficha sem cliente", "fichas sem cliente")}.`
      : f.clients
        ? plural(f.clients, "cliente cadastrado", "clientes cadastrados")
        : "Nada importado (opcional)",
  );
  return items;
}

/** O mínimo para liberar a agenda: nenhum item obrigatório faltando. */
export function canComplete(items: ReviewItem[]) {
  return items.every((i) => i.status !== "missing");
}
