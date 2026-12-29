import { TIPOS, avisar, contar, criar, estado, formatarData, formatarDuracao, meuId } from './base.js';
import { chamar } from './banco.js';
import { criarFormulario, enviarComando, mostrarResultado } from './comandos.js';
import { botao, confirmar, mostrarSecao, podeUsar, repetir, vazio } from './secoes.js';

const SERVIDOR = '1162751839507320964';
const ATUALIZACAO_MS = 20 * 1000;
let abertoNaTela = null; // canal do ticket com a conversa à mostra

const desde = (data) => formatarDuracao(Date.now() - new Date(data));

function situacaoDe(ticket) {
    if (ticket.inatividade === -1) return ['neutro', 'Fechando'];
    if (ticket.em_transferencia) return ['aviso', 'Em transferência'];
    if (ticket.esperando) return ['erro', `Esperando há ${desde(ticket.aberto_em)}`];
    if (ticket.inatividade > 0) return ['aviso', 'Sem resposta de quem abriu'];
    return ['ok', 'Em atendimento'];
}

function criarCartao(ticket) {
    const { emoji, rotulo } = TIPOS[ticket.categoria] ?? { emoji: '🎫', rotulo: 'Ticket' };
    const [situacao, texto] = situacaoDe(ticket);
    const pessoa = (id, nome) => (id === meuId() ? 'você' : nome || id);
    const conversa = criar('div', { class: 'conversa-aberta', hidden: '' });
    const acoes = criar('div', { class: 'cartao-acoes' },
        criar('a', { class: 'btn btn-pequeno', href: `https://discord.com/channels/${SERVIDOR}/${ticket.canal}`, target: '_blank', rel: 'noopener noreferrer' }, 'Abrir no Discord'));
    if (podeUsar('tickets')) {
        acoes.prepend(botao('Ver conversa', () => alternarConversa(ticket, conversa), { 'aria-expanded': 'false', classe: 'btn btn-pequeno ver-conversa' }));
        acoes.append(...criarAcoes(ticket));
    }
    return criar('li', { class: 'cartao', 'data-canal': ticket.canal },
        criar('div', { class: 'cartao-topo' },
            criar('h2', {}, criar('span', { class: 'emoji', 'aria-hidden': 'true' }, emoji), `${rotulo} ${ticket.numero ?? ''}`),
            criar('span', { class: 'situacao', 'data-situacao': situacao }, texto)),
        criar('dl', { class: 'dados' },
            criar('div', {}, criar('dt', {}, 'Aberto por'), criar('dd', {}, pessoa(ticket.autor_id, ticket.autor))),
            criar('div', {}, criar('dt', {}, 'Aberto em'), criar('dd', {}, formatarData(ticket.aberto_em))),
            criar('div', {}, criar('dt', {}, 'Atendente'), criar('dd', {}, ticket.atendente_id ? pessoa(ticket.atendente_id, ticket.atendente) : 'ninguém ainda')),
            criar('div', {}, criar('dt', {}, 'Primeira resposta'), criar('dd', {}, ticket.primeira_resposta_em
                ? `em ${formatarDuracao(new Date(ticket.primeira_resposta_em) - new Date(ticket.aberto_em))}` : 'ainda não'))),
        acoes, conversa);
}

/** Pede ao bot e atualiza a lista. O resultado aparece em um aviso rápido. */
async function agir(acao, dados) {
    const resposta = await enviarComando('tickets', acao, dados);
    avisar([resposta.titulo, resposta.texto].filter(Boolean).join(' — '));
    await atualizar();
    return resposta;
}

function criarAcoes(ticket) {
    const { canal } = ticket;
    const nome = `${TIPOS[ticket.categoria]?.rotulo ?? 'Ticket'} ${ticket.numero ?? ''}`.trim();
    const acoes = [];
    if (ticket.inatividade === -1) return acoes;
    if (ticket.esperando) acoes.push(botao('Assumir', () => agir('assumir', { canal })));
    else if (!ticket.em_transferencia) {
        acoes.push(botao('Soltar', () => agir('soltar', { canal })));
        acoes.push(botao('Transferir', (evento) => pedirTransferencia(ticket, evento.currentTarget)));
    }
    acoes.push(botao('Fechar', async () => {
        const sim = await confirmar({ titulo: `Fechar ${nome}?`, texto: 'A conversa é salva no portal e o canal é apagado do Discord.', linhas: [['Aberto por', ticket.autor || ticket.autor_id]], rotulo: 'Fechar ticket' });
        if (sim) await agir('fechar', { canal });
    }, { classe: 'btn btn-pequeno btn-perigo' }));
    return acoes;
}

