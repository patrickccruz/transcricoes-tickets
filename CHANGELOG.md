# Histórico de versões do portal

O formato segue o [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e os números seguem o
[Versionamento Semântico](https://semver.org/lang/pt-BR/). As versões até a 1.1.0 foram organizadas depois, a partir do
histórico de alterações.

## [2.1.0] - 2026-12-30

### Adicionado
- **Saúde dos três bots:** situação, resposta do Discord, memória, versão e integridade de cada um, com botão para reiniciar.
- **Comandos da Cidade e da Polícia:** oficiais, anúncios, mensagens como o bot, limpeza de canal e acesso a canais.
- Escolha do canal em uma lista, só com os que a pessoa vê no Discord.
- Busca nos comandos e no histórico.
- Explicação de cada comando e do que cada parte do painel libera.
- Contagem de caracteres nos textos longos.

### Alterado
- Os comandos ficam separados por bot. As partes **Moderação** e **Oficiais** do painel passam a se chamar **Cidade** e **Polícia**.
- Trocar de comando e voltar não apaga o que foi digitado.
- O painel avisa antes do envio quando o bot daquele comando está parado.
- A tela de saúde não fecha mais o que estava aberto ao se atualizar.

### Corrigido
- Depois de um envio, a pessoa escolhida em um campo opcional podia ir junto no comando seguinte sem aparecer na tela.

## [2.0.0] - 2026-12-29

### Adicionado
- **Tickets abertos:** cada pessoa acompanha os seus; a equipe vê todos, e quem administra atende por ali.
- **Busca dentro de todas as conversas**, sem diferenciar acentos, que abre direto na mensagem.
- **Avaliação do atendimento**, de 1 a 5, com comentário.
- Para a equipe: etiquetas, anotações internas e os outros tickets da mesma pessoa.
- **Desempenho:** tempo da primeira resposta, duração e nota, por mês e por atendente.
- **Oficiais:** ficha com promoções, sanções, prêmios e ausências. Cada oficial vê a própria.
- **Painel de administração:** saúde do bot, erros, comandos, histórico e acessos.
- Aviso com o motivo quando o acesso de uma conta está bloqueado.
- Número de versão, este histórico, instruções no repositório e comando único para os testes (`npm test`).

### Alterado
- Menu no topo com as partes que cada conta pode usar.
- As conversas antigas abrem mais rápido: as imagens deixaram de vir dentro do texto.

## [1.1.0] - 2026-12-29

### Adicionado
- Filtros por tipo, período e pessoa, e escolha da ordem da lista.
- Tipo, número do ticket e nomes das pessoas na lista, no lugar dos números de identificação.
- Resumo dos atendimentos para a equipe.
- Busca dentro da conversa com destaque dos resultados, sem diferenciar acentos.
- Filtro da conversa por pessoa.
- Galeria com as imagens e os arquivos do ticket.
- Link que abre a conversa em uma mensagem específica.
- Download da conversa em texto.

### Alterado
- Visual novo, com a marca do servidor.

## [1.0.0] - 2026-12-29

### Adicionado
- Entrada com a conta do Discord.
- Lista dos tickets encerrados, com busca e páginas.
- Mensagens claras quando o ticket não existe, a conta não tem acesso ou a conexão falha.
- Uso pelo celular.
- Testes automáticos.

### Alterado
- Fontes e bibliotecas servidas pelo próprio site.

### Segurança
- Cada pessoa vê só os próprios tickets; a equipe vê todos.
- Imagens e arquivos abrem por links temporários.
- O conteúdo da conversa é exibido isolado do restante da página.

## [0.2.0] - 2026-04-23

### Adicionado
- Painel lateral com os dados do ticket e os participantes.
- Pesquisa de mensagens e botão de impressão.

### Alterado
- Visual parecido com o do Discord.

### Corrigido
- Exibição da data de fechamento e avisos de erro mais detalhados.

## [0.1.0] - 2026-04-13

### Adicionado
- Primeira página para abrir a transcrição de um ticket pelo link.
