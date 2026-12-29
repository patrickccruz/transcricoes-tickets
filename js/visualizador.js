import { $, avisar, baixarArquivo, criar } from './base.js';

const janela = $('visualizador');
const foto = $('foto');
let imagens = [];
let atual = 0;
let verNaConversa = null;

/** imagens: [{ elemento, nome, origem }], em que elemento é a <img> da conversa */
export function abrirVisualizador(lista, indice, aoVerNaConversa) {
    imagens = lista;
    verNaConversa = aoVerNaConversa;
    mostrar(indice);
    janela.showModal();
}

function mostrar(indice) {
    atual = indice;
    const { elemento, nome, origem } = imagens[atual];
    foto.src = elemento.src;
    foto.alt = nome;
    $('foto-nome').textContent = imagens.length > 1 ? `${nome} (${atual + 1} de ${imagens.length})` : nome;
    $('foto-origem').textContent = origem;
    $('moldura').classList.remove('ampliada');
    $('btn-foto-anterior').disabled = atual === 0;
    $('btn-foto-proxima').disabled = atual === imagens.length - 1;
    $('btn-foto-anterior').hidden = $('btn-foto-proxima').hidden = imagens.length === 1;
}

const andar = (passo) => { if (imagens[atual + passo]) mostrar(atual + passo); };

export function fecharVisualizador() {
    janela.close();
    foto.removeAttribute('src');
}

function baixar() {
    const { elemento: { src }, nome } = imagens[atual];
    const [, tipo, dados] = src.match(/^data:(image\/[\w.+-]+);base64,(.+)$/) || [];
    if (dados) {
        baixarArquivo(new Blob([Uint8Array.from(atob(dados), (letra) => letra.charCodeAt(0))], { type: tipo }), nome);
    } else if (src.startsWith('https:')) {
        // download= faz o Storage entregar como arquivo; em outros endereços a imagem só abre
        criar('a', { href: `${src}&download=${encodeURIComponent(nome)}`, target: '_blank', rel: 'noopener noreferrer' }).click();
    } else {
        avisar('Não foi possível baixar esta imagem.');
    }
}

export function prepararVisualizador() {
    $('btn-foto-fechar').addEventListener('click', fecharVisualizador);
    $('btn-foto-anterior').addEventListener('click', () => andar(-1));
    $('btn-foto-proxima').addEventListener('click', () => andar(1));
    $('btn-foto-baixar').addEventListener('click', baixar);
    $('btn-foto-conversa').addEventListener('click', () => {
        const { elemento } = imagens[atual];
        fecharVisualizador();
        verNaConversa(elemento);
    });
    foto.addEventListener('click', () => $('moldura').classList.toggle('ampliada'));
    $('moldura').addEventListener('click', (evento) => { if (evento.target !== foto) fecharVisualizador(); });
    janela.addEventListener('keydown', (evento) => {
        if (evento.key === 'ArrowLeft') andar(-1);
        if (evento.key === 'ArrowRight') andar(1);
    });
}
