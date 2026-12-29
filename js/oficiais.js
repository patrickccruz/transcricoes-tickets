import { contar, criar, formatarData, parametros } from './base.js';
import { chamar } from './banco.js';
import { mostrarSecao, vazio } from './secoes.js';

const SO_DIA = { day: '2-digit', month: '2-digit', year: 'numeric' };
const TIPOS = {
    promocao: ['⬆️', 'Promoção'], rebaixamento: ['⬇️', 'Rebaixamento'], demissao: ['🚪', 'Desligamento'],
    sancao: ['⚖️', 'Sanção'], premio: ['🏅', 'Prêmio'], ausencia: ['🌴', 'Ausência']
};

let oficiais = [];
let escolhido = null;

const contarTipos = (registros) => Object.entries(TIPOS)
    .map(([tipo, [emoji, nome]]) => [`${emoji} ${nome}`, registros.filter((registro) => registro.tipo === tipo).length])
    .filter(([, total]) => total > 0).map(([nome, total]) => criar('li', {}, `${nome}: `, criar('b', {}, String(total))));

function criarRegistro(registro) {
    const [emoji, nome] = TIPOS[registro.tipo];
    const mudanca = registro.rank_novo ? `${registro.rank_anterior || 'Sem rank'} → ${registro.rank_novo}` : registro.detalhe || registro.rank_anterior;
    const vigente = registro.termina_em && new Date(registro.termina_em) > new Date();
    const rodape = [formatarData(registro.criado_em), registro.executor && `por ${registro.executor}`,
        registro.termina_em && `${vigente ? 'até' : 'terminou em'} ${formatarData(registro.termina_em, SO_DIA)}`].filter(Boolean).join(' · ');
    return criar('li', { class: 'registro', 'data-tipo': registro.tipo },
        criar('span', { class: 'emoji', 'aria-hidden': 'true' }, emoji),
        criar('div', {},
            criar('b', {}, nome), ...(mudanca ? [criar('span', { class: 'registro-mudanca' }, mudanca)] : []),
            ...(vigente ? [criar('span', { class: 'etiqueta' }, 'em vigor')] : []),
            ...(registro.motivo ? [criar('p', {}, registro.motivo)] : []), criar('small', {}, rodape)));
}

async function mostrarFicha(destino) {
    if (!escolhido) return destino.replaceChildren(vazio('Escolha um oficial para ver a ficha.'));
    const { id, nome, rank, saiu } = escolhido;
    const registros = await chamar('portal_ficha', { oficial: id });
    if (escolhido?.id !== id) return undefined;
    return destino.replaceChildren(
        criar('h2', { class: 'ficha-nome' }, nome || id),
        criar('p', { class: 'dica' }, saiu ? 'Não está mais no servidor da staff' : rank || 'Sem rank'),
        criar('ul', { class: 'contagem' }, ...contarTipos(registros)),
        registros.length > 0 ? criar('ul', { class: 'registros' }, ...registros.map(criarRegistro))
            : vazio('Nenhum registro. O histórico começou em 29/12/2026, e o que foi feito antes não aparece aqui.'));
}

export async function abrirOficiais() {
    oficiais = await chamar('portal_oficiais');
    const pedido = parametros.get('oficial');
    escolhido = oficiais.find(({ id }) => id === pedido) || (oficiais.length === 1 ? oficiais[0] : null);

    const ficha = criar('section', { class: 'ficha-oficial', 'aria-live': 'polite' });
    if (oficiais.length === 1) {
        mostrarSecao({ titulo: 'Minha ficha' }, ficha);
        return mostrarFicha(ficha);
    }

    const lista = criar('ul', { class: 'pessoas' });
    const busca = criar('input', { type: 'search', class: 'campo', placeholder: 'Buscar por nome ou rank', 'aria-label': 'Buscar oficial' });
    const desenhar = () => {
        const termo = busca.value.trim().toLowerCase();
        lista.replaceChildren(...oficiais.filter(({ nome, rank }) => `${nome} ${rank ?? ''}`.toLowerCase().includes(termo)).map((oficial) =>
            criar('li', {}, criar('button', {
                type: 'button', class: 'pessoa sem-avatar', 'aria-pressed': String(oficial.id === escolhido?.id),
                aoClicar: () => {
                    escolhido = oficial;
                    const url = new URL(window.location.href);
                    url.searchParams.set('oficial', oficial.id);
                    window.history.replaceState(null, '', url);
                    desenhar();
                    mostrarFicha(ficha).then(() => { if (window.innerWidth <= 900) ficha.scrollIntoView({ block: 'start' }); })
                        .catch((erro) => ficha.replaceChildren(vazio(erro.message)));
                }
            }, criar('span', { class: 'member-name' }, oficial.nome || oficial.id, criar('small', {}, oficial.saiu ? 'saiu do servidor' : oficial.rank || 'sem rank')),
            criar('span', { class: 'total', title: contar(oficial.registros, 'registro', 'registros') }, String(oficial.registros))))));
    };
    busca.addEventListener('input', desenhar);
    desenhar();
    mostrarSecao({ titulo: 'Oficiais', resumo: contar(oficiais.filter(({ saiu }) => !saiu).length, 'oficial', 'oficiais') },
        criar('div', { class: 'lista-e-ficha' }, criar('div', {}, busca, lista), ficha));
    return mostrarFicha(ficha);
}
