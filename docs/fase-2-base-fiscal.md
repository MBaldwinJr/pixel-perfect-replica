# P1 — Base documental fiscal (primeira entrega)

## Objetivo e escopo

A base fiscal alimenta o Peixoto Tax Intelligence sem substituir o ERP AGNE.
Esta entrega torna quatro módulos utilizáveis com dados reais, não simulados:

- **Fornecedores:** cadastro manual, CNPJ único por empresa, UF, nome e situação. A identidade CNPJ é imutável após o cadastro.
- **Produtos:** SKU interno único por empresa (sem distinção de caixa), descrição, unidade, NCM/CEST opcionais e situação. NCM/CEST informados são estruturalmente validados, não confirmados em cadastro oficial.
- **Documentos Fiscais:** importação em lote (até 20 arquivos, cada XML UTF-8 com até 2 MiB) de NF-e recebida modelo 55, versão 4.00, envelope `nfeProc`, ambiente 1, com protocolo declarado cStat 100/150. Validação da chave, dígito, identidade do destinatário, emitente e campos identificadores. O servidor preserva o XML, o SHA-256 do texto UTF-8 e os campos fiscais declarados, em transação indivisível. Reenvio do mesmo XML é idempotente; chave igual e conteúdo diferente é erro para revisão. XML de outra empresa, DTD, arquivo malformado, modelo/ambiente incompatível e itens duplicados são rejeitados. Não há geração automática de cadastro de fornecedor ou SKU: códigos do fornecedor e classificações do documento são evidências, não substituem o cadastro interno.
- **Inteligência Tributária:** conferência mensal dos valores declarados e cobertura dos campos ICMS, ICMS-ST, IPI, PIS, COFINS, IBS e CBS. Soma exata de NUMERIC no banco, retornada como texto decimal. `NULL` significa ausente; zero declarado é exibido como zero. `vNF` e `vNFTot` são campos distintos, não somados entre si.

O dashboard conta os cadastros/documentos que o perfil tem permissão de ler; métricas ainda sem fonte aparecem indisponíveis, não zero fictício.

## Referências técnicas e limites

- Portal NF-e, [MOC 7.0 e anexos](https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=ndIjl+iEFdE%3D).
- [NT CNPJ alfanumérico 2025.001](https://www.nfe.fazenda.gov.br/portaL/exibirArquivo.aspx?conteudo=5ZkvIZt10mQ%3D): suporte à estrutura alfanumérica no cadastro de fornecedor e na chave da NF-e, com validação do dígito. A estrutura de empresas/filiais da P0 ainda usa CNPJ numérico; não é alterada nesta migration.
- [NT 2025.002-RTC v1.62](https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=jSbrC2dPO8M%3D): grupos documentais IBS/CBS, sem inferência de alíquotas ou créditos nesta entrega.

A análise passa a ser **documental**, não jurídica: o protocolo é lido como declarado pelo arquivo, sem validação criptográfica de assinatura, XSD integral, consulta à SEFAZ, manifestação, controle de eventos/cancelamentos, comprovação de crédito, cálculo de imposto devido ou obrigação acessória. Notas recebidas incluem operações que podem não ser compras; o indicador de compras analisadas permanece indisponível. O parser aceita apenas o subconjunto explícito acima; XMLs não suportados devem permanecer fora da base até revisão. Não há consultas automáticas ao ERP/SEFAZ nem extração de NF-e emitidas/NFC-e nesta entrega.

O motor tributário completo exigirá regras versionadas (vigência, UF, regime, operação/CFOP, NCM, bases e exceções), fontes oficiais verificáveis, validação contábil e fiscal, rastreabilidade e aprovação antes de recomendar créditos ou precificação.

## Segurança e ordem de implantação

- A migration `0008_fiscal_foundation` depende das migrations P0 até 0007. Não aplicar em produção nem publicar esta branch antes da homologação hospedada e backup restaurável.
- RLS em todas as novas tabelas. Empresa e perfil ativos e papel com escopo de empresa (não filial) são obrigatórios. Diretoria e auditor leem; compras pode manter cadastros; comercial lê produto; apenas fiscal e administrador importam documentos.
- Escrita direta de documento/itens/XML é proibida ao cliente. O RPC atômico é de acesso exclusivo ao papel de serviço; o servidor autentica sessão, verifica papel e parseia o XML antes de acionar o serviço. O banco revalida o vínculo no lock de empresa da P0 e confirma destinatário. XML bruto é inacessível pelas tabelas do cliente e permanece armazenado apenas como evidência, sem função pública de download nesta fase.
- Cadastros: escrita só nas colunas permitidas, CNPJ/SKU/empresa imutáveis; sem exclusão pelo cliente. Logs de auditoria registram ator e mudanças; importação registra hash e quantidade de itens sem inserir XML nos logs.
- Não utilizar arquivos fiscais reais nos testes automatizados. Os testes SQL são transacionais, os testes de navegador usam Auth/PostgREST reais e dados inventados em containers descartáveis. O parser SAX é pinado; DTD e entidades externas não são suportadas.

## Próximos passos

1. Homologação hospedada P0 + P1 com contas e documentos de teste autorizados e validação do provedor SMTP.
2. Aprovação fiscal da política de retenção, exportação privada e trilha de conferência de XML; verificação contra SEFAZ.
3. Integração de fornecedores/produtos via ERP AGNE e mapeamento controlado de códigos de fornecedor para SKU interno, classificação revisada.
4. Motor de regras tributárias com base legal vigente e cenários de compras/vendas; só então recomendações, créditos, split payment e IA.
