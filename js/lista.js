import { $, CHAVE_LISTA, TIPOS, buscarNomes, contar, criar, estado, formatarData, lerNomeDoCanal, meuId, nomeDoMes, parametros } from './base.js';
import { chamar } from './banco.js';
import { tratarErroDeConsulta } from './conta.js';
import { criarTrecho } from './trecho.js';
import { aoLimpar, mostrarCarregando, telaAtual, trocarTela } from './telas.js';

const TICKETS_POR_PAGINA = 25;
const MESES_NO_RESUMO = 6;
const DIA_MS = 24 * 60 * 60 * 1000;
const PERIODOS = { 7: 'Últimos 7 dias', 30: 'Últimos 30 dias', 90: 'Últimos 90 dias' };
const FILTROS = ['busca', 'tipo', 'periodo', 'pessoa', 'etiqueta', 'ordem', 'em'];
const TRECHOS_POR_PAGINA = 30; // o mesmo limite de portal_buscar no banco

const ler = (nome, formato) => {
    const valor = (parametros.get(nome) || '').trim();
    return formato.test(valor) ? valor : '';
};
/** periodo: número de dias ou mês ('2026-07'). pessoa: 'abri', 'fechei' ou o ID de quem encerrou. em: 'conversas' busca nas mensagens. */
const filtro = {
    busca: ler('busca', /./),
    tipo: Object.hasOwn(TIPOS, ler('tipo', /./)) ? ler('tipo', /./) : '',
    periodo: ler('periodo', /^(7|30|90|\d{4}-(0[1-9]|1[0-2]))$/),
    pessoa: ler('pessoa', /^(abri|fechei|\d{15,21})$/),
    etiqueta: ler('etiqueta', /^.{2,30}$/),
    ordem: ler('ordem', /^antigos$/),
    em: ler('em', /^conversas$/),
    pagina: Math.max(1, Number.parseInt(parametros.get('pagina'), 10) || 1)
};
let resumo = null;
let etiquetas = {}; // etiqueta -> IDs dos tickets; só a equipe recebe

/* ---------- Consulta ---------- */

