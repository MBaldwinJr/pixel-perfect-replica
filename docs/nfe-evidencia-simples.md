# Evidência de crédito de ICMS declarado pelo emitente (Simples Nacional)

A análise dos diferentes formatos de NF-e recebida mostrou por que o ICMS
total da nota não pode substituir a leitura dos grupos tributários dos itens.
A migration 0010 adiciona campos estritamente documentais:

- Emitente: CRT informado na NF-e (não é a classificação confirmada no cadastro).
- Item: origem do ICMS, desconto (`vDesc`), percentual informado em `pCredSN`
  e valor informado em `vCredICMSSN`.
- Painel documental: soma exata de `vCredICMSSN` em NUMERIC e cobertura (documentos
  e itens com valor explicitamente informado). Zero e ausência continuam distintos.
  A soma nunca é adicionada ao ICMS declarado no cabeçalho nem ao indicador de
  créditos recuperáveis. Recebidas e emitidas são consultadas separadamente.

Não há inferência de crédito a partir de alíquota, CRT, CSOSN ou base de cálculo,
nem recomendação de aproveitamento. Verificação fiscal e contábil permanece necessária.
A leitura do documento não verifica autenticidade perante a SEFAZ, eventos
posteriores, condições legais de aproveitamento ou efetivo registro fiscal.
O percentual e o valor são preservados como declarados; não se recalcula um
a partir do outro. Descontos ausentes não são preenchidos automaticamente.
Os novos campos de documentos importados em versões anteriores ficam nulos;
não há reprocessamento automático de documentos existentes neste release.
Importar novamente o mesmo XML segue idempotente e não altera o registro.

A migration depende da 0009 e requer homologação antes da produção.
As amostras reais foram testadas exclusivamente no ambiente local; nenhum XML,
identificador ou valor fiscal real foi incluído como fixture ou no repositório.
