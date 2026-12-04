# Sistema Clínica

Sistema web de gestão para clínicas de estética: agenda, clientes, profissionais, salas, pagamentos,
compras, ponto, premiações, indicadores e integração com WhatsApp. Funciona no notebook, tablet e celular.

A proposta completa (escopo, requisitos e roadmap) fica com o responsável pelo projeto.

## Situação atual

### Fase 1 (em andamento): setup da clínica (10 etapas) e ponto facial

- Etapa 1: dados da clínica, com busca automática no site (dados estruturados, metatags, links e texto),
  mostrando a origem de cada campo para revisão. Validação de CNPJ, CEP e UF.
- Etapa 2: unidades, horário de funcionamento por dia (importado do site quando houver) e feriados.
- Etapa 3: salas com metragem, atendimentos simultâneos, equipamentos com quantidade, fotos (links) e tour virtual.
- Etapa 4: profissionais com foto (reduzida no navegador), especialidades, registro de classe, CPF validado e
  jornada semanal com almoço. Convite por link (WhatsApp, e-mail ou copiar), válido por 7 dias e de uso único,
  com aceite do termo de biometria facial (LGPD).
- Etapa 5: serviços (duração, preparo da sala, preço, profissionais com preço próprio, salas e equipamentos)
  e pacotes de sessões com validade, com sugestões vindas do site.
- Etapa 6: comissões por profissional (percentual, valor fixo, misto ou sem comissão), com exceções por serviço,
  opção de descontar o custo dos insumos e simulação do valor por atendimento.
- Etapa 7: WhatsApp Business pela API oficial da Meta. Passo a passo para criar a conta, conexão com teste na hora
  (token e chave secreta guardados com AES-256-GCM, chave em `DATA_KEY`), envio dos 3 modelos padrão para aprovação
  e webhook em `/api/whatsapp/webhook` que confere a assinatura da Meta e grava as mensagens recebidas.
  Pode ser deixada para depois: a agenda funciona sem WhatsApp.
- Etapa 8: pagamentos. Formas aceitas no caixa, parcelamento, chave Pix validada com Pix copia e cola e QR Code
  de teste (BR Code do Banco Central), provedor Asaas ou Mercado Pago com teste da chave na hora (ambiente de
  testes ou produção) e regras do sinal (percentual ou fixo, prazo de retenção e reserva do pedido do WhatsApp).
- Etapa 9: migração de dados, opcional. Planilhas de clientes, serviços e profissionais em .xlsx ou .csv
  (CSV do Excel com ponto e vírgula e acentos em Windows-1252), com modelo para baixar, ligação de cada coluna ao
  campo (as conhecidas já vêm marcadas) e relatório das linhas com erro. Reenviar a planilha atualiza, sem duplicar
  (clientes pelo CPF, telefone ou e-mail; serviços pelo nome). As linhas ficam guardadas só até a importação rodar.
  Fichas em Word (.docx) têm o texto extraído (`mammoth`) e são ligadas ao cliente pelo CPF escrito na ficha ou
  pelo nome no arquivo; as que sobram são ligadas à mão pela busca de clientes.
- Etapa 10: revisão final com a situação de cada etapa. Obrigatório para concluir: dados com telefone ou
  WhatsApp, horário de funcionamento, uma sala, um profissional e um serviço. O resto (jornada, cadastro facial,
  quem faz cada serviço, comissões, WhatsApp, pagamentos, fichas sem cliente) aparece como recomendação, com link
  para resolver. Concluir grava a data e libera a área da agenda.
- Agenda (`/agenda`), liberada quando o setup é concluído:
  - Visão por dia (uma coluna por profissional, com almoço, folga e bloqueios), semana e mês, com filtros por
    profissional, sala e serviço. O profissional vê só a própria agenda.
  - Novo agendamento com busca ou cadastro rápido do cliente e horários livres calculados a partir do horário da
    clínica, feriados, jornada com almoço, bloqueios, capacidade da sala, equipamento e preparo da sala. Encaixe em
    horário digitado passa pela mesma conferência, e a reserva é gravada numa transação travada por clínica.
  - Status: solicitado, confirmado, cliente chegou, em atendimento, concluído, faltou e cancelado (com motivo),
    com histórico de quem mudou. Profissional só marca chegada, início e fim.
  - Bloqueios de agenda por profissional (férias, curso) ou sala (manutenção), avisando agendamentos já marcados.
  - Remarcar pela tela do agendamento ou arrastando o cartão na agenda do dia (computador), com a mesma
    conferência de conflitos. O cliente é avisado pelo modelo de confirmação do WhatsApp; sem WhatsApp conectado
    ou sem modelo aprovado, a tela oferece um link `wa.me` com o texto pronto.
  - Lista de espera (`/agenda/espera`) por serviço, profissional, período e turno. Quando um horário vaga
    (cancelamento, falta ou remarcação), a agenda mostra quem da fila cabe nele e, com o modelo
    `horario_disponivel` aprovado, avisa o primeiro pelo WhatsApp. Agendar a partir da fila dá baixa na entrada.
  - Registro do atendimento (procedimento, produtos usados e observações), só para perfis com dados sensíveis;
    o profissional registra os próprios atendimentos. A página do cliente mostra o histórico de atendimentos.