function filtrarPorBusca(consulta, termo) {
    if (/^\d{15,21}$/.test(termo)) {
        return consulta.or(`channel_id.eq.${termo},author_id.eq.${termo},closer_id.eq.${termo}`);
    }
    // No PostgREST, * também é curinga; nos nomes de canal, espaço, ponto e sublinhado viram hífen
    const padrao = termo.replace(/^[#@]|\*/g, '').replace(/[\\%]/g, '\\$&').replace(/[\s._-]+/g, '%');
    return padrao ? consulta.ilike('channel_name', `%${padrao}%`) : consulta;
}

function filtrar(consulta) {
    const { busca, tipo, periodo, pessoa, etiqueta } = filtro;
    if (tipo) consulta = consulta.like('channel_name', `%-${TIPOS[tipo].emoji}-%`);
    if (periodo.includes('-')) {
        const [ano, mes] = periodo.split('-').map(Number);
        const seguinte = mes === 12 ? `${ano + 1}-01` : `${ano}-${String(mes + 1).padStart(2, '0')}`;
        consulta = consulta.gte('closed_at', `${periodo}-01T00:00:00-03:00`).lt('closed_at', `${seguinte}-01T00:00:00-03:00`);
    } else if (periodo) {
        consulta = consulta.gte('closed_at', new Date(Date.now() - periodo * DIA_MS).toISOString());
    }
    if (etiqueta) consulta = consulta.in('id', etiquetas[etiqueta] ?? []);
    if (pessoa === 'abri') consulta = consulta.eq('author_id', meuId());
    else if (pessoa) consulta = consulta.eq('closer_id', pessoa === 'fechei' ? meuId() : pessoa);
    return filtrarPorBusca(consulta, busca);
}

export async function abrirLista() {
    const campo = $('search-input');
    campo.value = filtro.busca;
    campo.placeholder = 'Buscar por número, nome ou ID';
    campo.setAttribute('aria-label', 'Buscar tickets por número, nome no canal ou ID do Discord');
    mostrarCarregando('Carregando os tickets...');
    // As etiquetas dizem quais tickets entram no filtro, então vêm antes da lista
    if (estado.conta?.equipe) etiquetas = await chamar('portal_etiquetas').catch(() => ({}));
    if (!estado.usuario) return;
    await Promise.all([carregarLista(), carregarResumo()]);
}

const nasConversas = () => filtro.em === 'conversas' && filtro.busca.length >= 2;

async function carregarLista() {
    if (nasConversas()) return carregarTrechos();
    const pedido = ++estado.pedido;
    $('lista-tickets').setAttribute('aria-busy', 'true');

    const inicio = (filtro.pagina - 1) * TICKETS_POR_PAGINA;
    const ascending = filtro.ordem === 'antigos';
    const consulta = estado.cliente
        .from('tickets')
        .select('id, channel_id, channel_name, author_id, closer_id, closed_at', { count: 'exact' })
        .is('excluido_em', null);
    const { data, error, count, status } = await filtrar(consulta)
        .order('closed_at', { ascending, nullsFirst: false })
        .order('id', { ascending })
        .range(inicio, inicio + TICKETS_POR_PAGINA - 1);
    if (pedido !== estado.pedido) return;

    // A página pedida deixou de existir (link antigo ou tickets excluídos)
    if (filtro.pagina > 1 && (error?.code === 'PGRST103' || (!error && data.length === 0))) {
        filtro.pagina = 1;
        await carregarLista();
        return;
    }
    if (error) {
        $('lista-tickets').removeAttribute('aria-busy');
        tratarErroDeConsulta(error, status, abrirLista);
        return;
    }

    const nomes = await buscarNomes(data.map((ticket) => ticket.id));
    if (pedido !== estado.pedido) return;
    $('lista-tickets').removeAttribute('aria-busy');

    const total = count ?? data.length;
    mostrarPagina(criarMeses(data, nomes), Math.ceil(total / TICKETS_POR_PAGINA), total > 0 ? contar(total, 'ticket', 'tickets') : textoSemTickets());
}

function mostrarPagina(conteudo, paginas, situacao) {
    $('lista-tickets').replaceChildren(...conteudo);
    $('situacao-lista').textContent = situacao;
    $('paginacao').hidden = paginas <= 1;
    $('pagina-atual').textContent = `Página ${filtro.pagina} de ${paginas}`;
    $('btn-anterior').disabled = filtro.pagina <= 1;
    $('btn-proxima').disabled = filtro.pagina >= paginas;
    guardarEndereco();
    desenharFiltros();
    trocarTela('lista');
}

/** Mensagens com o texto procurado, em todas as conversas que a conta pode ver */
async function carregarTrechos() {
    const pedido = ++estado.pedido;
    const { busca } = filtro;
    $('lista-tickets').setAttribute('aria-busy', 'true');
    let achados;
    try {
        achados = await chamar('portal_buscar', { termo: busca, pular: (filtro.pagina - 1) * TRECHOS_POR_PAGINA });
    } catch (erro) {
        if (pedido !== estado.pedido) return;
        $('lista-tickets').removeAttribute('aria-busy');
        mostrarPagina([], 0, erro.message);
        return;
    }
    if (pedido !== estado.pedido) return;
    $('lista-tickets').removeAttribute('aria-busy');
    if (achados.length === 0 && filtro.pagina > 1) {
        filtro.pagina = 1;
        await carregarTrechos();
        return;
    }
    const total = achados[0]?.total ?? 0;
    const itens = achados.map((achado) => {
        const { emoji, titulo } = lerNomeDoCanal(achado.channel_name);
        return criar('li', {}, criar('a', { class: 'trecho', href: `?id=${encodeURIComponent(achado.channel_id)}&msg=${encodeURIComponent(achado.mensagem_id)}` },
            criar('span', { class: 'ticket-nome' }, ...(emoji ? [criar('span', { class: 'emoji', 'aria-hidden': 'true' }, emoji)] : []), titulo),
            criar('span', { class: 'ticket-data' }, formatarData(achado.criado_em)),
            criar('p', {}, criar('b', {}, `${achado.autor_nome}: `), ...criarTrecho(achado.trecho, busca))));
    });
    mostrarPagina(itens.length > 0 ? [criar('ul', {}, ...itens)] : [], Math.ceil(total / TRECHOS_POR_PAGINA),
        total > 0 ? contar(total, 'mensagem', 'mensagens') : 'Nenhuma mensagem com este texto.');
}

const haFiltro = () => FILTROS.some((nome) => nome !== 'ordem' && nome !== 'em' && filtro[nome]);

function textoSemTickets() {
    return haFiltro()
        ? 'Nenhum ticket encontrado com estes filtros.'
        : 'Nenhum ticket encerrado ainda. Quando um ticket seu for encerrado, a conversa aparece aqui.';
}

/** Deixa os filtros na URL e guarda o endereço para o botão de voltar da conversa */
function guardarEndereco() {
    const url = new URL(window.location.href);
    url.search = '';
    for (const nome of FILTROS) if (filtro[nome]) url.searchParams.set(nome, filtro[nome]);
    if (filtro.pagina > 1) url.searchParams.set('pagina', filtro.pagina);
    window.history.replaceState(null, '', url);
    sessionStorage.setItem(CHAVE_LISTA, url.search);
}

/* ---------- Tickets na tela ---------- */

function criarMeses(tickets, nomes) {
    const partes = [];
    let mesAtual = null;
    for (const ticket of tickets) {
        const mes = ticket.closed_at ? formatarData(ticket.closed_at, { month: 'long', year: 'numeric' }) : 'Sem data';
        if (mes !== mesAtual) {
            partes.push(criar('h2', {}, mes), criar('ul'));
            mesAtual = mes;
        }
        partes.at(-1).append(criarItem(ticket, nomes.get(ticket.id)));
    }
    return partes;
}

function criarItem(ticket, nomes) {
    const { numero, emoji, rotulo, titulo } = lerNomeDoCanal(ticket.channel_name);
    const pessoa = (id, nome) => criar('b', {}, id && id === meuId() ? 'você' : nome || id || 'desconhecido');
    const link = criar('a', { class: numero ? 'ticket-link' : 'ticket-link sem-numero', href: `?id=${encodeURIComponent(ticket.channel_id)}` });
    if (numero) link.append(criar('span', { class: 'ticket-numero' }, numero));
    const nome = criar('span', { class: 'ticket-nome' }, rotulo || titulo);
    if (emoji) nome.prepend(criar('span', { class: 'emoji', 'aria-hidden': 'true' }, emoji));
    link.append(
        nome,
        criar('span', { class: 'ticket-pessoas' },
            criar('span', {}, 'Aberto por ', pessoa(ticket.author_id, nomes?.autor)),
            criar('span', {}, 'Encerrado por ', pessoa(ticket.closer_id, nomes?.fechado_por))),
        criar('span', { class: 'ticket-data' }, formatarData(ticket.closed_at, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }))
    );
    return criar('li', {}, link);
}

/* ---------- Filtros e resumo ---------- */

/** Totais da conta; meses e pessoas só vêm para a equipe. Sem resposta, a lista funciona sem eles. */
async function carregarResumo() {
    const { data, error } = await estado.cliente.rpc('portal_resumo');
    if (error) console.warn('[Portal] Resumo não carregado:', error.code, error.message);
    if (!data || !estado.usuario) return;
    resumo = data;
    desenharFiltros();
}

function mudarFiltro(mudanca) {
    Object.assign(filtro, mudanca, { pagina: 1 });
    desenharFiltros();
    carregarLista();
}

function desenharFiltros() {
    // A busca nas mensagens não usa os outros filtros
    const conversas = nasConversas();
    $('onde-buscar').hidden = filtro.busca.length < 2;
    $('btn-nos-tickets').setAttribute('aria-pressed', String(!conversas));
    $('btn-nas-conversas').setAttribute('aria-pressed', String(conversas));
    // Os totais são da conta inteira: com outro filtro ligado, não bateriam com a lista
    const comTotais = resumo && !filtro.busca && !filtro.periodo && !filtro.pessoa;
    const tipos = Object.entries(TIPOS).filter(([chave, { emoji }]) => !resumo || resumo.tipos[emoji] || chave === filtro.tipo);
    const botao = (chave, texto, total) => {
        const elemento = criar('button', { type: 'button', class: 'btn', 'data-tipo': chave, 'aria-pressed': String(filtro.tipo === chave), aoClicar: () => mudarFiltro({ tipo: chave }) }, texto);
        if (comTotais) elemento.append(criar('span', { class: 'total' }, String(total ?? 0)));
        return elemento;
    };
    trocarMantendoFoco($('filtro-tipos'), [
        botao('', 'Todos', resumo?.total),
        ...tipos.map(([chave, { emoji, rotulo }]) => botao(chave, `${emoji} ${rotulo}`, resumo?.tipos[emoji]))
    ], 'data-tipo');

    const meses = resumo?.meses ?? [];
    preencherSelecao($('filtro-periodo'), filtro.periodo, [['', 'Qualquer data'], ...Object.entries(PERIODOS)],
        'Por mês', meses.map(({ mes }) => [mes, nomeDoMes(mes)]), nomeDoMes);
    preencherSelecao($('filtro-pessoa'), filtro.pessoa, [['', 'Todas'], ['abri', 'Abertos por mim'], ['fechei', 'Encerrados por mim']],
        'Encerrados por', (resumo?.pessoas ?? []).map(({ id, nome }) => [id, nome || id]), (id) => id);
    $('filtro-ordem').value = filtro.ordem;
    $('campo-pessoa').hidden = !resumo?.equipe && !filtro.pessoa;
    const nomesDeEtiquetas = Object.keys(etiquetas).sort((a, b) => a.localeCompare(b));
    preencherSelecao($('filtro-etiqueta'), filtro.etiqueta, [['', 'Todas'], ...nomesDeEtiquetas.map((nome) => [nome, `${nome} (${etiquetas[nome].length})`])], 'Do link', [], (nome) => nome);
    $('campo-etiqueta').hidden = nomesDeEtiquetas.length === 0 && !filtro.etiqueta;
    $('btn-limpar').hidden = !haFiltro();
    $('filtro-tipos').hidden = $('filtros').hidden = conversas || resumo?.total === 0;

    $('resumo').hidden = conversas || !resumo?.equipe || resumo.total === 0;
    desenharBarras($('resumo-meses'), meses.slice(0, MESES_NO_RESUMO).map(({ mes, total }) => [mes, nomeDoMes(mes), total]), 'periodo');
    desenharBarras($('resumo-pessoas'), (resumo?.pessoas ?? []).map(({ id, nome, total }) => [id, nome || id, total]), 'pessoa');
}

function preencherSelecao(campo, valor, opcoes, tituloDoGrupo, doGrupo, rotuloDe) {
    // O valor pode vir de um link e não estar nas opções
    if (valor && ![...opcoes, ...doGrupo].some(([chave]) => chave === valor)) doGrupo = [[valor, rotuloDe(valor)], ...doGrupo];
    const criarOpcao = ([chave, rotulo]) => criar('option', { value: chave }, rotulo);
    const partes = opcoes.map(criarOpcao);
    if (doGrupo.length > 0) partes.push(criar('optgroup', { label: tituloDoGrupo }, ...doGrupo.map(criarOpcao)));
    campo.replaceChildren(...partes);
    campo.value = valor;
}

/** Cada barra também é um filtro: clicar de novo desliga */
function desenharBarras(destino, linhas, nomeDoFiltro) {
    const maior = Math.max(...linhas.map(([, , total]) => total), 1);
    trocarMantendoFoco(destino, linhas.map(([chave, rotulo, total]) => {
        const ligado = filtro[nomeDoFiltro] === chave;
        const barra = criar('span', { class: 'barra' });
        barra.style.width = `${(total / maior) * 100}%`;
        return criar('li', {}, criar('button', { type: 'button', 'data-chave': chave, 'aria-pressed': String(ligado), title: `${rotulo}: ${contar(total, 'ticket', 'tickets')}`, aoClicar: () => mudarFiltro({ [nomeDoFiltro]: ligado ? '' : chave }) },
            criar('span', { class: 'rotulo' }, rotulo), criar('span', { class: 'valor' }, String(total)), barra));
    }), 'data-chave');
}

/** Redesenha sem tirar o foco de quem está usando o teclado */
function trocarMantendoFoco(destino, filhos, atributo) {
    const focado = destino.contains(document.activeElement) ? document.activeElement.getAttribute(atributo) : null;
    destino.replaceChildren(...filhos);
    if (focado !== null) destino.querySelector(`[${atributo}="${CSS.escape(focado)}"]`)?.focus();
}

async function mudarPagina(passo) {
    filtro.pagina += passo;
    await carregarLista();
    if (telaAtual() === 'lista') $('titulo-lista').focus();
}

let esperaBusca = null;
function aoBuscar() {
    clearTimeout(esperaBusca);
    esperaBusca = setTimeout(() => {
        const termo = $('search-input').value.trim();
        if (estado.usuario && termo !== filtro.busca) mudarFiltro({ busca: termo });
    }, 350);
}

export function prepararLista() {
    $('search-input').addEventListener('input', aoBuscar);
    $('filtro-periodo').addEventListener('change', (evento) => mudarFiltro({ periodo: evento.target.value }));
    $('filtro-pessoa').addEventListener('change', (evento) => mudarFiltro({ pessoa: evento.target.value }));
    $('filtro-etiqueta').addEventListener('change', (evento) => mudarFiltro({ etiqueta: evento.target.value }));
    $('btn-nos-tickets').addEventListener('click', () => mudarFiltro({ em: '' }));
    $('btn-nas-conversas').addEventListener('click', () => mudarFiltro({ em: 'conversas' }));
    $('filtro-ordem').addEventListener('change', (evento) => mudarFiltro({ ordem: evento.target.value }));
    $('btn-limpar').addEventListener('click', () => {
        $('search-input').value = '';
        mudarFiltro({ busca: '', tipo: '', periodo: '', pessoa: '', etiqueta: '', em: '' });
    });
    $('btn-anterior').addEventListener('click', () => mudarPagina(-1));
    $('btn-proxima').addEventListener('click', () => mudarPagina(1));
}

aoLimpar(() => {
    resumo = null;
    etiquetas = {};
    sessionStorage.removeItem(CHAVE_LISTA);
    for (const id of ['lista-tickets', 'filtro-tipos', 'filtro-pessoa', 'filtro-etiqueta', 'resumo-meses', 'resumo-pessoas']) $(id).replaceChildren();
    $('situacao-lista').textContent = '';
    $('search-input').value = '';
});
