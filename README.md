# Portal do UNI-Bot

Site onde cada pessoa revê os atendimentos que teve por ticket nos servidores UiN. A entrada é com a conta do Discord.

**Endereço:** <https://patrickccruz.github.io/transcricoes-tickets/> · **Versão:** 2.1.0 · [Histórico de versões](CHANGELOG.md)

## O que dá para fazer

- **Quem abriu um ticket** acompanha os abertos, relê os encerrados, busca nas conversas, vê as imagens, imprime, baixa em texto e
  avalia o atendimento.
- **A equipe** vê todos os tickets, usa etiquetas e anotações internas e acompanha os números do atendimento.
- **Oficiais** consultam a própria ficha.
- **A administração** acompanha e comanda os três bots (UNI-Bot, Cidade e Polícia) pelo painel.

Cada conta só recebe do servidor o que pode ver.

## Como funciona

É um site estático, em HTML, CSS e JavaScript puros, sem etapa de montagem. O login e os dados vêm do Supabase, e quem os grava é o
UNI-Bot, que também repassa os comandos aos outros dois. As regras de acesso ficam no banco, não na página: a chave que aparece em `js/base.js` é pública por natureza e, sozinha, não
abre nada.

```
index.html      a página e a política de segurança
css/  js/       estilos e código, um arquivo por assunto
bibliotecas/    supabase-js e fontes, servidos pelo próprio site
testes/         testes no navegador, com o servidor simulado
```

## Testar

Precisa do [Node.js 24](https://nodejs.org/) e do Edge ou do Chrome. Não há o que instalar.

```bash
npm test
```

Os testes não usam a internet nem dados reais.

## Publicar

O GitHub Pages publica a branch `main` em cerca de um minuto. Uma versão que depende de mudança no banco só pode ser publicada
depois dela.

**Nunca envie para este repositório** transcrições, imagens de tickets, listas de pessoas ou a chave secreta do Supabase. Ele é público.

## Créditos

[supabase-js](https://github.com/supabase/supabase-js) (MIT) e as fontes [Inter](https://rsms.me/inter/) e
[Saira](https://github.com/Omnibus-Type/Saira) (SIL Open Font License 1.1).
