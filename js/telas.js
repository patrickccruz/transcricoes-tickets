import { $, criar, estado } from './base.js';

export const telaAtual = () => document.body.dataset.tela;

export function trocarTela(tela) {
    document.body.dataset.tela = tela;
    $('tela-aviso').hidden = tela !== 'aviso';
    $('portal').hidden = tela === 'aviso';
}

export function mostrarCarregando(texto) {
    $('texto-carregando').textContent = texto;
    $('carregando').hidden = false;
    $('aviso').hidden = true;
    trocarTela('aviso');
}

export function mostrarAviso({ titulo, texto, erro = false, acoes = [], estilo = 'btn-principal' }) {
    $('aviso-titulo').textContent = titulo;
    $('aviso-texto').textContent = texto;
    $('aviso').classList.toggle('erro', erro);
    $('aviso-acoes').replaceChildren(...acoes.map(([rotulo, aoClicar], indice) =>
        criar('button', { type: 'button', class: indice === 0 ? `btn ${estilo}` : 'btn', aoClicar }, rotulo)));
    $('carregando').hidden = true;
    $('aviso').hidden = false;
    trocarTela('aviso');
    $('aviso').focus();
}

export function mostrarFalhaDeConexao(tentarDeNovo) {
    mostrarAviso({
        titulo: 'Erro de conexão',
        texto: 'Não foi possível falar com o banco de dados. Verifique sua internet e tente de novo. Isso não significa que o ticket foi apagado.',
        erro: true,
        acoes: [['Tentar novamente', tentarDeNovo]]
    });
}

const limpezas = [];
/** Registra o que cada tela precisa apagar quando a pessoa sai da conta */
export const aoLimpar = (funcao) => limpezas.push(funcao);

export function limparDados() {
    estado.usuario = null;
    estado.pedido++;
    for (const limpar of limpezas) limpar();
}
