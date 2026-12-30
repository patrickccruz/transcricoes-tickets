import { criar } from './base.js';
import { chamar, comBotao } from './banco.js';
import { confirmar } from './secoes.js';
import { aoLimpar } from './telas.js';

const CONSULTA_MS = 1500;
const ESPERA_MAXIMA_MS = 2 * 60 * 1000;
const TEXTO_LONGO = 200; // acima disso, o campo ganha várias linhas
const TEXTO_COM_CONTAGEM = 1000; // acima disso, a pessoa vê quanto falta: o navegador corta o que passa sem avisar
const ID_DISCORD = /^\d{15,21}$/;

const ROTULOS = {
    usuario: 'Pessoa', mensagem: 'Mensagem', motivo: 'Motivo', cargo: 'Cargo', tipo: 'Tipo', duracao: 'Duração', dias: 'Dias',
    variacao: 'Variação', canal: 'Canal', acao: 'O que fazer', numero: 'Número', quantidade: 'Quantidade', formato: 'Formato', texto: 'Texto', termina_em: 'Termina em', areas: 'Partes do painel', site: 'Entrar no site', tickets: 'Abrir tickets', comandos: 'Usar comandos', status: 'Status', descricao: 'Descrição', apagar_mensagens: 'Apagar mensagens'
};
export const rotuloDoCampo = (nome) => ROTULOS[nome] ?? (nome.charAt(0).toUpperCase() + nome.slice(1)).replaceAll('_', ' ');

/* ---------- Envio ---------- */

const esperar = (ms) => new Promise((resolver) => { setTimeout(resolver, ms); });

/** Coloca o comando na fila do bot e espera o resultado: { situacao, titulo, texto, campos, ... } */
export async function enviarComando(area, acao, dados) {
    const comando = await chamar('painel_enviar', { area, acao, dados });
    const limite = Date.now() + ESPERA_MAXIMA_MS;
    while (Date.now() < limite) {
        await esperar(CONSULTA_MS);
        const [pedido] = await chamar('painel_comandos', { comando });
        if (pedido && pedido.situacao !== 'pendente' && pedido.situacao !== 'executando') return { situacao: pedido.situacao, ...pedido.resposta };
    }
    return { situacao: 'falhou', titulo: '⚠️ Sem resposta', texto: 'O bot ainda não respondeu. Veja o resultado no histórico antes de repetir o comando.' };
}

const SITUACOES = { concluido: 'ok', recusado: 'aviso', falhou: 'erro', expirado: 'erro', pendente: 'neutro', executando: 'neutro' };
export const situacaoDoComando = (situacao) => SITUACOES[situacao] ?? 'neutro';

/** Só o Discord e o próprio portal viram link; o resto do texto fica como veio */
const LINK_ACEITO = /(https:\/\/(?:discord\.com|patrickccruz\.github\.io)\/[\w/?=&.-]+)/;
const comLinks = (texto) => texto.split(LINK_ACEITO).map((parte) => (LINK_ACEITO.test(parte)
    ? criar('a', { href: parte, target: '_blank', rel: 'noopener noreferrer' }, parte.includes('discord.com') ? 'abrir no Discord' : 'abrir no portal') : parte));

export function mostrarResultado({ situacao, titulo, texto, campos = [] }) {
    return criar('div', { class: 'resultado', role: 'status', 'data-situacao': situacaoDoComando(situacao) },
        criar('b', {}, titulo || 'Concluído'), ...(texto ? [criar('p', {}, ...comLinks(texto))] : []),
        ...(campos?.length ? [criar('dl', { class: 'janela-linhas' }, ...campos.map(({ nome, valor }) =>
            criar('div', {}, criar('dt', {}, nome), criar('dd', {}, ...comLinks(valor)))))] : []));
}

/* ---------- Formulário ---------- */

let proximoId = 0;