- Caixa (`/caixa`), para recepção, gerência, financeiro e dono:
  - Cada pessoa abre o próprio caixa do dia com o troco inicial, registra sangrias e suprimentos e fecha contando
    a gaveta. O sistema mostra o dinheiro esperado e exige explicação quando a contagem não bate.
  - Recebimento pelo atendimento (a lista "A receber hoje" mostra quem já chegou, e a tela do agendamento tem
    o atalho) ou avulso. Dinheiro com troco, Pix, débito e crédito parcelado, dividindo entre formas, com desconto
    em valor ou percentual. Só as formas e parcelas ativadas no setup aparecem.
  - Recibo numerado em PDF e envio pelo WhatsApp com o modelo `recibo_atendimento` (sem WhatsApp conectado,
    abre o WhatsApp do aparelho com o texto pronto). Cancelar pede motivo e só vale enquanto o caixa está aberto.
    O recibo não substitui nota fiscal.
  - Pix com baixa automática pelo Asaas ou Mercado Pago: no recebimento, "Gerar QR Code Pix" mostra QR Code e Pix
    copia e cola (com envio pelo WhatsApp do aparelho). A tela consulta o provedor a cada 5 segundos e abre o recibo
    quando o Pix cai; o aviso do provedor (`/api/pagamentos/webhook/asaas` ou `/mercadopago`, endereço mostrado em
    Setup > Pagamentos) dá baixa mesmo com a tela fechada. O aviso nunca é confiado: a cobrança é sempre consultada
    no provedor antes da baixa. O Asaas exige CPF do cliente; o Mercado Pago, um e-mail (do cliente ou da clínica).
  - Sinal (regra do setup): na tela do agendamento, "Gerar Pix do sinal" ou "Receber sinal no caixa". Sinal pago
    confirma o agendamento solicitado e é descontado ao receber o atendimento. Cancelado com a antecedência mínima,
    o sinal pode ser devolvido (pelo provedor ou registrando a devolução feita à mão); com menos tempo ou falta, fica retido.
  - Pacotes: vendidos pela página do cliente (vai ao caixa). O cliente vê o saldo por serviço e a validade. No novo
    agendamento, a sessão pode sair do pacote (sem custo, conferindo saldo e validade) e repetir toda semana ou a cada
    2, 3 ou 4 semanas, até 12 sessões; datas sem horário livre são puladas e listadas.
- WhatsApp:
  - Lembrete 24 h antes com o modelo `lembrete_agendamento` (botões Confirmar, Remarcar e Cancelar), enviado pela rotina
    de hora em hora `/api/cron/lembretes` (agendada no GitHub Actions em `.github/workflows/rotinas.yml`, protegida por `CRON_SECRET`; o repositório precisa dos segredos `APP_URL` e `CRON_SECRET`). Confirmar
    confirma o agendamento, Cancelar cancela, Remarcar avisa a recepção; o cliente recebe uma resposta automática.
  - Lembretes (`/agenda/lembretes`): hoje, amanhã e depois, com quem já recebeu e o que respondeu. Sem WhatsApp
    conectado ou com o modelo em análise, abre o WhatsApp do aparelho com o texto pronto e marca como enviado.
  - Conversas (`/conversas`): mensagens recebidas por cliente, com não lidas, ligação com o cadastro e os próximos
    horários, e resposta escrita pela recepção dentro da janela de 24 h da Meta.
  - Robô de agendamento (liga e desliga em Conversas, pela gestão): responde quem escreve com menu, serviços, dias
    e horários livres (listas e botões do WhatsApp), cadastra o cliente novo pelo nome e reserva com origem WhatsApp.
    Com sinal no setup, a reserva fica solicitada e o robô manda o Pix copia e cola (com provedor) ou passa para a
    recepção; sem pagamento no prazo de "segura o horário", a rotina `/api/cron/sinais` (a cada 15 min) cancela e
    libera o horário. "Falar com a recepção", ou uma resposta da recepção, deixa o robô quieto por 12 h na conversa.
