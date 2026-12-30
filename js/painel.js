import { $, avisar, copiar, criar, estado, formatarData, parametros } from './base.js';
import { chamar, comBotao } from './banco.js';
import { criarEscolhaDePessoa, criarFormulario, enviarComando, mostrarResultado, nomeDoCanal, rotuloDoCampo, situacaoDoComando } from './comandos.js';
import { NOMES_SINAL, descreverSinal, desenharSaude, lerBots, resumirBots } from './saude.js';
import { botao, confirmar, marca, mostrarSecao, podeUsar, repetir, vazio } from './secoes.js';
import { aoLimpar } from './telas.js';
import { simplificar } from './trecho.js';

const ATUALIZACAO_MS = 15 * 1000;
const POR_PAGINA = 50;
// As chaves são as do banco. Cada bot tem uma área, e a manutenção vale para todos
const AREAS = { tickets: 'Tickets', moderacao: 'Cidade', oficiais: 'Polícia', manutencao: 'Manutenção', acessos: 'Acessos' };
const O_QUE_LIBERA = {
    tickets: 'Assumir, responder, transferir e fechar', moderacao: 'Moderação, anúncios e canais do servidor principal', oficiais: 'Oficiais, anúncios e canais do servidor da polícia',
    manutencao: 'Verificação, backup, status e reinício dos bots', acessos: 'Bloquear e desbloquear pessoas'
};
const COM_FORMULARIO = ['moderacao', 'oficiais', 'manutencao']; // os tickets são comandados na tela Abertos

const ABAS = [
    { nome: 'saude', titulo: 'Saúde', abrir: abrirSaude, liberada: () => true },
    { nome: 'erros', titulo: 'Erros', abrir: abrirErros, liberada: () => true },
    { nome: 'comandos', titulo: 'Comandos', abrir: abrirComandos, liberada: () => COM_FORMULARIO.some(podeUsar) },
    { nome: 'historico', titulo: 'Histórico', abrir: abrirHistorico, liberada: () => true },
    { nome: 'acessos', titulo: 'Acessos', abrir: abrirAcessos, liberada: () => podeUsar('acessos') }
];

let aba = null;
let inicio = null;
let versaoDaTela = 0; // muda ao trocar de aba: resposta atrasada da aba anterior é descartada
let areaEscolhida = null; // de que bot são os comandos na tela
let aoAtualizar = null; // o que a aba aberta refaz quando a situação dos bots chega

/* ---------- Moldura ---------- */

export async function abrirPainel() {
    const liberadas = ABAS.filter(({ liberada }) => liberada());
    aba = liberadas.find(({ nome }) => nome === parametros.get('aba')) ?? liberadas[0];
    inicio = await chamar('painel_inicio');
    mostrarSecao({ titulo: 'Painel' },
        criar('div', { class: 'tipos', role: 'group', 'aria-label': 'Partes do painel' },
            ...liberadas.map((item) => botao(item.titulo, () => trocarAba(item), { classe: 'btn', 'data-aba': item.nome }))),
        criar('div', { id: 'painel-corpo' }));
    await trocarAba(aba);
    repetir(atualizar, ATUALIZACAO_MS);
}

async function atualizar() {
    inicio = await chamar('painel_inicio');
    mostrarSinal();
    aoAtualizar?.();
}