/** Campo que procura pessoas pelo nome, passaporte ou personagem. Também aceita o ID do Discord. */
export function criarEscolhaDePessoa({ id = `campo-${++proximoId}`, obrigatorio = true } = {}) {
    let escolhida = null;
    let pedido = 0;
    let relogio = null;
    const entrada = criar('input', {
        type: 'text', id, class: 'campo', autocomplete: 'off', spellcheck: 'false', placeholder: 'Nome, passaporte ou ID do Discord',
        role: 'combobox', 'aria-expanded': 'false', 'aria-autocomplete': 'list', 'aria-controls': `${id}-lista`
    });
    if (obrigatorio) entrada.required = true;
    const lista = criar('ul', { id: `${id}-lista`, class: 'sugestoes', role: 'listbox', hidden: '' });
    const elemento = criar('div', { class: 'escolha' }, entrada, lista);
    const opcoes = () => [...lista.querySelectorAll('[role="option"]')];

    const fechar = () => { lista.hidden = true; entrada.setAttribute('aria-expanded', 'false'); entrada.removeAttribute('aria-activedescendant'); };
    const escolher = (pessoa) => {
        escolhida = pessoa;
        entrada.value = pessoa.nome || pessoa.id;
        entrada.setCustomValidity('');
        fechar();
    };
    const marcar = (indice) => {
        const todas = opcoes();
        for (const [i, opcao] of todas.entries()) opcao.setAttribute('aria-selected', String(i === indice));
        if (!todas[indice]) return;
        entrada.setAttribute('aria-activedescendant', todas[indice].id);
        todas[indice].scrollIntoView({ block: 'nearest' });
    };

    async function procurar() {
        const termo = entrada.value.trim();
        const meu = ++pedido;
        if (termo.length < 2) { fechar(); return; }
        const pessoas = await chamar('painel_pessoas', { termo }).catch(() => []);
        if (meu !== pedido || document.activeElement !== entrada) return;
        lista.replaceChildren(...pessoas.map((pessoa, indice) => {
            const opcao = criar('li', { id: `${id}-${indice}`, role: 'option', 'aria-selected': 'false' },
                criar('b', {}, pessoa.nome || pessoa.id), criar('small', {}, [pessoa.detalhe, pessoa.id].filter(Boolean).join(' · ')));
            // pointerdown vem antes de o campo perder o foco e fechar a lista
            opcao.addEventListener('pointerdown', (evento) => { evento.preventDefault(); escolher(pessoa); });
            return opcao;
        }));
        if (pessoas.length === 0) lista.append(criar('li', { class: 'dica' }, ID_DISCORD.test(termo) ? 'ID do Discord: pode enviar assim.' : 'Ninguém encontrado. Você pode colar o ID do Discord.'));
        lista.hidden = false;
        entrada.setAttribute('aria-expanded', 'true');
    }

    entrada.addEventListener('input', () => {
        escolhida = null;
        entrada.setCustomValidity('');
        clearTimeout(relogio);
        relogio = setTimeout(procurar, 250);
    });
    entrada.addEventListener('blur', fechar);
    entrada.addEventListener('keydown', (evento) => {
        const todas = opcoes();
        const atual = todas.findIndex((opcao) => opcao.getAttribute('aria-selected') === 'true');
        if (evento.key === 'ArrowDown' || evento.key === 'ArrowUp') {
            if (lista.hidden || todas.length === 0) return;
            evento.preventDefault();
            marcar((atual + (evento.key === 'ArrowDown' ? 1 : -1) + todas.length) % todas.length);
        } else if (evento.key === 'Enter' && !lista.hidden && atual !== -1) {
            evento.preventDefault();
            todas[atual].dispatchEvent(new PointerEvent('pointerdown', { cancelable: true }));
        } else if (evento.key === 'Escape' && !lista.hidden) {
            evento.stopPropagation();
            fechar();
        }
    });

    return {
        elemento, entrada,
        ler() {
            const texto = entrada.value.trim();
            if (!texto) return { valor: null, texto: '' }; // também depois de limpar o formulário
            if (escolhida) return { valor: escolhida.id, texto: escolhida.nome || escolhida.id };
            if (ID_DISCORD.test(texto)) return { valor: texto, texto };
            entrada.setCustomValidity('Escolha uma pessoa da lista ou cole o ID do Discord dela.');
            entrada.reportValidity();
            return undefined;
        }
    };
}

const leituras = new Map(); // área -> promessa com os canais, lidos uma vez por visita
const nomesDosCanais = new Map();
export const nomeDoCanal = (id) => (nomesDosCanais.has(id) ? `#${nomesDosCanais.get(id)}` : `canal ${id}`);

/** Os canais que a pessoa vê no Discord. Quem responde é o bot da área. */
function lerCanais(area) {
    if (!leituras.has(area)) {
        leituras.set(area, enviarComando(area, 'ler', {}).then(({ situacao, titulo, texto, canais }) => {
            if (situacao !== 'concluido') throw new Error(texto || titulo);
            for (const { id, nome } of canais) nomesDosCanais.set(id, nome);
            return canais;
        }));
        leituras.get(area).catch(() => leituras.delete(area));
    }
    return leituras.get(area);
}

function criarEscolhaDeCanal(id, area) {
    const entrada = criar('select', { id, class: 'campo', required: '' });
    const recado = criar('p', { class: 'dica campo-recado', role: 'status' });
    const mostrar = (texto, ...grupos) => entrada.replaceChildren(criar('option', { value: '' }, texto), ...grupos);
    async function carregar() {
        mostrar('Carregando os canais...');
        recado.replaceChildren();
        try {
            const canais = await lerCanais(area);
            const categorias = [...new Set(canais.map(({ categoria }) => categoria))];
            mostrar('Escolha...', ...categorias.flatMap((categoria) => {
                const opcoes = canais.filter((canal) => canal.categoria === categoria).map((canal) => criar('option', { value: canal.id }, `#${canal.nome}`));
                return categoria ? [criar('optgroup', { label: categoria }, ...opcoes)] : opcoes;
            }));
        } catch (erro) {
            mostrar('Lista não carregada');
            recado.replaceChildren(`${erro.message} `, criar('button', { type: 'button', class: 'btn-texto', aoClicar: carregar }, 'Tentar de novo'));
        }
    }
    carregar();
    return { elemento: criar('div', {}, entrada, recado), entrada, ler: () => ({ valor: entrada.value || null, texto: entrada.value && nomeDoCanal(entrada.value) }) };
}

