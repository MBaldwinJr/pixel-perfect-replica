# P1 — Identidade de mercadoria e comparação documental por SKU

A escolha fiscal/comercial exige selecionar a mesma mercadoria entre fornecedores. O código do emitente no XML não é universal; NCM ou descrição isolada não prova equivalência.

## Fluxo

1. Produtos → Posição histórica → selecionar a posição e localizar o SKU AGNE.
2. Consultar XMLs pelo CNPJ do fornecedor, código externo, CFOP e intervalo posterior à posição. Confirmar a equivalência preliminar da mercadoria e unidade. O sistema mostra apenas notas recebidas com tpNF=1, quantidade positiva e unidade comercial equivalente.
3. O administrador/fiscal de empresa pode escolher a linha concreta de evidência (uma amostra por NCM válido, até 50 classificações), confirmar identidade, marca, embalagem, unidade e classificação, justificar e registrar o vínculo com validade explícita, limitada a 366 dias inclusive. O backend extrai CNPJ, descrição, código, NCM, CFOP e unidade diretamente das tabelas imutáveis; não aceita o cliente inventar esses campos. Esta interface usa a consulta numérica de CNPJ já existente; alfanuméricos precisam de ampliação desse fluxo.
4. Repetir para outros fornecedores do mesmo SKU. A revisão é de identidade, não de mérito fiscal ou crédito. A consulta histórica só agrega vínculos cujo código, unidade e descrição AGNE coincidam; descrição alterada exige revisão. As fontes incluem posição, NF-e/item, responsável, justificativa e datas.
5. Escolher um intervalo de até 366 dias dentro de uma fase tributária de 2026–27 (sem cruzar 01/03/2027, conforme premissas versionadas em [reforma-tributaria-compras.md](reforma-tributaria-compras.md)). O sistema usa apenas as datas efetivamente cobertas pelos vínculos não revogados. Agrupa por CNPJ e exibe quantidade, vProd, preço bruto ponderado (soma vProd/soma qCom, 4 decimais), IBS e CBS destacados e cobertura. Ausência é NULL, não zero; fornecedores sem XML compatível ficam sem preço. Ordenação pelo bruto observado, não classificação de mérito. O intervalo pode ser parcial, e cobertura de validade não prova completude documental.
6. Revogar com motivo quando houver divergência. A revogação exclui o vínculo da análise inclusive para datas anteriores, sem apagar o registro original ou alterar notas/relatórios. Novos vínculos requerem nova revisão.

## Segurança e integridade

RLS company-wide para admin/diretoria/fiscal/auditor, preservando as permissões existentes de NF-e. Compras mantém o simulador manual sem novo acesso a documentos fiscais. Apenas RPC de serviço, por servidor autenticado e verificação de papel sob lock de empresa, pode registrar ou revogar. FK vincula fonte de posição à linha de NF-e da mesma empresa. Um código externo e unidade não pode apontar para SKUs/descrições diferentes em períodos sobrepostos; variante CFOP/NCM idêntica não pode sobrepor mesmo SKU. Retry exato é idempotente; revogação mantém auditoria sem exclusão. Limite conservador de 100 vínculos não revogados por SKU/unidade e lista de até 100 registros (ativos primeiro). Comparação usa NUMERIC, retorna texto decimal. Migração 0018 depende das anteriores, somente homologação descartável e backup antes de produção.

## Limites importantes

- Não há equivalência automática, nem conversão de caixa, palete, metro ou outras unidades. O responsável deve revisar a equivalência física; vProd/qCom é preço bruto documental, não custo de aquisição total, CMV ou cotação vigente. A disponibilidade do vínculo/CFOP/tpNF não comprova compra, recebimento, pagamento, devolução, cancelamento ou regra fiscal.
- Não há apropriação de créditos nem dedução de IBS/CBS do vProd. Destaques de teste não representam crédito aproveitável; pós-transição, destaque tampouco basta. O simulador de compras continua condicionado a cotações comparáveis e premissas manuais.
- A base real da Peixoto deve receber os arquivos em ambiente autorizado. Apenas código e fixtures sintéticas passam pelo GitHub. As amostras atuais de entrada não evidenciam IBS/CBS; não há ranking definitivo real.
- Próximas etapas: vinculação das cotações atuais com a base revisada, trilha de conferência dos créditos conforme regime/competência/documento e evento, aprovação fiscal; custo líquido por SKU e fornecedores, risco de crédito, prazo e giro. A aplicação não substitui o responsável fiscal.
