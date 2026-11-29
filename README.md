# Sistema Clínica

Sistema web de gestão para clínicas de estética: agenda, clientes, profissionais, salas, pagamentos,
compras, ponto, premiações, indicadores e integração com WhatsApp. Funciona no notebook, tablet e celular.

A proposta completa (escopo, requisitos e roadmap) fica com o responsável pelo projeto.

## Situação atual

### Fase 1 (em andamento): setup da clínica, etapas 1 a 4

- Etapa 1: dados da clínica, com busca automática no site (dados estruturados, metatags, links e texto),
  mostrando a origem de cada campo para revisão. Validação de CNPJ, CEP e UF.
- Etapa 2: unidades, horário de funcionamento por dia (importado do site quando houver) e feriados.
- Etapa 3: salas com metragem, atendimentos simultâneos, equipamentos com quantidade, fotos (links) e tour virtual.
- Etapa 4: profissionais com foto (reduzida no navegador), especialidades, registro de classe, CPF validado e
  jornada semanal com almoço. Convite por link (WhatsApp, e-mail ou copiar), válido por 7 dias e de uso único,
  com aceite do termo de biometria facial (LGPD). A captura facial do ponto vem numa próxima entrega.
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
