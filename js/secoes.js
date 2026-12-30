import { $, avisar, criar, criarIcone, estado, parametros } from './base.js';
import { chamar } from './banco.js';
import { sair } from './conta.js';
import { aoLimpar, mostrarAviso, telaAtual, trocarTela } from './telas.js';

const SECOES = [
    { nome: '', titulo: 'Tickets', liberada: () => true },
    { nome: 'abertos', titulo: 'Abertos', liberada: () => true },
    { nome: 'desempenho', titulo: 'Desempenho', liberada: (conta) => conta.equipe },
    { nome: 'oficiais', titulo: 'Oficiais', liberada: (conta) => conta.oficiais },
    { nome: 'painel', titulo: 'Painel', liberada: (conta) => conta.areas?.length > 0 || conta.dono }
];

export const secaoPedida = (parametros.get('ver') || '').trim();
const SEM_CONTA = { equipe: false, dono: false, areas: null, oficiais: null, bloqueio: null };

/** O que a conta pode ver. Sem resposta do banco, o portal funciona só com os tickets. */
export async function carregarConta() {
    try {
        estado.conta = { ...SEM_CONTA, ...await chamar('portal_conta') };
    } catch {
        estado.conta = SEM_CONTA;
    }
    desenharSecoes();
    return estado.conta;
}

export const podeUsar = (area) => Boolean(estado.conta?.dono || estado.conta?.areas?.includes(area));

function desenharSecoes() {
    const visiveis = SECOES.filter(({ liberada }) => liberada(estado.conta));
    $('secoes').replaceChildren(...visiveis.map(({ nome, titulo }) => {
        const link = criar('a', { href: nome ? `?ver=${nome}` : './' }, titulo);
        if (nome === secaoPedida && !parametros.has('id')) link.setAttribute('aria-current', 'page');
        return link;
    }));
}

export const secaoLiberada = (nome) => SECOES.some((secao) => secao.nome === nome && secao.liberada(estado.conta));

/** Mostra uma tela feita só com criar(): título, resumo e conteúdo. */
export function mostrarSecao({ titulo, resumo = '', acoes = [] }, ...conteudo) {
    document.title = `${titulo} | UiN`;
    $('secao').replaceChildren(
        criar('div', { class: 'lista-topo' },
            criar('h1', { tabindex: '-1' }, titulo), criar('p', { id: 'secao-resumo', role: 'status' }, resumo),
            ...(acoes.length > 0 ? [criar('div', { class: 'secao-acoes' }, ...acoes)] : [])),
        ...conteudo
    );
    trocarTela('secao');
}

export function mostrarBloqueio({ motivo, termina_em: fim }) {
    const ate = fim ? ` O bloqueio termina em ${new Date(fim).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' })}.` : '';
    mostrarAviso({
        titulo: 'Acesso bloqueado', texto: `A staff bloqueou esta conta no portal. Motivo: ${motivo.replace(/[.\s]+$/, '')}.${ate}`,
        erro: true, acoes: [['Sair', () => sair()]]
    });
}

/* ---------- Peças comuns das telas ---------- */

const ICONES = { ok: '✓', aviso: '!', erro: '✕', neutro: '–' };

/** Situação com ícone e palavras: a cor nunca aparece sozinha. */
export const marca = (situacao, texto) => criar('span', { class: 'situacao', 'data-situacao': situacao }, criar('i', { 'aria-hidden': 'true' }, ICONES[situacao]), texto);

export const vazio = (texto) => criar('p', { class: 'vazio' }, texto);

export function botao(texto, aoClicar, { classe = 'btn btn-pequeno', icone, ...atributos } = {}) {
    const elemento = criar('button', { type: 'button', class: classe, aoClicar, ...atributos }, texto);
    if (icone) elemento.prepend(criarIcone(icone));
    return elemento;
}

/** Número em destaque com o nome embaixo. `situacao` colore a borda e nunca aparece sem texto. */
export function numero(valor, nome, { situacao, detalhe } = {}) {
    const partes = [criar('b', {}, valor), criar('span', {}, nome)];
    if (detalhe) partes.push(criar('small', {}, detalhe));
    return criar('li', situacao ? { 'data-situacao': situacao } : {}, ...partes);
}

/** Pergunta em uma janela. Resolve com true ou false. */
export function confirmar({ titulo, texto, linhas = [], rotulo = 'Confirmar' }) {
    return new Promise((resolver) => {
        const janela = criar('dialog', { class: 'janela', 'aria-labelledby': 'janela-titulo' });
        const responder = (valor) => { janela.close(); janela.remove(); resolver(valor); };
        janela.append(
            criar('h2', { id: 'janela-titulo' }, titulo), ...(texto ? [criar('p', {}, texto)] : []),
            criar('dl', { class: 'janela-linhas' }, ...linhas.map(([nome, valor]) => criar('div', {}, criar('dt', {}, nome), criar('dd', {}, valor)))),
            criar('div', { class: 'janela-acoes' },
                botao('Cancelar', () => responder(false), { classe: 'btn' }),
                botao(rotulo, () => responder(true), { classe: 'btn btn-perigo' }))
        );
        janela.addEventListener('cancel', () => responder(false));
        document.body.append(janela);
        janela.showModal();
    });
}

/** Repete a tarefa enquanto a tela estiver aberta e visível. */
export function repetir(tarefa, intervaloMs) {
    let ocupada = false;
    const relogio = setInterval(async () => {
        if (telaAtual() !== 'secao' || document.hidden || ocupada) return;
        ocupada = true;
        try {
            await tarefa();
        } catch (erro) {
            avisar(erro.message);
        } finally {
            ocupada = false;
        }
    }, intervaloMs);
    aoLimpar(() => clearInterval(relogio));
}

aoLimpar(() => {
    estado.conta = null;
    $('secoes').replaceChildren();
    $('secao').replaceChildren();
    for (const janela of document.querySelectorAll('.janela')) janela.remove();
});