- Fotos de antes e depois: na tela do agendamento, a partir da chegada do cliente, quem tem acesso a dados sensíveis
  envia fotos (até 10 por vez, JPEG, PNG ou WebP, conferidas pelo conteúdo) marcando antes ou depois, com legenda e a
  confirmação de que o cliente autorizou. O navegador reduz a foto (até 2000 px) antes de enviar. A página do cliente
  junta as fotos por atendimento; o profissional vê só as dos próprios atendimentos. Os arquivos ficam num bucket
  privado compatível com S3 (Cloudflare R2 recomendado, ou Amazon S3, variáveis `STORAGE_*` no `.env.example`) e
  cada foto abre por um link assinado de 5 minutos. Envio e exclusão vão para a auditoria.
- Clientes (`/clientes`): busca por nome, CPF, telefone, e-mail e texto das fichas, e página do cliente com as
  fichas. Fichas e a busca no texto delas só aparecem para perfis com acesso a dados sensíveis; cada download vai
  para a auditoria. Cadastro e edição manual de clientes chegam com o módulo de clientes.
- Ponto com reconhecimento facial feito no próprio aparelho (`@vladmandic/face-api`): só a assinatura numérica
  do rosto vai ao servidor, nunca a foto. Prova de vida pedindo para virar o rosto para um lado sorteado.
  - Recepção (`/ponto`): tablet identifica quem é e registra entrada, almoço, volta e saída.
  - Celular do profissional (`/meu-ponto`): confere com o próprio cadastro e grava a localização;
    o profissional pode excluir o cadastro facial e revogar o consentimento.
  - Gestão: cadastro facial presencial (`/ponto/cadastro`) e espelho semanal com saldo de horas e
    lançamento manual com motivo (`/ponto/espelho`).
  - Os modelos faciais são copiados de `node_modules` para `public/models/face` no `npm install`.
- A busca no site recusa endereços internos da rede (proteção contra SSRF), limita tempo, tamanho e redirecionamentos.

### Fase 0 (concluída): fundação

- Cadastro de nova clínica com o primeiro usuário como dono.
- Login e logout com sessão em cookie seguro (JWT assinado, `httpOnly`).
- Perfis de acesso: dono, gerente, recepção, profissional e financeiro (`src/lib/permissions.ts`).
- Banco preparado para várias clínicas: todo dado de negócio carrega `clinicId`.
- Tela de equipe: cadastrar pessoas, escolher perfil, desativar e reativar acesso.
- Log de auditoria de logins e alterações de equipe (LGPD).
- Painel com o andamento das 10 etapas do setup da clínica.
- Layout responsivo: menu lateral no notebook, gaveta no celular e tablet.

## Tecnologia

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, PostgreSQL com Prisma 7, Zod, Vitest.

## Publicação (Google Cloud Run)

- O `Dockerfile` gera o contêiner: ao iniciar, aplica as migrações pendentes (`prisma migrate deploy`, pela conexão
  direta `DATABASE_URL_UNPOOLED` quando houver) e sobe o servidor na porta 8080.
- Cloud Run em `southamerica-east1`, com implantação contínua a partir da branch `main` (Cloud Build com o Dockerfile),
  acesso público, mínimo de 0 instâncias e 1 GiB de memória.
- Banco no Neon (região São Paulo): `DATABASE_URL` com a conexão em pool e `DATABASE_URL_UNPOOLED` com a direta.
- Variáveis no serviço: `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `SESSION_SECRET`, `DATA_KEY`, `APP_URL`, `CRON_SECRET`
  e `STORAGE_*`.
- Rotinas agendadas pelo GitHub Actions (`.github/workflows/rotinas.yml`), com os segredos `APP_URL` e `CRON_SECRET`
  no repositório.

## Como rodar localmente

Requisitos: Node.js 22 e PostgreSQL 16.

```bash
npm install
cp .env.example .env          # preencha DATABASE_URL e SESSION_SECRET
npm run db:migrate            # cria as tabelas
npm run db:seed               # opcional: clínica de demonstração
npm run dev                   # http://localhost:3000
```

Usuários de demonstração (senha `Demo1234`): `dono@demo.clinica`, `gerente@demo.clinica`,
`recepcao@demo.clinica`, `profissional@demo.clinica`, `financeiro@demo.clinica`.

## Comandos

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Servidor de desenvolvimento |
| `npm run build` | Build de produção |
| `npm test` | Testes unitários |
| `npm run typecheck` | Checagem de tipos |
| `npm run lint` | Lint |

## Estrutura

```
prisma/schema.prisma        Modelo de dados
src/app/(auth)/             Login e cadastro
src/app/(app)/              Área logada (painel, equipe)
src/lib/dal.ts              Acesso a dados: confere sessão e perfil em toda leitura
src/lib/permissions.ts      Perfis e permissões
src/lib/session.ts          Sessão em cookie
src/proxy.ts                Redirecionamento rápido de quem não está logado
```