async function trocarAba(nova) {
    aba = nova;
    const minha = ++versaoDaTela;
    const url = new URL(window.location.href);
    url.searchParams.set('aba', aba.nome);
    window.history.replaceState(null, '', url);
    for (const item of document.querySelectorAll('[data-aba]')) item.setAttribute('aria-pressed', String(item.dataset.aba === aba.nome));
    document.querySelector('[data-aba][aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); // no celular a fila de abas rola
    mostrarSinal();
    aoAtualizar = null;
    const corpo = criar('div', { id: 'painel-corpo' });
    try {
        await aba.abrir(corpo);
    } catch (erro) {
        corpo.replaceChildren(vazio(erro.message));
    }
    if (minha === versaoDaTela) $('painel-corpo')?.replaceWith(corpo);
}

function mostrarSinal() {
    const { situacao, texto } = resumirBots(lerBots(inicio));
    $('secao-resumo')?.replaceChildren(marca(situacao, texto));
}

async function abrirSaude(corpo) {
    aoAtualizar = () => desenharSaude(corpo, { inicio, recarregar: atualizar });
    aoAtualizar();
}

/* ---------- Erros ---------- */

let verResolvidos = false;

async function abrirErros(corpo) {
    const erros = await chamar('painel_erros', { resolvidos: verResolvidos, pular: 0 });
    const lista = criar('ul', { class: 'erros' });
    const busca = criar('input', { type: 'search', class: 'campo', placeholder: 'Código (E-...), bot ou texto do erro', 'aria-label': 'Buscar erro por código ou texto' });
    const mais = botao('Carregar mais', ({ currentTarget }) => comBotao(currentTarget, async () => {
        const novos = await chamar('painel_erros', { resolvidos: verResolvidos, pular: erros.length });
        erros.push(...novos);
        mais.hidden = novos.length < POR_PAGINA;
        desenhar();
    }));
    mais.hidden = erros.length < POR_PAGINA;
    const recarregar = () => abrirErros(corpo);

    const desenhar = () => {
        const termo = busca.value.trim().toLowerCase();
        const achados = erros.filter((erro) => [erro.mensagem, erro.causa, erro.comando, ...erro.codigos].join(' ').toLowerCase().includes(termo));
        lista.replaceChildren(...achados.map((erro) => criarErro(erro, recarregar)));
        if (achados.length === 0) lista.append(vazio(termo ? 'Nenhum erro com esse código ou texto nesta lista.' : verResolvidos ? 'Nenhum erro resolvido nos últimos 30 dias.' : 'Nenhum erro em aberto.'));
    };
    busca.addEventListener('input', desenhar);
    desenhar();

    const filtro = botao('Ver resolvidos', () => { verResolvidos = !verResolvidos; recarregar(); }, { 'aria-pressed': String(verResolvidos) });
    const acoes = [filtro];
    if (podeUsar('manutencao') && !verResolvidos && erros.length > 1) {
        acoes.push(botao('Marcar todos como resolvidos', async ({ currentTarget }) => {
            if (!await confirmar({ titulo: 'Marcar todos como resolvidos?', texto: 'Se um deles acontecer de novo, volta para esta lista.', linhas: [['Erros na lista', String(erros.length)]], rotulo: 'Marcar como resolvidos' })) return;
            if (await comBotao(currentTarget, () => chamar('painel_resolver_erros', { ids: erros.map(({ id }) => id) })) !== undefined) recarregar();
        }));
    }
    corpo.replaceChildren(criar('div', { class: 'filtros' }, busca, ...acoes), lista, mais);
}

function criarErro(erro, recarregar) {
    const grave = erro.nivel === 'error';
    const linhas = [
        ['Última vez', formatarData(erro.ultima_vez)], ['Primeira vez', formatarData(erro.primeira_vez)], ['Ocorrências', String(erro.vezes)],
        ['Comando', erro.comando], ['Quem usava', erro.usuario_id && (erro.usuario || erro.usuario_id)],
        ['Códigos', erro.codigos.slice(-5).join(', ')], ['Resolvido', erro.resolvido_em && `${formatarData(erro.resolvido_em)}${erro.resolvido_por ? ` por ${erro.resolvido_por}` : ''}`]
    ].filter(([, valor]) => valor);
    const acoes = [botao('Copiar detalhes', () => copiar([erro.mensagem, erro.causa, ...linhas.map((linha) => linha.join(': ')), erro.rastro].filter(Boolean).join('\n'), 'Detalhes copiados'))];
    if (podeUsar('manutencao') && !erro.resolvido_em) {
        acoes.unshift(botao('Marcar como resolvido', async ({ currentTarget }) => {
            if (await comBotao(currentTarget, () => chamar('painel_resolver_erros', { ids: [erro.id] })) !== undefined) recarregar();
        }));
    }
    return criar('li', {}, criar('details', { class: 'erro' },
        criar('summary', {}, marca(grave ? 'erro' : 'aviso', grave ? 'Erro' : 'Aviso'),
            criar('span', { class: 'erro-texto' }, criar('b', {}, erro.mensagem), ...(erro.causa ? [criar('span', {}, erro.causa)] : [])),
            criar('span', { class: 'erro-vezes' }, `${erro.vezes}×`, criar('small', {}, formatarData(erro.ultima_vez)))),
        criar('dl', { class: 'dados' }, ...linhas.map(([nome, valor]) => criar('div', {}, criar('dt', {}, nome), criar('dd', {}, valor)))),
        ...(erro.rastro ? [criar('pre', {}, erro.rastro)] : []),
        criar('div', { class: 'cartao-acoes' }, ...acoes)));
}

/* ---------- Comandos ---------- */

const BOT_DA_AREA = { moderacao: 'cidade', oficiais: 'policia' };

/** O bot que executa a ação, quando se sabe que ele não está no ar */
const botParado = (area, acao) => lerBots(inicio).find(({ bot, sinal }) => bot === (acao?.bot ?? BOT_DA_AREA[area] ?? 'uni-bot') && sinal.situacao !== 'ok');

async function abrirComandos(corpo) {
    const catalogo = inicio.estado?.catalogo ?? {};
    const areas = COM_FORMULARIO.filter((area) => podeUsar(area) && catalogo[area]?.length);
    if (areas.length === 0) return corpo.replaceChildren(vazio('Os bots ainda não enviaram a lista de comandos. Ela aparece quando eles estiverem no ar.'));

    if (!areas.includes(areaEscolhida)) areaEscolhida = areas[0];
    let aberta = null;
    const montados = new Map(); // trocar de comando e voltar não perde o que foi digitado
    const aviso = criar('p', { class: 'dica', role: 'status' });
    const destino = criar('section', { class: 'comando', 'aria-live': 'polite' }, vazio('Escolha um comando.'));
    const lista = criar('div');
    const busca = criar('input', { type: 'search', class: 'campo', placeholder: 'Buscar comando', 'aria-label': 'Buscar comando' });

    const avisarParado = () => {
        const parado = aberta && botParado(aberta.area, aberta.acao);
        aviso.replaceChildren(...(parado ? [marca(parado.sinal.situacao, `${descreverSinal(parado)}. O comando só funciona quando o bot voltar.`)] : []));
    };
    const montar = (area, acao) => {
        const resultado = criar('div');
        const formulario = criarFormulario({
            area, campos: acao.campos, rotulo: acao.titulo, grave: acao.grave,
            aoEnviar: async (dados) => {
                resultado.replaceChildren(criar('p', { class: 'dica', role: 'status' }, 'Enviado. Esperando o bot...'));
                try {
                    const resposta = await enviarComando(area, acao.nome, dados);
                    resultado.replaceChildren(mostrarResultado(resposta));
                    if (resposta.situacao === 'concluido') formulario.reset();
                } catch (erro) {
                    resultado.replaceChildren(mostrarResultado({ situacao: 'falhou', titulo: 'O comando não foi enviado', texto: erro.message }));
                    throw erro;
                }
            }
        });
        return [formulario, resultado];
    };
    const abrir = (area, acao) => {
        aberta = { area, acao };
        areaEscolhida = area;
        desenhar();
        avisarParado();
        const chave = `${area}/${acao.nome}`;
        if (!montados.has(chave)) montados.set(chave, montar(area, acao));
        destino.replaceChildren(criar('h2', { class: 'ficha-nome' }, acao.titulo), criar('p', { class: 'dica' }, [AREAS[area], acao.grupo].filter(Boolean).join(' · ')),
            ...(acao.descricao ? [criar('p', { class: 'comando-descricao' }, acao.descricao)] : []), aviso, ...montados.get(chave));
        if (window.innerWidth <= 900) destino.scrollIntoView({ block: 'start' });
    };
    const criarItem = (area, acao) => criar('li', {}, criar('button', {
        type: 'button', class: 'pessoa sem-avatar', 'aria-pressed': String(area === aberta?.area && acao.nome === aberta.acao.nome), aoClicar: () => abrir(area, acao)
    }, criar('span', { class: 'member-name' }, acao.titulo)));

    const partes = areas.map((area) => botao(AREAS[area], () => { areaEscolhida = area; busca.value = ''; desenhar(); }, { 'data-parte': area }));

    /** A busca procura nos comandos de todos os bots; sem ela, aparecem os do bot escolhido */
    function desenhar() {
        const termo = simplificar(busca.value.trim());
        for (const parte of partes) parte.setAttribute('aria-pressed', String(!termo && parte.dataset.parte === areaEscolhida));
        lista.replaceChildren(...(termo ? areas : [areaEscolhida]).flatMap((area) => {
            const achadas = catalogo[area].filter((acao) => simplificar([acao.titulo, acao.descricao, acao.grupo, AREAS[area]].join(' ')).includes(termo));
            if (achadas.length === 0) return [];
            const parado = BOT_DA_AREA[area] && botParado(area);
            const grupos = [...new Set(achadas.map(({ grupo }) => grupo))];
            return [criar('h2', {}, AREAS[area], ...(parado ? [marca(parado.sinal.situacao, NOMES_SINAL[parado.sinal.situacao])] : [])), ...grupos.flatMap((grupo) => [
                ...(grupo ? [criar('h3', {}, grupo)] : []),
                criar('ul', { class: 'pessoas' }, ...achadas.filter((acao) => acao.grupo === grupo).map((acao) => criarItem(area, acao)))])];
        }));
        if (!lista.hasChildNodes()) lista.append(vazio('Nenhum comando com esse nome.'));
    }
    busca.addEventListener('input', desenhar);
    desenhar();

    const situacoes = () => lerBots(inicio).map(({ sinal }) => sinal.situacao).join();
    let mostradas = situacoes();
    aoAtualizar = () => {
        avisarParado();
        if (situacoes() === mostradas) return; // redesenhar à toa tiraria o foco da lista
        mostradas = situacoes();
        desenhar();
    };
    return corpo.replaceChildren(criar('div', { class: 'lista-e-ficha' },
        criar('div', {}, ...(partes.length > 1 ? [criar('div', { class: 'partes', role: 'group', 'aria-label': 'Comandos de' }, ...partes)] : []), busca, lista, ...(podeUsar('tickets') ? [criar('p', { class: 'dica comandos-dica' }, 'Os tickets são atendidos em ', criar('a', { href: '?ver=abertos' }, 'Abertos'), '.')] : [])),
        destino));
}

/* ---------- Histórico ---------- */

const NOMES_DE_ACESSO = { bloquear: 'Bloquear pessoa', desbloquear: 'Desbloquear pessoa', definir_admin: 'Mudar acesso ao painel' };
const NOMES_DE_TICKET = { assumir: 'Assumir ticket', soltar: 'Soltar ticket', transferir: 'Transferir ticket', responder: 'Responder ticket', fechar: 'Fechar ticket', ler: 'Ler conversa' };
const NOMES_DE_RESULTADO = { concluido: 'Concluído', recusado: 'Recusado', falhou: 'Falhou', expirado: 'Não executado', pendente: 'Na fila', executando: 'Executando' };
const nomeDaAcao = ({ area, acao }) => (area === 'acessos' ? NOMES_DE_ACESSO[acao] : area === 'tickets' ? NOMES_DE_TICKET[acao]
    : inicio.estado?.catalogo?.[area]?.find(({ nome }) => nome === acao)?.titulo) ?? acao;

/** Mostra o que a pessoa escolheu na tela, e não o ID ou o código que o bot recebeu */
function escreverValor(valor, nome, pedido) {
    if (nome === 'usuario' && pedido.pessoa) return `${pedido.pessoa} (${valor})`;
    if (nome === 'canal') return nomeDoCanal(valor);
    const campo = inicio.estado?.catalogo?.[pedido.area]?.find((acao) => acao.nome === pedido.acao)?.campos.find((item) => item.nome === nome);
    const escolha = campo?.escolhas?.find((item) => String(item.value) === String(valor));
    if (escolha) return escolha.name;
    if (valor === true) return 'sim';
    if (Array.isArray(valor)) return valor.map((item) => AREAS[item] ?? item).join(', ') || 'nenhuma';
    return /^\d{4}-\d{2}-\d{2}T/.test(valor) ? formatarData(valor) : String(valor);
}

async function abrirHistorico(corpo) {
    const lista = criar('ul', { class: 'erros' });
    const mais = botao('Carregar mais', ({ currentTarget }) => comBotao(currentTarget, carregar));
    const busca = criar('input', { type: 'search', class: 'campo', placeholder: 'Comando, pessoa ou parte do painel', 'aria-label': 'Buscar no histórico' });
    const nenhum = vazio('Nenhum comando com esse texto entre os que já foram carregados.');
    let lidos = 0;
    const filtrar = () => {
        const termo = simplificar(busca.value.trim());
        const itens = [...lista.children];
        for (const item of itens) item.hidden = !simplificar(item.textContent).includes(termo);
        nenhum.hidden = lidos === 0 || itens.some((item) => !item.hidden);
    };
    busca.addEventListener('input', filtrar);
    async function carregar() {
        const novos = await chamar('painel_comandos', { comando: null, pular: lidos });
        lidos += novos.length;
        mais.hidden = novos.length < POR_PAGINA;
        lista.append(...novos.map((pedido) => {
            const dados = Object.entries(pedido.dados ?? {}).filter(([, valor]) => valor !== null && valor !== false && valor !== '');
            return criar('li', {}, criar('details', { class: 'erro' },
                criar('summary', {}, marca(situacaoDoComando(pedido.situacao), NOMES_DE_RESULTADO[pedido.situacao]),
                    criar('span', { class: 'erro-texto' }, criar('b', {}, nomeDaAcao(pedido)), criar('span', {}, `${AREAS[pedido.area] ?? pedido.area} · por ${pedido.admin || pedido.admin_id}`)),
                    criar('span', { class: 'erro-vezes' }, criar('small', {}, formatarData(pedido.criado_em)))),
                criar('dl', { class: 'dados' }, ...dados.map(([nome, valor]) => criar('div', {}, criar('dt', {}, rotuloDoCampo(nome)), criar('dd', {}, escreverValor(valor, nome, pedido))))),
                ...(pedido.resposta ? [mostrarResultado({ situacao: pedido.situacao, ...pedido.resposta })] : [])));
        }));
        filtrar();
    }
    await carregar();
    if (lidos === 0) lista.append(vazio('Nenhum comando enviado pelo painel ainda.'));
    corpo.replaceChildren(criar('p', { class: 'dica' }, estado.conta.dono ? 'Comandos de todos os admins.' : 'Os comandos que você enviou.'),
        ...(lidos ? [criar('div', { class: 'filtros' }, busca)] : []), lista, nenhum, mais);
}

/* ---------- Acessos ---------- */

const caixa = (nome, texto, { ligada = false, detalhe } = {}) => {
    const entrada = criar('input', { type: 'checkbox', name: nome });
    entrada.checked = ligada;
    return criar('label', { class: 'caixa' }, entrada, criar('span', {}, texto, ...(detalhe ? [criar('small', {}, detalhe)] : [])));
};
const marcadas = (formulario) => [...formulario.querySelectorAll('input[type="checkbox"]:checked')].map(({ name }) => name);
const PRAZOS = [['', 'Até eu desbloquear'], ['1', '1 dia'], ['7', '7 dias'], ['30', '30 dias']];
const BLOQUEAVEIS = { site: 'Entrar no site', tickets: 'Abrir tickets', comandos: 'Usar comandos dos bots' };

async function abrirAcessos(corpo) {
    const { admins, bloqueios } = await chamar('painel_acessos');
    const recarregar = () => abrirAcessos(corpo);
    corpo.replaceChildren(criar('div', { class: 'duas-colunas' },
        criar('section', {}, criar('h2', {}, 'Bloquear uma pessoa'), criarBloqueio(recarregar),
            criar('h2', {}, `Pessoas bloqueadas (${bloqueios.length})`),
            bloqueios.length === 0 ? vazio('Ninguém está bloqueado.') : criar('ul', { class: 'registros' }, ...bloqueios.map((item) => criar('li', { class: 'registro' },
                criar('div', {}, criar('b', {}, item.nome || item.id),
                    criar('p', {}, Object.keys(BLOQUEAVEIS).filter((chave) => item[chave]).map((chave) => BLOQUEAVEIS[chave]).join(', ')),
                    criar('p', {}, `Motivo: ${item.motivo}`),
                    criar('small', {}, `Desde ${formatarData(item.criado_em)}${item.criado_por ? ` por ${item.criado_por}` : ''} · ${item.termina_em ? `até ${formatarData(item.termina_em)}` : 'sem prazo'}`)),
                botao('Desbloquear', async ({ currentTarget }) => {
                    if (await comBotao(currentTarget, async () => { await chamar('painel_desbloquear', { pessoa: item.id }); return true; })) { avisar('Pessoa desbloqueada'); recarregar(); }
                }))))),
        criar('section', {}, criar('h2', {}, 'Quem usa o painel'),
            criar('ul', { class: 'registros' }, ...admins.map((admin) => criarAdmin(admin, recarregar))),
            ...(estado.conta.dono ? [criar('h2', {}, 'Liberar outra pessoa'), criarLiberacao(recarregar)] : [criar('p', { class: 'dica' }, 'Só o dono do painel libera ou retira acessos.')]))));
}

function criarBloqueio(recarregar) {
    const pessoa = criarEscolhaDePessoa();
    const motivo = criar('textarea', { id: 'bloqueio-motivo', class: 'campo', rows: '2', maxlength: '500', required: '' });
    const prazo = criar('select', { id: 'bloqueio-prazo', class: 'campo' }, ...PRAZOS.map(([valor, nome]) => criar('option', { value: valor }, nome)));
    const enviar = criar('button', { type: 'submit', class: 'btn btn-perigo' }, 'Bloquear');
    const formulario = criar('form', { class: 'formulario' },
        criar('div', { class: 'linha-campo' }, criar('label', { for: pessoa.entrada.id }, 'Pessoa'), pessoa.elemento),
        criar('fieldset', {}, criar('legend', {}, 'O que ela deixa de poder'), ...Object.entries(BLOQUEAVEIS).map(([nome, texto]) => caixa(nome, texto))),
        criar('div', { class: 'linha-campo' }, criar('label', { for: 'bloqueio-motivo' }, 'Motivo'), motivo, criar('small', {}, 'A pessoa vê este texto.')),
        criar('div', { class: 'linha-campo' }, criar('label', { for: 'bloqueio-prazo' }, 'Prazo'), prazo),
        criar('div', { class: 'formulario-acoes' }, enviar));
    formulario.addEventListener('submit', async (evento) => {
        evento.preventDefault();
        const lida = pessoa.ler();
        if (!lida?.valor) return;
        const escolhas = marcadas(formulario);
        if (escolhas.length === 0) { avisar('Marque pelo menos um acesso para bloquear.'); return; }
        const linhas = [['Pessoa', lida.texto], ['Deixa de poder', escolhas.map((nome) => BLOQUEAVEIS[nome]).join(', ')], ['Prazo', PRAZOS.find(([valor]) => valor === prazo.value)[1]], ['Motivo', motivo.value.trim()]];
        if (!await confirmar({ titulo: 'Bloquear esta pessoa?', linhas, rotulo: 'Bloquear' })) return;
        const feito = await comBotao(enviar, async () => {
            await chamar('painel_bloquear', {
                pessoa: lida.valor, site: escolhas.includes('site'), tickets: escolhas.includes('tickets'), comandos: escolhas.includes('comandos'),
                motivo: motivo.value.trim(), termina_em: prazo.value ? new Date(Date.now() + prazo.value * 24 * 60 * 60 * 1000).toISOString() : null
            });
            return true;
        });
        if (feito) { avisar('Pessoa bloqueada'); recarregar(); }
    });
    return formulario;
}

/** Caixas com as áreas do painel; salvar sem nenhuma retira o acesso */
function criarAreas(ligadas, rotulo, aoSalvar) {
    const enviar = criar('button', { type: 'submit', class: 'btn btn-pequeno' }, rotulo);
    const formulario = criar('form', { class: 'formulario' },
        criar('fieldset', {}, criar('legend', {}, 'Partes do painel'), ...Object.entries(AREAS).map(([nome, texto]) => caixa(nome, texto, { ligada: ligadas.includes(nome), detalhe: O_QUE_LIBERA[nome] }))),
        criar('div', { class: 'formulario-acoes' }, enviar));
    formulario.addEventListener('submit', (evento) => { evento.preventDefault(); aoSalvar(marcadas(formulario), enviar); });
    return formulario;
}

async function salvarAdmin(pessoa, nome, areas, origem, recarregar) {
    const linhas = [['Pessoa', nome], ['Partes do painel', areas.map((area) => AREAS[area]).join(', ') || 'nenhuma: perde o acesso']];
    const titulo = areas.length > 0 ? 'Liberar estas partes do painel?' : 'Retirar o acesso ao painel?';
    if (!await confirmar({ titulo, linhas, rotulo: areas.length > 0 ? 'Liberar' : 'Retirar acesso' })) return;
    if (await comBotao(origem, async () => { await chamar('painel_definir_admin', { pessoa, areas }); return true; })) {
        avisar(areas.length > 0 ? 'Acesso liberado' : 'Acesso retirado');
        recarregar();
    }
}

function criarAdmin(admin, recarregar) {
    const nome = admin.nome || admin.id;
    const partes = admin.dono ? 'Dono: todas as partes' : admin.areas.map((area) => AREAS[area]).join(', ');
    const item = criar('li', { class: 'registro' }, criar('div', {}, criar('b', {}, nome), criar('p', {}, partes), criar('small', {}, `Desde ${formatarData(admin.criado_em)}`)));
    if (admin.dono || !estado.conta.dono) return item;
    const alterar = botao('Alterar', () => {
        alterar.hidden = true;
        item.append(criarAreas(admin.areas, 'Salvar', (areas, origem) => salvarAdmin(admin.id, nome, areas, origem, recarregar)));
    });
    item.append(alterar);
    return item;
}

function criarLiberacao(recarregar) {
    const pessoa = criarEscolhaDePessoa();
    const formulario = criarAreas([], 'Liberar no painel', (areas, origem) => {
        const lida = pessoa.ler();
        if (!lida?.valor) return;
        if (areas.length === 0) { avisar('Marque pelo menos uma parte do painel.'); return; }
        salvarAdmin(lida.valor, lida.texto, areas, origem, recarregar);
    });
    formulario.prepend(criar('div', { class: 'linha-campo' }, criar('label', { for: pessoa.entrada.id }, 'Pessoa'), pessoa.elemento,
        criar('small', {}, 'Os comandos também dependem dos cargos dela no Discord.')));
    return formulario;
}

aoLimpar(() => { inicio = aba = aoAtualizar = areaEscolhida = null; verResolvidos = false; versaoDaTela++; });