function pedirTransferencia(ticket, origem) {
    const cartao = origem.closest('.cartao');
    cartao.querySelector('.transferencia')?.remove();
    const formulario = criarFormulario({
        campos: [{ nome: 'usuario', tipo: 'User', obrigatorio: true, descricao: 'Quem vai assumir o ticket' }],
        rotulo: 'Enviar convite',
        aoEnviar: async (dados) => { await agir('transferir', { canal: ticket.canal, ...dados }); }
    });
    formulario.classList.add('transferencia');
    origem.closest('.cartao-acoes').after(formulario);
    formulario.querySelector('input')?.focus();
}

function criarMensagem(mensagem) {
    return criar('li', mensagem.bot ? { class: 'do-bot' } : {},
        criar('b', {}, mensagem.autor), criar('time', { datetime: mensagem.em }, formatarData(mensagem.em)),
        ...(mensagem.texto ? [criar('p', {}, mensagem.texto)] : []),
        ...mensagem.anexos.map((anexo) => criar('a', { href: anexo.url, target: '_blank', rel: 'noopener noreferrer' }, `📎 ${anexo.nome}`)));
}

async function alternarConversa(ticket, destino) {
    const interruptor = destino.closest('.cartao').querySelector('.ver-conversa');
    const abrir = destino.hidden;
    abertoNaTela = abrir ? ticket.canal : null;
    destino.hidden = !abrir;
    interruptor.setAttribute('aria-expanded', String(abrir));
    if (!abrir) return;
    destino.replaceChildren(vazio('Buscando a conversa no Discord...'));
    await lerConversa(ticket, destino);
}

async function lerConversa(ticket, destino) {
    let resposta;
    try {
        resposta = await enviarComando('tickets', 'ler', { canal: ticket.canal });
    } catch (erro) {
        destino.replaceChildren(vazio(erro.message));
        return;
    }
    if (!resposta.mensagens) {
        destino.replaceChildren(mostrarResultado(resposta));
        return;
    }
    const lista = criar('ul', { class: 'mensagens' }, ...resposta.mensagens.map(criarMensagem));
    destino.replaceChildren(lista, criarFormulario({
        campos: [{ nome: 'mensagem', tipo: 'String', obrigatorio: true, longo: true, maximo: 1500, descricao: 'Resposta enviada no canal do ticket, com o seu nome' }],
        rotulo: 'Responder',
        aoEnviar: async (dados) => {
            const envio = await enviarComando('tickets', 'responder', { canal: ticket.canal, ...dados });
            avisar(envio.texto || envio.titulo);
            if (envio.situacao === 'concluido') await lerConversa(ticket, destino);
        }
    }));
    lista.scrollTop = lista.scrollHeight;
}

async function atualizar() {
    // Com uma conversa ou um formulário aberto, redesenhar apagaria o que a pessoa está lendo ou escrevendo
    if (abertoNaTela || document.querySelector('.transferencia, .janela')) return;
    const tickets = await chamar('portal_abertos');
    const esperando = tickets.filter((ticket) => ticket.esperando).length;
    const resumo = tickets.length === 0 ? '' : `${contar(tickets.length, 'ticket', 'tickets')}${esperando ? `, ${esperando} sem atendente` : ''}`;
    mostrarSecao({ titulo: estado.conta.equipe ? 'Tickets abertos' : 'Meus tickets abertos', resumo },
        tickets.length > 0 ? criar('ul', { class: 'cartoes' }, ...tickets.map(criarCartao))
            : vazio(estado.conta.equipe ? 'Nenhum ticket aberto agora.' : 'Você não tem nenhum ticket aberto. Para abrir um, use a Central de Tickets no Discord.'));
}

export async function abrirAbertos() {
    await atualizar();
    repetir(atualizar, ATUALIZACAO_MS);
}
