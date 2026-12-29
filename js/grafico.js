import { criar, formatarData } from './base.js';

const LARGURA = 560;
const ALTURA = 150;
const MARGEM = { cima: 10, direita: 8, baixo: 22, esquerda: 44 };
const FALHA_MS = 12 * 60 * 1000; // o bot mede a cada 5 min: um intervalo maior é tempo fora do ar
const HORA = { hour: '2-digit', minute: '2-digit' };

function svg(tag, atributos = {}, ...filhos) {
    const elemento = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [nome, valor] of Object.entries(atributos)) elemento.setAttribute(nome, valor);
    elemento.append(...filhos);
    return elemento;
}

/** Teto do eixo em número redondo: 1, 2 ou 5 vezes uma potência de 10 */
function arredondarTeto(maior) {
    const base = 10 ** Math.floor(Math.log10(Math.max(maior, 1)));
    return [1, 2, 5, 10].map((vezes) => vezes * base).find((teto) => teto >= maior);
}

/** Linha do tempo de uma medida, com o valor ao passar o mouse, tocar ou usar as setas. `pontos`: [[data, valor|null]] */
export function criarGrafico({ titulo, unidade, pontos }) {
    const validos = pontos.filter(([, valor]) => valor !== null).map(([em, valor]) => ({ em: Date.parse(em), valor }));
    const secao = criar('section', { class: 'grafico' }, criar('h2', {}, titulo));
    if (validos.length < 2) {
        secao.append(criar('p', { class: 'vazio' }, 'Ainda não há medições suficientes. O bot mede a cada 5 minutos.'));
        return secao;
    }

    const comeco = validos[0].em, fim = validos.at(-1).em;
    const teto = arredondarTeto(Math.max(...validos.map(({ valor }) => valor)));
    const x = (em) => MARGEM.esquerda + ((em - comeco) / (fim - comeco)) * (LARGURA - MARGEM.esquerda - MARGEM.direita);
    const y = (valor) => ALTURA - MARGEM.baixo - (valor / teto) * (ALTURA - MARGEM.cima - MARGEM.baixo);
    const caminho = validos.map(({ em, valor }, i) =>
        `${i === 0 || em - validos[i - 1].em > FALHA_MS ? 'M' : 'L'}${x(em).toFixed(1)} ${y(valor).toFixed(1)}`).join('');

    const guia = svg('line', { class: 'guia', y1: MARGEM.cima, y2: ALTURA - MARGEM.baixo, visibility: 'hidden' });
    const ponto = svg('circle', { class: 'ponto', r: 4, visibility: 'hidden' });
    const media = Math.round(validos.reduce((soma, { valor }) => soma + valor, 0) / validos.length);
    const maior = validos.reduce((a, b) => (b.valor > a.valor ? b : a));
    const resumo = `Média de ${media} ${unidade}; o maior foi ${maior.valor} ${unidade}, às ${formatarData(maior.em, HORA)}.`;
    const desenho = svg('svg', { viewBox: `0 0 ${LARGURA} ${ALTURA}`, role: 'img', tabindex: '0', 'aria-label': `${titulo}. ${resumo}` },
        ...[0, teto / 2, teto].flatMap((valor) => [
            svg('line', { class: 'grade', x1: MARGEM.esquerda, x2: LARGURA - MARGEM.direita, y1: y(valor), y2: y(valor) }),
            svg('text', { x: MARGEM.esquerda - 8, y: y(valor) + 4, 'text-anchor': 'end' }, String(valor))]),
        svg('text', { x: MARGEM.esquerda, y: ALTURA - 4 }, formatarData(comeco, HORA)),
        svg('text', { x: LARGURA - MARGEM.direita, y: ALTURA - 4, 'text-anchor': 'end' }, formatarData(fim, HORA)),
        svg('path', { class: 'linha', d: caminho }), guia, ponto);
    const legenda = criar('p', { class: 'dica', 'aria-live': 'polite' }, resumo);

    let atual = -1;
    const mostrar = (indice) => {
        atual = Math.max(0, Math.min(validos.length - 1, indice));
        const { em, valor } = validos[atual];
        for (const elemento of [guia, ponto]) elemento.setAttribute('visibility', 'visible');
        guia.setAttribute('x1', x(em));
        guia.setAttribute('x2', x(em));
        ponto.setAttribute('cx', x(em));
        ponto.setAttribute('cy', y(valor));
        legenda.textContent = `${formatarData(em, HORA)}: ${valor} ${unidade}`;
    };
    const esconder = () => {
        for (const elemento of [guia, ponto]) elemento.setAttribute('visibility', 'hidden');
        legenda.textContent = resumo;
        atual = -1;
    };
    desenho.addEventListener('pointermove', (evento) => {
        const caixa = desenho.getBoundingClientRect();
        const em = comeco + (((evento.clientX - caixa.left) / caixa.width) * LARGURA - MARGEM.esquerda) / (LARGURA - MARGEM.esquerda - MARGEM.direita) * (fim - comeco);
        mostrar(validos.reduce((melhor, item, i) => (Math.abs(item.em - em) < Math.abs(validos[melhor].em - em) ? i : melhor), 0));
    });
    desenho.addEventListener('pointerleave', esconder);
    desenho.addEventListener('blur', esconder);
    desenho.addEventListener('keydown', (evento) => {
        const passo = { ArrowRight: 1, ArrowLeft: -1 }[evento.key];
        if (!passo) return;
        evento.preventDefault();
        mostrar(atual === -1 ? validos.length - 1 : atual + passo);
    });
    secao.append(desenho, legenda);
    return secao;
}
