import { avisar, contar, criar, formatarData, formatarDuracao } from './base.js';
import { comBotao } from './banco.js';
import { enviarComando } from './comandos.js';
import { criarGrafico } from './grafico.js';
import { botao, confirmar, marca, numero, podeUsar } from './secoes.js';

const SINAL_VALIDO_MS = 2 * 60 * 1000; // o mesmo limite de painel_enviar no banco
const NOMES_SITUACAO = { ok: 'Certo', aviso: 'Atenção', erro: 'Com problema' };
const DA = { cidade: 'da Cidade', policia: 'da Polícia' };

/* ---------- Leitura ---------- */

export const NOMES_SINAL = { ok: 'no ar', aviso: 'desligado', erro: 'fora do ar', neutro: 'sem informação' };

/** "UNI-Bot: fora do ar há 10 min" */
export const descreverSinal = ({ titulo, sinal: { texto } }) => `${titulo}: ${texto.charAt(0).toLowerCase()}${texto.slice(1)}`;

function lerSinal({ no_ar: noAr, iniciado_em: inicio, visto_em: visto, encerramento }, agora) {
    if (!visto) return { situacao: 'neutro', texto: 'Ainda não enviou nenhum sinal' };
    if (noAr) return { situacao: 'ok', texto: `No ar há ${formatarDuracao(agora - new Date(inicio))}` };
    const parado = formatarDuracao(agora - new Date(visto));
    return encerramento ? { situacao: 'aviso', texto: `Desligado há ${parado}: ${encerramento}` } : { situacao: 'erro', texto: `Fora do ar há ${parado}` };
}

/**
 * Os bots, com a situação de cada um. O relógio do banco vale para as contas: o do computador da pessoa pode estar errado.
 * Só o UNI-Bot fala com o site. Com ele parado, o que se sabe dos outros é antigo e não é mostrado como atual.
 */
export function lerBots({ estado, agora: agoraDoBanco }) {
    const agora = new Date(agoraDoBanco);
    const { dados: { bots: outros = [], ...dados } = {}, catalogo: _, ...sinal } = estado ?? {};
    const principal = { ...dados, ...sinal, bot: 'uni-bot', titulo: 'UNI-Bot', no_ar: Boolean(estado) && !estado.encerramento && agora - new Date(estado.visto_em) <= SINAL_VALIDO_MS };
    return [principal, ...outros].map((bot) => ({
        ...bot,
        sinal: bot === principal || principal.no_ar ? lerSinal(bot, agora) : { situacao: 'neutro', texto: 'Sem informação enquanto o UNI-Bot estiver parado' },
        itens: [...bot.verificacoes?.itens ?? []].sort((a, b) => 'erro aviso ok'.indexOf(a.situacao) - 'erro aviso ok'.indexOf(b.situacao))
    }));
}

const PIOR = ['erro', 'aviso', 'neutro'];

/** Uma frase para o topo do painel. */
export function resumirBots(bots) {
    const [principal] = bots;
    if (bots.length === 1 || principal.sinal.situacao !== 'ok') {
        const semComandos = principal.sinal.situacao === 'ok' ? '' : '. Os comandos do painel dependem dele';
        return { ...principal.sinal, texto: `${descreverSinal(principal)}${semComandos}` };
    }
    const parados = bots.filter(({ sinal }) => sinal.situacao !== 'ok');
    if (parados.length === 0) return { situacao: 'ok', texto: `Os ${bots.length} bots estão no ar` };
    return { situacao: PIOR.find((pior) => parados.some(({ sinal }) => sinal.situacao === pior)), texto: `${bots.length - parados.length} de ${bots.length} bots no ar. Parado: ${parados.map(({ titulo }) => titulo).join(' e ')}` };
}

const comProblema = (itens) => itens.filter(({ situacao }) => situacao !== 'ok');

function resumirItens(itens) {
    if (itens.length === 0) return 'Ainda não verificada';
    const problemas = comProblema(itens).length;
    return problemas ? `${problemas} de ${itens.length} itens ${problemas === 1 ? 'pede' : 'pedem'} atenção` : contar(itens.length, 'item certo', 'itens certos');
}

/* ---------- Tela ---------- */

/** Refaz a tela sem tirar o foco de quem usa o teclado. */
function trocarConteudo(corpo, ...partes) {
    const foco = corpo.contains(document.activeElement) ? document.activeElement.dataset.foco : null;
    corpo.replaceChildren(...partes);
    if (foco) corpo.querySelector(`[data-foco="${foco}"]`)?.focus({ preventScroll: true });
}

const abertos = new Map(); // bot -> o que a pessoa escolheu: detalhes abertos ou fechados

