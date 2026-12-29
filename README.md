# Peixoto Tax Intelligence

Fundação do sistema de inteligência fiscal da Peixoto: autenticação, empresas, usuários, permissões, integrações e trilha de auditoria. Consulte [a documentação da fundação](docs/fase-1-fundacao.md) para conhecer o escopo implementado.

A branch P1 adiciona a [base documental fiscal](docs/fase-2-base-fiscal.md): cadastros, importação de NF-e recebidas e [emitidas](docs/nfe-emitidas.md) e [conferência de tributos declarados](docs/nfe-evidencia-simples.md). Não equivale a apuração fiscal oficial.

## Desenvolvimento

Use Node.js 22.22.2 ou 24.15+ e npm 11.21.3.

```sh
npm ci
npm run dev
```

Para validar alterações sem acessar dados de produção:

```sh
node scripts/check-public-env.mjs
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
node scripts/check-drizzle-tooling.mjs
npm audit --audit-level=moderate
npm audit --omit=dev --audit-level=low
```

Os testes SQL e de concorrência são executados pelo CI em PostgreSQL 16 descartável. Veja o [runbook de segurança](docs/security-hardening-runbook.md) para a ordem das migrations e os critérios de homologação. Nunca conecte o executor de testes a um banco hospedado ou reutilizado.

O arquivo `.env` contém somente configuração pública do cliente; mantenha segredos exclusivamente no ambiente do servidor. Alterações em branches de segurança são revisadas por pull request, sem publicação automática pelo CI deste repositório.
