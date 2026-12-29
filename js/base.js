export const SUPABASE_URL = 'https://vowjzfqnvapmkmllvczu.supabase.co';
export const SUPABASE_CHAVE = 'sb_publishable_vb6TFky2P8CDsEKdlnKc2w_9cGO0Ljp';
export const CHAVE_SESSAO = 'uni-portal-sessao';
export const CHAVE_LISTA = 'uni-portal-lista';
export const TEMPO_LIMITE_MS = 20 * 1000;
const FUSO = 'America/Sao_Paulo';
const ESPERA_NOMES_MS = 5 * 1000;

export const parametros = new URLSearchParams(window.location.search);
export const ticketId = (parametros.get('id') || '').trim();

/** `pedido` muda a cada consulta e ao sair da conta: resposta de um pedido antigo é descartada */
export const estado = { cliente: null, usuario: null, conta: null, pedido: 0 };

export const meuId = () => estado.usuario?.user_metadata?.provider_id;

export const $ = (id) => document.getElementById(id);

/** Cria um elemento. O conteúdo entra sempre como texto, nunca como HTML. */
export function criar(tag, atributos = {}, ...filhos) {
    const elemento = document.createElement(tag);
    for (const [nome, valor] of Object.entries(atributos)) {
        if (nome === 'aoClicar') elemento.addEventListener('click', valor);
        else elemento.setAttribute(nome, valor);
    }
    elemento.append(...filhos);
    return elemento;
}

export function criarIcone(nome) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const uso = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    svg.setAttribute('class', 'icone');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    uso.setAttribute('href', `#i-${nome}`);
    svg.append(uso);
    return svg;
}

export function pintarAvatar(elemento, { nome, imagem, cor }) {
    elemento.textContent = imagem ? '' : ([...nome][0] || '?').toUpperCase();
    elemento.style.backgroundImage = imagem ? `url("${imagem}")` : '';
    if (cor) elemento.style.setProperty('--cor', cor);
}

/* ---------- Datas ---------- */

export const DATA_CURTA = { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' };
export const DATA_COMPLETA = { ...DATA_CURTA, second: '2-digit' };

/** No horário de Brasília, como os horários gravados dentro da conversa */
export function formatarData(valor, opcoes = DATA_CURTA) {
    const data = valor ? new Date(valor) : null;
    return data && !Number.isNaN(data.getTime()) ? data.toLocaleString('pt-BR', { timeZone: FUSO, ...opcoes }) : 'Data não registrada';
}

/** '2026-07' vira 'julho de 2026' */
export const nomeDoMes = (mes) => formatarData(`${mes}-15T12:00:00Z`, { month: 'long', year: 'numeric' });

export function formatarDuracao(ms) {
    const minutos = Math.round(ms / 60000);
    if (minutos < 1) return 'menos de 1 min';
    if (minutos < 60) return `${minutos} min`;
    const horas = Math.floor(minutos / 60);
    if (horas < 24) return minutos % 60 ? `${horas} h ${minutos % 60} min` : `${horas} h`;
    const dias = Math.floor(horas / 24);
    const resto = horas % 24 ? ` e ${horas % 24} h` : '';
    return `${dias} ${dias === 1 ? 'dia' : 'dias'}${resto}`;
}

export const contar = (total, singular, plural) => `${total} ${total === 1 ? singular : plural}`;

/* ---------- Tickets ---------- */

/** As mesmas categorias do bot (utils/ticketManager.js), que põe o emoji no nome do canal */
export const TIPOS = {
    suporte: { emoji: '🧰', rotulo: 'Suporte' },
    duvida: { emoji: '❓', rotulo: 'Dúvida' },
    denuncia: { emoji: '🚫', rotulo: 'Denúncia' },
    bug: { emoji: '🔧', rotulo: 'Bug' },
    doacao: { emoji: '💰', rotulo: 'Doação' },
    proposta: { emoji: '💡', rotulo: 'Proposta de RP' }
};

/** Lê '🚫-0042-🧰-suporte-autor-atendente'. O primeiro emoji só diz se alguém assumiu o ticket. */
export function lerNomeDoCanal(nome) {
    const [, numero, emoji] = (nome || '').match(/^(?:(?:✅|🚫)-+)?(\d+)-([^-]+)-/u) || [];
    const tipo = Object.values(TIPOS).find((opcao) => opcao.emoji === emoji);
    return tipo ? { numero, ...tipo, titulo: `${tipo.rotulo} ${numero}` } : { titulo: `#${nome || 'ticket-sem-nome'}` };
}

/**
 * Nomes de quem abriu, atendeu e encerrou, por ID do ticket. O banco só responde sobre os tickets
 * que a conta pode ver. Sem resposta, o portal mostra os IDs.
 */
export async function buscarNomes(ids) {
    if (ids.length === 0) return new Map();
    const { data, error } = await estado.cliente.rpc('portal_nomes', { ids }).abortSignal(AbortSignal.timeout(ESPERA_NOMES_MS));
    if (error) console.warn('[Portal] Nomes não carregados:', error.code, error.message);
    return new Map((data || []).map((linha) => [linha.id, linha]));
}

/* ---------- Avisos rápidos ---------- */

let esperaToast = null;
export function avisar(texto) {
    $('toast').textContent = texto;
    $('toast').classList.add('visivel');
    clearTimeout(esperaToast);
    esperaToast = setTimeout(() => $('toast').classList.remove('visivel'), 2500);
}

export async function copiar(texto, confirmacao) {
    try {
        await navigator.clipboard.writeText(texto);
        avisar(confirmacao);
    } catch {
        avisar('O navegador não permitiu copiar.');
    }
}

export function baixarArquivo(conteudo, nome) {
    const url = URL.createObjectURL(conteudo);
    criar('a', { href: url, download: nome }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60 * 1000);
}