/** recarregar() busca a situação de novo e redesenha esta tela */
export function desenharSaude(corpo, { inicio, recarregar }) {
    if (corpo.querySelector('button:disabled')) return; // há um pedido em andamento
    const { medicoes, erros, avisos, abertos: tickets, esperando, bloqueios } = inicio;
    const bots = lerBots(inicio);
    const problemas = bots.reduce((soma, { itens }) => soma + comProblema(itens).length, 0);

    const pedir = (origem, acao) => comBotao(origem, async () => {
        const resposta = await enviarComando('manutencao', acao, {});
        avisar(resposta.texto || resposta.titulo);
        return true;
    }).then((feito) => { if (feito) recarregar().catch((erro) => avisar(erro.message)); });

    const reiniciar = ({ bot, titulo }) => botao('Reiniciar', async ({ currentTarget }) => {
        const nome = DA[bot] ? `o bot ${DA[bot]}` : titulo;
        if (await confirmar({ titulo: `Reiniciar ${nome}?`, texto: 'Ele fica cerca de 20 segundos fora do ar.', rotulo: 'Reiniciar' })) pedir(currentTarget, DA[bot] ? `reiniciar_${bot}` : 'reiniciar');
    }, { 'aria-label': `Reiniciar ${titulo}`, 'data-foco': `reiniciar-${bot}` });

    trocarConteudo(corpo,
        criar('ul', { class: 'numeros' },
            numero(String(erros), erros === 1 ? 'erro em aberto' : 'erros em aberto', { situacao: erros ? 'erro' : 'ok', detalhe: avisos ? `e ${contar(avisos, 'aviso', 'avisos')}` : 'nenhum aviso' }),
            numero(String(problemas), problemas === 1 ? 'item pede atenção' : 'itens pedem atenção', { situacao: problemas ? 'erro' : 'ok', detalhe: 'na integridade dos bots' }),
            numero(String(tickets), tickets === 1 ? 'ticket aberto' : 'tickets abertos', { situacao: esperando ? 'aviso' : undefined, detalhe: esperando ? `${esperando} sem atendente` : 'todos com atendente' }),
            numero(String(bloqueios), bloqueios === 1 ? 'pessoa bloqueada' : 'pessoas bloqueadas')),
        criar('section', {}, criar('h2', {}, 'Bots'),
            criar('table', { class: 'tabela' },
                criar('thead', {}, criar('tr', {}, ...['Bot', 'Situação', 'Resposta do Discord', 'Memória', 'Versão'].map((nome) => criar('th', { scope: 'col' }, nome)),
                    ...(podeUsar('manutencao') ? [criar('td')] : []))),
                criar('tbody', {}, ...bots.map((bot) => {
                    const atual = bot.sinal.situacao === 'ok';
                    return criar('tr', {}, criar('th', { scope: 'row' }, bot.titulo),
                        criar('td', { 'data-nome': 'Situação' }, marca(bot.sinal.situacao, bot.sinal.texto)),
                        criar('td', { 'data-nome': 'Resposta do Discord' }, atual && bot.ping ? `${bot.ping} ms` : '—'),
                        criar('td', { 'data-nome': 'Memória' }, atual && bot.memoria ? `${bot.memoria} MB` : '—'),
                        criar('td', { 'data-nome': 'Versão' }, [bot.versao, bot.commit && `(${bot.commit})`].filter(Boolean).join(' ') || '—'),
                        ...(podeUsar('manutencao') ? [criar('td', { class: 'tabela-acao' }, ...(atual ? [reiniciar(bot)] : []))] : []));
                })))),
        criar('section', {},
            criar('div', { class: 'secao-titulo' }, criar('h2', {}, 'Integridade'), criar('small', {}, 'conferida a cada 15 minutos'),
                ...(podeUsar('manutencao') ? [botao('Verificar agora', ({ currentTarget }) => pedir(currentTarget, 'verificar'), { 'data-foco': 'verificar' })] : [])),
            criar('ul', { class: 'erros' }, ...bots.map((bot) => criar('li', {}, criarDetalhes(bot))))),
        criar('div', { class: 'duas-colunas' },
            criarGrafico({ titulo: 'Resposta do Discord ao UNI-Bot, 24 horas', unidade: 'ms', pontos: medicoes.map(([em, ping]) => [em, ping]) }),
            criarGrafico({ titulo: 'Memória do UNI-Bot, 24 horas', unidade: 'MB', pontos: medicoes.map(([em, , memoria]) => [em, memoria]) }))
    );
}

function criarDetalhes(bot) {
    const { itens, verificacoes } = bot;
    const detalhes = criar('details', { class: 'erro' },
        criar('summary', { 'data-foco': `detalhes-${bot.bot}`, aoClicar: () => abertos.set(bot.bot, !detalhes.open) },
            marca(itens[0]?.situacao ?? 'neutro', NOMES_SITUACAO[itens[0]?.situacao] ?? 'Sem dados'),
            criar('span', { class: 'erro-texto' }, criar('b', {}, bot.titulo), criar('span', {}, resumirItens(itens))),
            criar('span', { class: 'erro-vezes' }, criar('small', {}, verificacoes?.feita_em ? formatarData(verificacoes.feita_em) : ''))),
        criar('ul', { class: 'verificacoes' }, ...itens.map(({ nome, situacao, detalhe }) =>
            criar('li', {}, marca(situacao, NOMES_SITUACAO[situacao]), criar('b', {}, nome), criar('span', {}, detalhe)))),
        criar('dl', { class: 'dados' }, ...[
            ['Ligado em', bot.iniciado_em && formatarData(bot.iniciado_em)], ['Comandos carregados', bot.comandos], ['Node.js', bot.node], ['discord.js', bot.discordjs],
            ...(bot.servidores ?? []).map(({ nome, membros }) => [nome, contar(membros, 'membro', 'membros')])
        ].filter(([, valor]) => valor).map(([nome, valor]) => criar('div', {}, criar('dt', {}, nome), criar('dd', {}, String(valor))))));
    detalhes.open = abertos.get(bot.bot) ?? comProblema(itens).length > 0;
    return detalhes;
}
