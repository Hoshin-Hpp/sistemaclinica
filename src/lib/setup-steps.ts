// As 10 etapas do assistente de setup (seção "Setup de nova clínica" da proposta).
export const SETUP_STEPS = [
  { n: 1, href: "/setup/dados", title: "Dados da clínica", detail: "Captura pelo site ou preenchimento manual" },
  { n: 2, href: "/setup/unidades", title: "Unidades e funcionamento", detail: "Unidades, horários, feriados" },
  { n: 3, href: "/setup/salas", title: "Salas", detail: "Metragem, equipamentos, fotos e tour virtual" },
  { n: 4, href: "/setup/profissionais", title: "Profissionais", detail: "Convites, perfil, jornada e cadastro facial" },
  { n: 5, href: "/setup/servicos", title: "Serviços e pacotes", detail: "Duração, preço, sala e equipamento" },
  { n: 6, href: "/setup/comissoes", title: "Comissões", detail: "Percentual, fixo ou misto" },
  { n: 7, href: "/setup/whatsapp", title: "WhatsApp", detail: "Conexão com a conta Business verificada" },
  { n: 8, href: "/setup/pagamentos", title: "Pagamentos", detail: "Provedor, chave Pix e sinal" },
  { n: 9, href: "/setup/migracao", title: "Migração de dados", detail: "Planilhas Excel e documentos Word" },
  { n: 10, href: "/setup/revisao", title: "Revisão final", detail: "Libera a agenda" },
] as const;
