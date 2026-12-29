import { contar, criar, formatarDuracao, nomeDoMes } from './base.js';
import { chamar } from './banco.js';
import { mostrarSecao, numero, vazio } from './secoes.js';

const PERIODOS = [['30', 'Últimos 30 dias'], ['90', 'Últimos 90 dias'], ['365', 'Último ano'], ['', 'Desde o início']];
const espera = (segundos) => (segundos === null ? '—' : formatarDuracao(segundos * 1000));
export const formatarNota = (nota) => Number(nota).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

let dias = '90';

/** Barras de uma cor só, com o valor escrito ao lado do nome */
function barras(linhas) {
    const maior = Math.max(...linhas.map(({ valor }) => valor), 1);
    return criar('ul', { class: 'barras' }, ...linhas.map(({ nome, valor, texto }) => {
        const barra = criar('span', { class: 'barra' });
        barra.style.width = `${(valor / maior) * 100}%`;
        return criar('li', { class: 'barra-linha' }, criar('span', { class: 'rotulo' }, nome), criar('span', { class: 'valor' }, texto), barra);
    }));
}

function tabelaDeAtendentes(atendentes) {
    const cabecalho = ['Atendente', 'Tickets', 'Primeira resposta', 'Nota média'];
    return criar('table', { class: 'tabela' },
        criar('thead', {}, criar('tr', {}, ...cabecalho.map((nome) => criar('th', { scope: 'col' }, nome)))),
        criar('tbody', {}, ...atendentes.map((pessoa) => criar('tr', {},
            criar('th', { scope: 'row' }, pessoa.nome || pessoa.id),
            criar('td', { 'data-nome': cabecalho[1] }, String(pessoa.tickets)),
            criar('td', { 'data-nome': cabecalho[2] }, espera(pessoa.espera)),
            criar('td', { 'data-nome': cabecalho[3] }, pessoa.avaliacoes ? `★ ${formatarNota(pessoa.nota)} (${pessoa.avaliacoes})` : 'sem avaliação')))));
}

export async function abrirDesempenho() {
    const dados = await chamar('portal_desempenho', { dias: dias ? Number(dias) : null });
    const seletor = criar('select', { 'aria-label': 'Período' }, ...PERIODOS.map(([valor, nome]) => criar('option', { value: valor }, nome)));
    seletor.value = dias;
    seletor.addEventListener('change', () => { dias = seletor.value; abrirDesempenho(); });
    const filtros = criar('div', { class: 'filtros' }, criar('label', {}, 'Período ', seletor));

    const cabecalho = { titulo: 'Desempenho', resumo: contar(dados.tickets, 'ticket encerrado', 'tickets encerrados') };
    if (dados.tickets === 0) return mostrarSecao(cabecalho, filtros, vazio('Nenhum ticket encerrado neste período.'));

    const comEspera = dados.meses.filter((mes) => mes.espera !== null);
    mostrarSecao(cabecalho, filtros,
        criar('ul', { class: 'numeros' },
            numero(espera(dados.espera), 'até a primeira resposta', { detalhe: `metade dos tickets esperou menos que isso (${dados.com_resposta} medidos)` }),
            numero(espera(dados.duracao), 'da abertura ao encerramento', { detalhe: 'metade durou menos que isso' }),
            numero(dados.avaliacoes ? `★ ${formatarNota(dados.nota)}` : '—', 'nota média', { detalhe: dados.avaliacoes ? contar(dados.avaliacoes, 'avaliação', 'avaliações') : 'ninguém avaliou ainda' })),
        criar('div', { class: 'duas-colunas' },
            criar('section', {}, criar('h2', {}, 'Tickets por mês'),
                barras(dados.meses.map((mes) => ({ nome: nomeDoMes(mes.mes), valor: mes.tickets, texto: String(mes.tickets) })))),
            criar('section', {}, criar('h2', {}, 'Espera pela primeira resposta, por mês'),
                comEspera.length > 0
                    ? barras(comEspera.map((mes) => ({ nome: nomeDoMes(mes.mes), valor: mes.espera, texto: espera(mes.espera) })))
                    : vazio('Ainda sem tempos medidos.'))),
        criar('section', {}, criar('h2', {}, 'Por atendente'),
            dados.atendentes.length > 0 ? tabelaDeAtendentes(dados.atendentes) : vazio('Ainda não há atendentes identificados neste período.')));
}
