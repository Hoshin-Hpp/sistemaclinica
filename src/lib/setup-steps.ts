// As 10 etapas do assistente de setup (seção "Setup de nova clínica" da proposta).
export const SETUP_STEPS = [
  { n: 1, title: "Dados da clínica", detail: "Captura pelo site ou preenchimento manual" },
  { n: 2, title: "Unidades e funcionamento", detail: "Unidades, horários, feriados" },
  { n: 3, title: "Salas", detail: "Metragem, equipamentos, fotos e tour virtual" },
  { n: 4, title: "Profissionais", detail: "Convites, perfil, jornada e cadastro facial" },
  { n: 5, title: "Serviços e pacotes", detail: "Duração, preço, sala e equipamento" },
  { n: 6, title: "Comissões", detail: "Percentual, fixo ou misto" },
  { n: 7, title: "WhatsApp", detail: "Conexão com a conta Business verificada" },
  { n: 8, title: "Pagamentos", detail: "Provedor, chave Pix e sinal" },
  { n: 9, title: "Migração de dados", detail: "Planilhas Excel e documentos Word" },
  { n: 10, title: "Revisão final", detail: "Libera a agenda" },
] as const;