function criarCampo(campo, area) {
    const id = `campo-${++proximoId}`;
    if (campo.tipo === 'User') return { id, ...criarEscolhaDePessoa({ id, obrigatorio: campo.obrigatorio }) };
    if (campo.tipo === 'Channel') return { id, ...criarEscolhaDeCanal(id, area) };

    let entrada;
    if (campo.escolhas) {
        entrada = criar('select', { id, class: 'campo' }, criar('option', { value: '' }, campo.obrigatorio ? 'Escolha...' : 'Não informar'),
            ...campo.escolhas.map(({ name, value }) => criar('option', { value }, name)));
    } else if (campo.tipo === 'Boolean') {
        entrada = criar('select', { id, class: 'campo' }, criar('option', { value: '' }, 'Não'), criar('option', { value: 'sim' }, 'Sim'));
    } else if (campo.tipo === 'Integer' || campo.tipo === 'Number') {
        entrada = criar('input', { id, class: 'campo', type: 'number', step: campo.tipo === 'Integer' ? '1' : 'any' });
        if (campo.minimo !== null && campo.minimo !== undefined) entrada.min = campo.minimo;
        if (campo.maximo !== null && campo.maximo !== undefined) entrada.max = campo.maximo;
    } else {
        const longo = campo.longo || (campo.maximo ?? 0) > TEXTO_LONGO;
        entrada = longo ? criar('textarea', { id, class: 'campo', rows: campo.maximo > TEXTO_COM_CONTAGEM ? '8' : '3' }) : criar('input', { id, class: 'campo', type: 'text', autocomplete: 'off' });
        if (campo.minimo) entrada.minLength = campo.minimo;
        if (campo.maximo) entrada.maxLength = campo.maximo;
    }
    if (campo.obrigatorio) entrada.required = true;
    return {
        id, elemento: entrada, entrada,
        ler() {
            const texto = entrada.value.trim();
            if (texto === '') return { valor: null, texto: '' };
            if (campo.escolhas) {
                const escolha = campo.escolhas.find(({ value }) => String(value) === texto);
                return { valor: escolha.value, texto: escolha.name };
            }
            if (campo.tipo === 'Boolean') return { valor: true, texto: 'Sim' };
            return { valor: campo.tipo === 'Integer' || campo.tipo === 'Number' ? Number(texto) : texto, texto };
        }
    };
}

function criarContagem(entrada, maximo) {
    const contagem = criar('small', { class: 'contagem-texto' });
    const contar = () => { contagem.textContent = `${entrada.value.length} de ${maximo} caracteres`; };
    entrada.addEventListener('input', contar);
    contar();
    return contagem;
}

/**
 * Monta um formulário a partir dos campos que o bot descreve. `grave` pede confirmação antes de enviar.
 * `area` diz de que bot vem a lista de canais.
 * aoEnviar(dados) recebe só os campos preenchidos; em caso de erro, o que foi digitado continua na tela.
 */
export function criarFormulario({ area, campos, rotulo, grave = false, titulo = rotulo, aoEnviar }) {
    const itens = campos.map((campo) => ({ campo, ...criarCampo(campo, area) }));
    const enviar = criar('button', { type: 'submit', class: `btn ${grave ? 'btn-perigo' : 'btn-principal'}` }, rotulo);
    const formulario = criar('form', { class: 'formulario' },
        ...itens.map(({ campo, id, elemento, entrada }) => criar('div', { class: 'linha-campo' },
            criar('label', { for: id }, rotuloDoCampo(campo.nome), ...(campo.obrigatorio ? [] : [criar('span', { class: 'opcional' }, ' (opcional)')])),
            elemento, ...(campo.descricao ? [criar('small', {}, campo.descricao)] : []), ...(campo.maximo > TEXTO_COM_CONTAGEM && campo.tipo === 'String' ? [criarContagem(entrada, campo.maximo)] : []))),
        criar('div', { class: 'formulario-acoes' }, enviar));

    formulario.addEventListener('submit', async (evento) => {
        evento.preventDefault();
        const dados = {};
        const linhas = [];
        for (const { campo, ler } of itens) {
            const lido = ler();
            if (lido === undefined) return;
            if (lido.valor === null) continue;
            dados[campo.nome] = lido.valor;
            linhas.push([rotuloDoCampo(campo.nome), lido.texto]);
        }
        if (grave && !await confirmar({ titulo: `${titulo}?`, texto: 'Confira antes de continuar. O bot executa na hora.', linhas, rotulo: titulo })) return;
        await comBotao(enviar, () => aoEnviar(dados, linhas));
    });
    formulario.addEventListener('reset', () => setTimeout(() => { for (const { entrada } of itens) entrada.dispatchEvent(new Event('input')); }));
    return formulario;
}

aoLimpar(() => { leituras.clear(); nomesDosCanais.clear(); });

