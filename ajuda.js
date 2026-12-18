// Passo a passo do E-loggia: como usar cada aba (para quem cobre a Logística). Só texto; nenhum dado.
(function () {
  const el = document.getElementById("pagina-ajuda");
  if (!el) return;
  // [id da página, título, para que serve, quando usar, passos, atenção]
  const A = [
    ["rotina", "Rotina do dia (comece por aqui)", "A ordem do dia para manter o E-loggia em dia.", "Todo dia, logo cedo, e de novo depois do almoço.", [
      "Entre no E-loggia com o seu login (e-mail e senha). Se esqueceu a senha, peça a alguém com acesso à aba <b>Logins</b> para gerar uma senha provisória.",
      "No topo, clique em <b>Carregar planilha</b> e escolha a planilha da base (BI, aba <b>Export</b>). Ela é a fonte de tudo: Visão Gerencial, Preventivo, canais, UF etc. Espere a mensagem de que terminou.",
      "Clique em <b>Enviar Intelipost</b> e escolha o arquivo <b>transactions</b> exportado da Intelipost. Ele tira do painel o que já foi entregue ou cancelado.",
      "Clique em <b>Carregar tickets</b> e escolha o <b>detalhamento_tickets360</b> (recebido por e-mail). Ele mostra a fila do ticket de cada pedido.",
      "Quando a transportadora responder, suba a planilha no <b>Preventivo › Enviar retornos</b> (ou preencha <b>Nova data</b> e <b>Observação</b> direto na lista). O pedido sai da cobrança sozinho.",
      "Na <b>Conferência SSW</b>, veja o card <b>Falta atualizar a Intelipost</b> e dê baixa na Intelipost nos pedidos que já foram entregues.",
    ], "No topo aparece a data da planilha carregada. Se estiver amarelo (planilha antiga), carregue de novo. Tudo que alguém salva aparece para toda a Logística na hora."],

    ["gerencial", "Visão Gerencial", "Mostra a foto geral dos pedidos: em aberto, atrasados, em risco, parados e a performance contra a meta.", "Para saber como está a operação e para tirar listas por transportadora, UF, cidade ou canal.", [
      "Use o cartão <b>Filtros</b> (canal, UF, transportadora, série, origem, status, micro status, nota fiscal, datas). Pode escolher mais de um em cada filtro.",
      "Clique nos cards (Atrasados, Em risco, Parados…) para ver a lista daquele grupo.",
      "No card <b>Parados no rastreio</b>, o <b>✎</b> muda os dias sem movimento. O card <b>Parados sem ticket e sem ocorrência</b> usa os mesmos dias e tira os status Despachado, Criado, Falha ao criar pedido e Pré lista de postagem e os pedidos com ticket, reposição, AT ou ocorrência no detalhamento de tickets.",
      "No quadro <b>Atraso por transportadora, UF, cidade e canal</b>: clique numa transportadora para ver só os estados, cidades e canais dela (filtro cruzado). Clique de novo para tirar.",
      "A lista de pedidos aparece embaixo. Use <b>Baixar Excel</b> ou <b>Extrair tabelas</b> para levar para a planilha.",
    ], "Clique no título de qualquer coluna para ordenar (maior → menor → original)."],

    ["entregas", "Entregas e SLA", "Só os pedidos já entregues: SLA, entregues no prazo e com atraso por transportadora.", "Para reunião com transportadora e para medir o SLA.", [
      "Quadro <b>Entregues com atraso por transportadora e faixa</b>: igual ao da Visão Gerencial, só com os entregues (≥ 30, ≥ 20, ≥ 10, ≥ 5 dias… de atraso na entrega), no prazo, total e % de atraso. Troque para UF, canal ou micro status no seletor; clique no número para baixar.",
      "Quadro <b>Entregue e previsto para entregar por transportadora</b>: bolinha verde = entregues no dia; bolinha branca = em aberto previstos para o dia; número vermelho = previstos acima da média de entregas por dia da transportadora (últimos 10 dias com entrega). Clique no número para baixar os pedidos em Excel.",
      "Escolha os filtros no topo (mesmos da Visão Gerencial).",
      "Clique numa transportadora para ver as entregas com atraso dela.",
      "Use <b>Baixar Excel</b> para mandar a lista para a transportadora.",
    ], "Se a base só tiver pedidos em aberto, esta página fica vazia."],

    ["transp", "Transportadoras", "Desempenho de cada transportadora: volume, em aberto, atrasados, em risco, atraso médio, SLA e histórico.", "Para comparar transportadoras e acompanhar a evolução.", [
      "Veja a tabela <b>Detalhe por transportadora</b>.",
      "<b>Capacidade × Demanda</b>: escolha a transportadora no alto e veja, por dia ou semana de <b>expedição</b>, quantas notas ela recebeu, quantas dessas já entregou e quantas continuam com ela. O botão <b>📋 Pergunta</b> copia a cobrança pronta (\"Na segunda vocês receberam 500 notas… o que aconteceu com as 80?\"). A tabela por transportadora mostra se ela está acumulando ou diminuindo.",
      "<b>Confiabilidade das previsões</b>: % de pedidos remarcados 2+ vezes, acerto da 1ª previsão, média de alterações, dias empurrados e novas datas que também venceram, por transportadora, UF ou os dois.",
      "Marque até 8 na coluna <b>Comparar</b> para ver lado a lado (a melhor de cada linha fica em negrito).",
      "Clique no nome para abrir os pedidos dela na Visão Gerencial.",
      "Quadro <b>Tempos reais de entrega</b>: mediana, P80 e P90 em dias úteis das entregas dos últimos 3 meses, por transportadora (redespacho, se houver), UF e cidade. Card <b>Etapas para conferir</b> mostra em qual etapa logística cada micro status entra.",
    ], ""],

    ["uf", "Atrasos por UF", "Mapa do Brasil com o percentual de atraso por estado, cidades e transportadoras de cada estado.", "Para descobrir onde está o atraso e quem atende cada região.", [
      "Botão <b>🔥 Mapa de calor</b> (página à parte): escolha a transportadora e o indicador: % de atraso, atrasados, SLA, atraso médio ou pedidos. Passe o mouse numa mancha para ver a cidade e clique para listar. O botão <b>🔴 Só os atrasos</b> mostra só as cidades com pedidos atrasados (mancha = nº de atrasados, cor = atraso médio) e a tabela <b>Onde estão os atrasos</b> (em aberto atrasados e entregues com atraso, por cidade ou estado). Embaixo, <b>Onde a boa média esconde problema</b> lista cidades/estados com SLA 5+ pontos abaixo do SLA geral da própria transportadora.",
      "No mapa, a <b>bolinha vermelha</b> marca a cidade com mais atrasados de cada estado (maior = mais atrasos). Clique num estado: o mapa dá <b>zoom</b> nele e mostra todas as cidades com atraso, com o nome das 8 maiores. Clique numa bolinha para filtrar a cidade; Já no zoom, role a <b>rodinha do mouse</b> (ou ＋/－) para aproximar mais e arraste para mover; <b>⤺ Ver o Brasil inteiro</b> volta. Cidades escritas com e sem acento contam juntas.",
      "Clique num estado no mapa (ou use <b>Ranking e tabela</b>).",
      "Embaixo aparecem <b>Quem atende e por quais séries</b> e <b>Cidades</b>.",
      "Clique numa <b>transportadora</b>: as cidades e o mapa passam a mostrar só ela. Clique numa <b>cidade</b>: as transportadoras mostram só quem atende ali. Clique de novo (ou no ✕) para tirar.",
      "Use <b>Baixar atrasados do estado</b> para a lista (segue a seleção).",
    ], ""],

    ["canais", "Análise de canais", "Mostra, por canal de venda, os pedidos que precisam de ação primeiro. Amazon e Mercado Livre têm o índice de reclamações (meta abaixo de 1%) e o risco de cada pedido.", "Todo dia, principalmente para Amazon e Mercado Livre.", [
      "Quadro <b>🧭 Gargalos por transportadora</b>: escolha a transportadora e veja onde ela mais atrasa (capital de SP por zona pelo CEP, Grande SP, litoral, interior; outros estados capital e interior). Clique na região para ver as cidades e em qual micro status os atrasados travam; clique num número para a lista.",
      "Escolha o <b>Canal</b> no alto à direita.",
      "Trate na ordem: card <b>1 · Atrasados sem nova data</b>, depois <b>2 · Vencem hoje ou amanhã</b>, depois <b>3 · Risco alto no canal</b> (vale para todos os canais; em Amazon e Mercado Livre também conta a transportadora com mais reclamações).",
      "Na lista, preencha a <b>Nova data</b> e a <b>Observação</b> ali mesmo (vale também no Preventivo). Clique na linha para ver o detalhe do pedido.",
      "Para Amazon/ML: abra <b>Ver análise completa</b> (no fim da página) e use <b>Enviar impactos</b> com a planilha de impactos do canal (Amazon: aba Impactos; ML: Baixar vendas afetadas). No ✎ informe as vendas dos últimos 60 dias.",
      "<b>Copiar resumo</b> copia um texto pronto para e-mail ou WhatsApp.",
      "Pedidos que o último arquivo da Intelipost (botão <b>Enviar Intelipost</b>) já mostra como entregues ou cancelados ficam fora da página, mesmo que a base ainda não tenha atualizado.",
    ], ""],

    ["drop", "Dropshipping", "Controle só dos pedidos com origem Dropshipping na base: em aberto, atrasados, parados no rastreio, provável extravio, reposição, ocorrência e outros problemas.", "Todo dia, para cobrar a transportadora e o fornecedor do dropshipping.", [
      "Clique num card (ou numa linha das tabelas Diagnóstico e Por transportadora) para filtrar a lista.",
      "A coluna <b>Diagnóstico</b> diz o que provavelmente aconteceu: já coletado, atrasado e 15 dias ou mais sem movimento = provável extravio; mais de 7 dias = parado. Ainda \"Despachado\" (sem movimento da transportadora) e atrasado = atrasado sem coleta.",
      "Use <b>Ver rastreio</b> para conferir na transportadora; grave a nova data e a observação na própria linha (valem em todas as abas).",
      "Baixar Excel leva a lista filtrada com diagnóstico, ocorrência, reposição e a nova data.",
      "Pedidos desmembrados (a mesma ordem de compra virou mais de um pedido no Promob): clique em <b>Subir pedidos desmembrados</b> e envie o relatório Consulta do Promob (Pedido, Item, Descrição, Qtde, Ordem de compra, Data de emissão). O painel liga a <b>Ordem de compra</b> ao <b>Pedido Anymarket</b> da base (tirando o final <b>.DROP</b> da Ordem de compra) e o <b>Pedido</b> ao <b>Pedido Promob</b>; embaixo da situação aparece a outra parte, com a nota e o status dela na base. O card <b>Desmembrados</b> lista só esses pedidos.",
    ], "Reposição e ocorrência vêm do último detalhamento de tickets enviado. O fornecedor aparece depois do próximo envio da base."],

    ["preventivo", "Preventivo", "A lista de trabalho da Logística: pedidos em aberto pela data prometida ao cliente, para agir antes de atrasar.", "Todo dia, várias vezes.", [
      "Clique nos cards: <b>Atrasados</b> (mesmo número da Visão Gerencial), <b>Vencem hoje</b>, <b>Vencem amanhã</b>, <b>Vencem em até 5 dias</b>, <b>Parados no rastreio</b>, <b>Data do SSW</b> (pode marcar vários).",
      "Use a tabela <b>O que está acontecendo, por micro status</b> (já com o range de vencimento ao lado) para filtrar: clique no micro status, num número ou no nome da coluna.",
      "Quadro <b>Retornos das transportadoras</b>: compara o retorno de cada pedido em aberto no começo da semana com o de agora (mudou, mesmo retorno, novo, sem retorno, quantas vezes trocou) e audita pelo tempo real de entrega do CEP e pelos dias parados. <b>⧉ Mensagem</b> monta a cobrança da transportadora; o Excel traz o histórico de cada pedido.",
      "Na lista, para cada pedido: veja o rastreio (<b>Rastreio ↗</b>), cobre a transportadora e preencha <b>Nova data</b> e <b>Observação</b>. Salva sozinho, para todos.",
      "Pedido com nova data (hoje ou depois) mostra o botão <b>💬 Avisar cliente</b> (também na Consulta SAC): abre uma mensagem pronta (carinhosa, curta ou formal) para copiar e mandar ao cliente.",
      "Para muitos pedidos: <b>Modelo de retornos</b> → preencha no Excel → <b>Enviar retornos</b>.",
      "<b>Exportar (Excel)</b> baixa a lista que está na tela.",
      "Botão <b>🔗 Links das transportadoras</b> (ao lado do título): página só dos links. Mostra <b>Hoje</b> (pedidos para atualizar × atualizados pelo link, por transportadora, seguindo os filtros do topo), gerar link, KPIs e os motivos. Clique no motivo <b>Outro</b> para ver o que as transportadoras escreveram. Quadro <b>🎯 Onde agir</b>: 🚨 Crítico (3+ datas diferentes, ou mais de 10 dias de atraso), cobrar, promessa vencida, sem data, Multimóveis precisa agir, em dia. <b>← Voltar ao Preventivo</b> volta para a lista.",
    ], "A nova data passa a valer como vencimento do pedido. \"🤖 data do SSW\" quer dizer que o robô preencheu pela previsão do SSW; se você mudar à mão, ele não mexe mais."],


    ["anymkt", "Entregue × Anymarket", "Menu 🔄 Entregue × Anymarket: compara o export de pedidos do Anymarket com a Intelipost e mostra o que já foi entregue na Intelipost e não refletiu no Anymarket.", "Uma vez por dia (ou quando o Anymarket pedir conferência de status).", [
      "No Anymarket, exporte os pedidos (o arquivo vem em .zip). Abra o .zip e suba o <b>result_exportation.xlsx</b> no botão <b>⇪ Subir export do Anymarket</b>.",
      "Card <b>Entregue há +1 dia e não no Anymarket</b> = Intelipost com status Entregue (data de entrega de anteontem para trás) e Anymarket ainda Enviado/Faturado/Pago.",
      "Os quadros por marketplace, transportadora e dias filtram a lista; o ID Anymarket abre o pedido no 360. <b>⬇ Baixar Excel</b> traz a lista filtrada.",
      "A ligação entre os arquivos é pelo ID Anymarket da base; se faltar, pela chave da NF ou pelo código do pedido no marketplace."
    ], "O arquivo não é gravado no banco e os dados do cliente (nome, CPF, endereço) não são lidos. A Intelipost vem da base do E-loggia: suba a base do dia antes de comparar."],
    ["cepna", "Cidade não atendida", "Menu 📍 Cidade não atendida: mostra os pedidos faturados para uma transportadora que não atende o CEP de entrega, conferindo nas tabelas de frete.", "Quando chegar tabela de frete nova e depois de subir a base do dia.", [
      "No quadro <b>Tabelas de frete por transportadora</b>, clique em <b>⇪ Inserir tabela</b> ao lado da transportadora e escolha o arquivo dela (ou use <b>⇪ Subir várias tabelas</b> e escolha a transportadora de cada arquivo). A tabela fica guardada para todos até alguém subir outra da mesma transportadora.",
      "A transportadora do pedido é a do <b>redespacho</b> do Promob quando houver; senão, a <b>Transportadora Promob</b>.",
      "Card <b>CEP fora da tabela</b> = o CEP de entrega não está em nenhuma faixa da tabela da transportadora faturada. <b>Sem tabela</b> = falta subir a tabela daquela transportadora.",
      "Os quadros por transportadora e por cidade filtram a lista; <b>⬇ Excel</b> baixa a lista filtrada."
    ], "As tabelas guardam só as faixas de CEP (sem preços)."],
    ["debitos", "Débitos", "Menu 💸 Débitos: mostra o que está acontecendo com cada ticket da fila Análise de débitos do Multi360, cruzando com a planilha de Reposições.", "Sempre que exportar a fila Análise de débitos do 360.", [
      "No Multi360, exporte o relatório de tickets da fila <b>Análise de débitos</b> e suba no botão <b>⇪ Subir planilha de débitos</b>. A planilha fica salva para todos.",
      "Cada ticket entra em um card só (a soma bate com o total): NF de reposição em nome da transportadora, em nome do cliente, reposição sem NF ainda, reposição concluída sem NF, reposição não achada e débito de cancelamento.",
      "Card <b>⚠ NF da TP com CT-e emitido</b> = NF em nome da transportadora que teve CT-e: conferir.",
      "Clique num card, numa transportadora, numa fila ou numa faixa de dias para filtrar a lista. <b>⬇ Excel</b> traz a lista filtrada."
    ], "A ligação com Reposições é pelo ID Anymarket (e NF original). Suba a planilha de Reposições atualizada antes. Nenhum robô atua no 360 nesta aba."],
    ["linksrast", "Links de rastreio", "Menu 🔐 Links de rastreio (Logística e SAC): um quadradinho por transportadora com link, domínio, CPF/CNPJ, login, senha e observação.", "Sempre que precisar rastrear no site da transportadora.", [
      "Cards <b>Entregas</b>, <b>Retirada no cliente</b> e <b>Todas</b> filtram os quadradinhos; a busca acha pelo nome, domínio, link ou observação.",
      "<b>Abrir ↗</b> abre o site; <b>⧉</b> copia o campo; a senha fica escondida até clicar em <b>👁</b>.",
      "Logística: <b>✎</b> edita, <b>➕ Novo acesso</b> cadastra e <b>📥 Importar planilha</b> substitui tudo pela planilha (abas ENTREGAS e RETIRADA NO CLIENTE). O SAC só consulta.",
      "No fim da página: CNPJ padrão por série para consultar no SSW e o passo a passo do rastreio detalhado (opção 101)."
    ], "As senhas ficam só no banco do painel (não no GitHub). Não repasse as senhas fora da empresa."],
    ["retlink", "Retornos dos links", "Dentro do Preventivo (botão 📨 Retornos dos links ao lado do título): tudo o que as transportadoras responderam nos links, separado pelo que a Logística precisa fazer.", "Todo dia, para cobrar as transportadoras.", [
      "Os cards separam a <b>última resposta</b> de cada pedido: <b>Promessa vencida</b>, <b>Respondeu sem data</b>, <b>Remarcou 2+ vezes</b>, <b>Volume com problema</b>, <b>Problema na entrega</b>, <b>Nova data hoje/amanhã</b>, <b>No prazo</b>, <b>Viu e não respondeu</b>, <b>Cumpriu</b> e <b>Entregou depois</b>.",
      "Na lista, a coluna <b>O que fazer</b> diz a ação de cada pedido (cobrar a data, pedir a nova data, abrir reposição, falar com o cliente…).",
      "Quadro <b>Por transportadora</b>: clique num número para ver os pedidos; <b>⧉ Mensagem</b> copia a cobrança com as NFs de promessa vencida, sem data e sem resposta.",
      "Filtros de transportadora, motivo, busca e período (7 a 60 dias). <b>Excel do card</b> baixa a lista do card escolhido.",
    ], "Pedido entregue ou cancelado sai dos cards de ação e vai para Cumpriu / Entregou depois. \"Viu e não respondeu\" precisa da base carregada."],
    ["reposicao", "Reposição", "Reposições pré e pós-entrega pelo detalhamento_reposicoes360: dinâmica por tipo, mês, transportadora e motivo; filas e ocorrências.", "Para o acompanhamento mensal de reposições.", [
      "Aba <b>Reposições</b>: clique em <b>⇪ Subir detalhamento de reposições</b> e escolha a planilha <b>detalhamento_reposicoes360</b> (aba Reposições). A planilha nova substitui a anterior.",
      "Use os filtros (mês, pré ou pós, transportadora, motivo, status, fila, parcial ou total, analisado por). Clique num card para filtrar; a <b>↗</b> do card abre a lista.",
      "Quadro <b>Dinâmica</b>: escolha Pós-entrega, Pré-entrega ou os dois e o mês no filtro; linhas = transportadora (do ticket, da reposição ou definida para envio), colunas = motivo. Clique num número para ver os tickets.",
      "Evolução por mês, Em aberto por fila atual e Por quem analisou também abrem os tickets ao clicar. <b>Baixar Excel</b> leva os tickets filtrados e a dinâmica.",
      "Aba <b>Filas atualizadas e ocorrências</b>: em <b>Filas</b>, os tickets em aberto da tabela de acompanhamento por responsável › fila e dias (vermelho = 20 dias ou mais); clique em <b>Editar responsáveis</b> para escrever quem cuida de cada fila. Em <b>Ocorrências</b>, a aba Ocorrências do detalhamento de tickets por transportador, com os filtros da Planilha1. Clique em qualquer número para ver os casos com o link e exportar.",
      "A <b>tabela de acompanhamento</b> (BI, aba Export) agora só atualiza as Filas: suba na aba Filas atualizadas e ocorrências.",
    ], "Cada ticket conta uma vez, mesmo que a planilha repita a linha. Tipo \"Reposição Pré Entrega\" = pré; \"Reposição Pós Entrega\" = pós. Status Concluído = finalizado."],

    ["alterar", "Severino", "Onde a Logística manda os robôs alterarem a Intelipost e o Multi360. Tem 6 botões no alto; cada um abre uma tela.", "Todo dia.", [
      "<b>📅 Nova previsão de entrega</b>: escreva uma linha por pedido (<i>PEDIDO dd/mm/aaaa</i>) ou suba a planilha, ou clique em <b>↓ Trazer do Preventivo e SSW</b>. Confira a lista, clique em <b>➕ Colocar na fila</b> e, quando quiser que o robô altere, em <b>▶ Enviar para o robô</b>. Em \"O que o robô fez\" aparece o resultado (Alterado / Não alterou e o motivo). Datas vencidas, iguais à prometida ou antes dela ficam de fora.",
      "<b>⇄ Ajuste Intelipost</b> (troca de notas): <b>⇪ Subir detalhamento_tickets</b> (aba Reposições). Clique no ticket para ver nova NF, série, chave, data e método; marque as etapas e quem pegou. Parcial não mexe nos volumes; Total altera todos; série 4 só ação no ticket.",
      "<b>🚚 Fila Aguardando entrega</b> e <b>🔧 Aguardando entrega AT</b>: extraia o relatório da fila no Multi360 e clique em <b>⇪ Subir relatório</b>. O robô abre cada ticket, pega a nova NF no chat, confere o rastreio e, se entregue, dá baixa \"Nota entregue?\" → Sim com o print. Trate os cards <b>Não entregues</b> e <b>Conferir à mão</b> e escreva a observação.",
      "Séries <b>35, 34 e 25</b> (AE e AT): se o SSW mostra a entrega feita por outra transportadora (a de first mile), o robô considera <b>não entregue</b> pela transportadora do ticket e mostra \"ENTREGUE PELA … (FIRST MILE)\".",
      "Nas duas filas, o card <b>Sem saída da expedição</b> separa os tickets cuja NF nova ainda não tem data de saída do Promob (vem do detalhamento de tickets, abas Reposições e Assistência Técnica, subido no botão Tickets do topo ou em Ajuste Intelipost). Esses ainda não saíram: não precisa cobrar a transportadora.",
      "<b>⇄ Transportadora divergente</b>: compara a transportadora da Intelipost com a do Promob. Trate os <b>Divergentes</b> e cadastre transportadora nova em <b>Transportadoras e apelidos</b>. O Excel tem a aba de resumo e a aba <b>Pedidos</b> com a lista completa.",
      "Em <b>⇄ Transportadora divergente</b>, o botão <b>⇪ Subir pedidos em aberto</b> recebe uma planilha só com os pedidos em aberto (colunas da base: Pedido Intelipost, Transportadora, Transportadora Promob, Transportadora Redespacho Promob; ou só Pedido Intelipost) e o comparativo passa a usar só ela. <b>voltar a usar a base</b> desfaz.",
      "<b>Ajuste da transportadora</b>: na lista de divergentes, <b>✓ Alterar</b> aprova o pedido (ou <b>✓ Aprovar todos desta lista</b>) e <b>✕ Excluir</b> marca para não alterar. <b>▶ Enviar para o robô</b>: ele sobe a planilha na Intelipost (Alterar Pedidos › Upload › Método de entrega, ID da tabela de apelidos), confere o Sucesso e depois atualiza a transportadora no Multi360 (Hub › Pedidos › Atualizar transportadora). A coluna Ajuste mostra o resultado.",
      "<b>⚑ Ocorrências</b>: pedidos com destinatário ausente, endereço não localizado, mudou-se, carga recusada ou estabelecimento fechado. Clique em <b>Mandar pendentes para o robô</b> (ele cadastra no portal 360multi a cada 10 min) ou baixe os templates e cadastre à mão. Depois, <b>Enviar ocorrências cadastradas</b> com a planilha do dia.",
    ], "Tudo que vai para a Intelipost ou o Multi360 pede confirmação antes. Se o robô parar, aparece um aviso vermelho no alto da tela."],

    ["conferencia", "Conferência SSW", "O robô confere no rastreio (SSW, Jadlog, Bento, Trânsito, Transiga) se os pedidos em aberto na Intelipost já foram entregues.", "Todo dia, para dar baixa na Intelipost.", [
      "Envie o arquivo transactions da Intelipost no botão <b>Enviar Intelipost</b>, no topo: ele já alimenta a Conferência SSW.",
      "O robô confere sozinho: de 30 em 30 min das 6h às 18h e de 2 em 2 h à noite. Para conferir na hora, <b>🔄 Conferir tudo agora</b>.",
      "Trate o card <b>Falta atualizar a Intelipost</b> (entregue no rastreio, mas não na Intelipost).",
      "Use <b>Ver no SSW</b> para abrir o rastreio da nota; na Jadlog abre uma janela com o histórico.",
      "<b>Senhas do SSW</b>: cadastre a senha de rastreio das transportadoras que pedem (ex.: Trans Sua, VM, Aceville, Flog).",
    ], "\"Sem CT-e ainda\" = a transportadora ainda não emitiu o CT-e. VM Transportes e Tempo Justo são a mesma transportadora. Para Dominalog, Tempo Justo, Trans Sua e Transvanio (séries 25, 34, 35) vale o rastreio da Dominalog; Rajlog é só milk run."],

    ["documentos", "Gerar XML", "Acha a chave das notas e monta o PDF (DANFE) e o XML para mandar às transportadoras.", "Quando a transportadora pede o PDF/XML da nota.", [
      "Digite a nota em <b>Digite a nota</b> (ex.: <i>12365-35</i>) e aperte Enter, ou suba a planilha com NF e Transportadora (<b>Modelo da planilha</b>).",
      "Em cada nota, clique em <b>Copiar chave ↗</b>: a chave é copiada e abre o site de consulta. Cole a chave, resolva o captcha e baixe o XML.",
      "Clique em <b>Enviar XMLs</b> e escolha os XMLs baixados (pode ser vários ou um .zip).",
      "Em <b>Por transportadora</b>, clique em <b>Baixar .zip</b> (XML + PDF de cada nota) e mande para a transportadora.",
    ], "Os XMLs ficam só no seu computador; nada vai para o banco."],

    ["barrar", "Barrar entrega (em Severino)", "Confere as notas que o Multi pediu para barrar: rastreio (status atual em devolução) e anotações da transportadora no portal.", "Quando chega a planilha de tickets Barrar entrega.", [
      "Clique em <b>Enviar planilha</b> e escolha a planilha de tickets <b>Barrar entrega</b>.",
      "Ao subir a planilha o robô já começa a conferir sozinho (olha o rastreio e as anotações do portal e tira print da anotação). O botão mostra ⏳ enquanto ele confere e fica verde com a hora da planilha quando termina.",
      "Confira a <b>Sugestão do robô</b>, marque as notas e clique em <b>Aprovar sugestão</b> (ou escolha a decisão na linha).",
      "Clique em <b>Mandar para o portal</b>: o robô aperta o ✓ (barrado) ou o ✗ (não barrado, com opção e motivo) só nas aprovadas.",
      "Card <b>Erro: verificar</b>: mostra um quadrinho por transportadora com as notas que ela ainda não atuou (dias pendentes e último status). Use <b>Copiar mensagem</b> ou <b>WhatsApp</b> para cobrar e <b>Excel</b> para mandar a lista. Acima dos quadrinhos, o quadro <b>Com anotação da transportadora no portal</b> mostra as notas em que a transportadora escreveu algo no portal (todas as anotações, mais recente primeiro, com o print) para você ler e escolher a <b>Decisão</b> de cada uma (fica em rascunho; ✗ já vem com a anotação como motivo). No fim, clique em <b>Aprovar decisões</b>: elas vão para o card <b>Aprovadas</b> e saem dos quadrinhos de cobrança; depois use <b>Mandar para o portal</b>. As que você não decidir continuam nos quadrinhos para cobrar.",
    ], "Transportadora diferente entre o pedido e o portal aparece no card <b>Transportadora diferente</b>. Os entregues no rastreio o robô aprova e aplica sozinho; o resto só com a sua aprovação. O quadro <b>Envios ao portal</b> mostra cada envio por horário, separando o que você aprovou e o que o robô fez sozinho."],

    ["nl", "Nota não localizada (em Severino)", "Trata a fila Nota não localizada (Sem Emissão) do Multi360: o robô olha o rastreio e devolve para o barrar ou segue para cancelamento.", "Quando chega a planilha de tickets da fila.", [
      "Clique em <b>Enviar planilha</b> com o relatório de tickets da fila.",
      "Clique em <b>Rodar o robô</b>: no rastreio → voltar para o barrar; entregue → voltar para o barrar e não barrado (Entregue) no Barrar entrega; fora do rastreio e fora do prazo → seguir para cancelamento com \"Pedido não localizado em rastreio\".",
      "Prazo: séries 35, 34 e 25 = 20 dias úteis; séries 7, 31 e 4 = 10 dias úteis (o robô olha o rastreio todo dia), contados da criação do ticket. Antes disso a nota fica em <b>Aguardando prazo</b>.",
      "Use <b>Ver rastreio</b> em cada nota para conferir. Marque <b>segurar</b> nas notas em que o robô não deve mexer.",
      "O card <b>Histórico</b> guarda todas as notas que passaram pela fila. Se aparecer CT-e depois do cancelamento, sobe um aviso vermelho: tome as providências e clique em <b>Marcar como visto</b>.",
    ], "Outras séries ficam em Verificar à mão até termos a regra."],
    ["sac", "Consulta SAC", "Consulta para o SAC: pedidos vencidos ou que vencem hoje/amanhã, com a nova data e a observação da Logística.", "Quando o cliente pergunta do pedido.", [
      "Busque pelo pedido ou NF, ou use os cards <b>Já vencidos</b>, <b>Vencem hoje</b>, <b>Vencem amanhã</b>.",
      "Leia a <b>Nova data</b> e a <b>Observação</b> que a Logística informou.",
      "<b>Baixar Excel</b> leva a lista.",
    ], "Quem é do SAC entra vendo só esta consulta, sem editar nada."],

    ["logins", "Logins", "Quem entra no E-loggia (só administradores veem).", "Quando entra ou sai alguém, ou alguém esquece a senha.", [
      "Login novo: no Supabase › Authentication › Users › <b>Add user</b> › Create new user (marque <b>Auto Confirm User</b>) e passe o e-mail e a senha para a pessoa.",
      "Esqueceu a senha: clique em <b>Gerar senha provisória</b> e passe para a pessoa; no primeiro acesso ela cria uma senha dela.",
      "Para limitar o que a pessoa vê: clique em <b>Escolher abas</b> na linha dela, marque as abas e salve. Tudo marcado = todas as abas. Vale no próximo acesso dela (ou Ctrl+F5). Administradores sempre veem tudo.",
      "Para alguém ver só a Consulta SAC, adicione o e-mail em <b>Logins do SAC</b>.",
    ], ""],
  ];
  const ICONE = { rotina: "★", gerencial: "▦", entregas: "✓", transp: "🚚", uf: "⌖", canais: "◎", preventivo: "◷", retlink: "🔗", linksrast: "🔐", anymkt: "🔄", cepna: "📍", debitos: "💸", responsaveis: "👤", reposicao: "↻", alterar: "✎", conferencia: "☑", documentos: "🗎", barrar: "⛔", sac: "☎", logins: "🔑" };
  const sec = ([id, tit, serve, quando, passos, atencao]) => `
    <details class="cartao aj-sec" data-aj="${id}"${id === "rotina" ? " open" : ""}>
      <summary><span class="aj-ic">${ICONE[id] || "•"}</span><b>${tit}</b><span class="sub"> · ${serve}</span></summary>
      <div class="aj-corpo">
        <p><b>Para que serve:</b> ${serve}</p>
        <p><b>Quando usar:</b> ${quando}</p>
        <ol>${passos.map((x) => `<li>${x}</li>`).join("")}</ol>
        ${atencao ? `<p class="aj-atencao">⚠ ${atencao}</p>` : ""}
        ${id !== "rotina" ? `<p><button class="link" data-ir="${id === "documentos" ? "documentos" : id}">Abrir a aba ${tit} ›</button></p>` : ""}
      </div>
    </details>`;
  el.innerHTML = `
    <div class="titulo-pagina com-acoes">
      <div>
        <h1>Passo a passo</h1>
        <p class="sub">Como usar cada aba do E-loggia. Comece pela <b>Rotina do dia</b>. Clique no nome da aba para abrir as instruções.</p>
      </div>
      <div class="acoes-robo">
        <input id="aj-busca" type="search" placeholder="Procurar (ex.: nova data, SSW, ocorrência)">
        <button id="aj-abrir" class="btn contorno" type="button">Abrir tudo</button>
        <button id="aj-imprimir" class="btn contorno" type="button">Imprimir / PDF</button>
      </div>
    </div>
    ${A.filter((x) => !["alterar", "barrar", "nl"].includes(x[0])).map(sec).join("")}`;   // Brenda 10/12: telas dos robôs fora
  const busca = el.querySelector("#aj-busca");
  busca.addEventListener("input", () => {
    const q = busca.value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
    el.querySelectorAll(".aj-sec").forEach((d) => { const t = d.textContent.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); const ok = !q || t.includes(q); d.hidden = !ok; if (q && ok) d.open = true; });
  });
  el.querySelector("#aj-abrir").addEventListener("click", (e) => { const abrir = e.target.textContent === "Abrir tudo"; el.querySelectorAll(".aj-sec").forEach((d) => (d.open = abrir)); e.target.textContent = abrir ? "Fechar tudo" : "Abrir tudo"; });
  el.querySelector("#aj-imprimir").addEventListener("click", () => { el.querySelectorAll(".aj-sec").forEach((d) => (d.open = true)); setTimeout(() => window.print(), 100); });
  el.addEventListener("click", (e) => { const b = e.target.closest("[data-ir]"); if (!b) return; const m = document.querySelector(`.menu-item[data-pagina="${b.dataset.ir}"]`); if (m) m.click(); });
  // botão "❔" do topo: abre o passo a passo já na aba em que a pessoa está
  window.__abrirAjuda = (pag) => { const m = document.querySelector('.menu-item[data-pagina="ajuda"]'); if (m) m.click();
    const d = el.querySelector(`.aj-sec[data-aj="${pag === "ocorrencias" || pag === "divtp" ? "alterar" : pag}"]`); if (d) { d.open = true; setTimeout(() => d.scrollIntoView({ behavior: "smooth", block: "start" }), 50); } };
})();
