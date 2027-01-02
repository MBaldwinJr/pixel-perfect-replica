# NF-e emitidas e recebidas: importação manual

A integração inicial do ERP será por arquivos exportados pelo usuário, sem acesso
ao banco de dados do ERP. A base documental P1 foi ampliada pela migration 0009.
A migration depende de 0008 e não deve ser aplicada em produção antes de homologação.

- No módulo Documentos Fiscais, escolha **Recebidas** ou **Emitidas** antes
  de enviar até 20 XMLs de NF-e modelo 55 (nfeProc 4.00, ambiente 1, protocolo declarado
  cStat 100/150). Lotes por direção evitam classificação implícita.
- A direção é relativa à empresa selecionada. A coluna `operation_type` guarda
  o campo `tpNF` do emitente; uma NF-e emitida pode declarar entrada (por exemplo,
  uma devolução). Não inferimos compras, vendas, faturamento ou crédito só desse campo.
- A identidade CNPJ da parte selecionada (emitente ou destinatário) deve
  corresponder à empresa ou uma filial ativa. A autorização é revalidada na
  transação, sob o lock já existente; a chave é única por empresa, inclusive
  em transferências internas entre filiais. Reclassificação não é automática.
- O destinatário de uma nota emitida pode ser CNPJ ou CPF válido. O CPF não
  é copiado ao payload normalizado, à tabela documental nem ao log de auditoria.
  O XML bruto pode conter dados pessoais e segue restrito ao serviço, invisível
  pela API de leitura do cliente. Não há suporte a destinatário estrangeiro
  ou sem identificação nesta entrega.
- A consulta e o painel de tributos declarados têm filtro de direção independente.
  Somatórios são separados, não equivalem a imposto devido ou crédito recuperável.
  Dados de 0008 continuam classificados como recebidos; tpNF histórico não foi
  inferido, porque não era armazenado. A RPC anterior continua recebidas-only.
- Documento real de referência foi analisado apenas localmente. Os testes e o
  repositório usam exclusivamente XMLs e identidades sintéticos, não o arquivo
  original. O parser ainda não valida assinatura, XSD integral ou consulta SEFAZ,
  e não integra eventos de cancelamento. A política de retenção e a homologação
  devem ser aprovadas antes do uso com dados reais.

Próxima entrega: mapeamento dos relatórios reais de produtos, compras e vendas.
