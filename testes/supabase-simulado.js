'use strict';
/** Supabase de mentira: login PKCE, tickets com a regra "autor vê os seus, equipe vê todos" e anexos assinados. */
const crypto = require('node:crypto');
const { Recusa, criarFuncoes } = require('./funcoes-simuladas');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const CORS = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*, authorization, apikey, content-type, x-client-info, x-supabase-api-version, accept-profile, content-profile, prefer, range, x-retry-count',
    'access-control-allow-methods': '*',
    'access-control-expose-headers': 'content-range'
};
const json = (status, corpo, headers = {}) => ({ status, headers: { ...CORS, 'content-type': 'application/json', ...headers }, body: JSON.stringify(corpo) });

/** Padrão do LIKE: % e _ são curingas, e a barra invertida os torna literais */
function comoLike(padrao, opcoes) {
    const partes = padrao.match(/\\.|[^\\]/gs) || [];
    const literal = (texto) => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`^${partes.map((parte) => (parte === '%' ? '.*' : parte === '_' ? '.' : literal(parte.at(-1)))).join('')}$`, opcoes);
}

function sessaoDe(discordId, nome) {
    const parte = (dados) => Buffer.from(JSON.stringify(dados)).toString('base64url');
    const expira = Math.floor(Date.now() / 1000) + 3600;
    return {
        access_token: `${parte({ alg: 'HS256', typ: 'JWT' })}.${parte({ sub: `usuario-${discordId}`, role: 'authenticated', exp: expira })}.assinatura`,
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: expira,
        refresh_token: `renovacao-${discordId}`,
        user: { id: `usuario-${discordId}`, aud: 'authenticated', user_metadata: { provider_id: discordId, full_name: nome } }
    };
}

/** Mesma regra do banco (migracoes/2026-12-29_portal_funcoes.sql, no repositório do bot) */
const mesDe = (data) => new Date(Date.parse(data) - 3 * 60 * 60 * 1000).toISOString().slice(0, 7);

function contarPor(linhas, chaveDe) {
    const totais = new Map();
    for (const linha of linhas) if (chaveDe(linha)) totais.set(chaveDe(linha), (totais.get(chaveDe(linha)) || 0) + 1);
    return [...totais];
}

function criarSupabase({ tickets = [], equipe = [], anexos = [], pessoas = {}, dados = {}, funcoes = true, discordHabilitado = true, conta = { id: '100000000000000001', nome: 'autor.teste' } } = {}) {
    dados = { ...dados }; // cada página tem o seu estado: o objeto do teste não pode ser alterado
    const estado = { tickets, conta, discordHabilitado, retornoDoLogin: null, falhaTickets: null, pedidos: [], desafio: null, dados };

    function lerConta(headers) {
        const token = (headers.Authorization || headers.authorization || '').replace('Bearer ', '');
        const papel = token.split('.').length === 3 ? JSON.parse(Buffer.from(token.split('.')[1], 'base64url')) : {};
        return papel.role === 'authenticated' ? papel.sub.replace('usuario-', '') : null;
    }

    const { FUNCOES, daEquipe, estaBloqueado } = criarFuncoes({ visiveis: (id) => visiveis(id), equipe, pessoas, dados });
    const visiveis = (discordId) => (estaBloqueado(discordId) ? []
        : estado.tickets.filter((ticket) => !ticket.excluido_em && (daEquipe(discordId) || ticket.author_id === discordId)));

    function chamarFuncao(nome, corpo, headers) {
        const discordId = lerConta(headers);
        if (!funcoes) return json(404, { code: 'PGRST202', message: `Could not find the function public.${nome}` });
        if (!discordId) return json(401, { code: '42501', message: `permission denied for function ${nome}` });
        if (Object.hasOwn(FUNCOES, nome)) {
            try {
                return json(200, FUNCOES[nome](discordId, corpo) ?? null);
            } catch (erro) {
                if (!(erro instanceof Recusa)) throw erro;
                // PTxxx é o jeito do PostgREST de escolher o status HTTP
                const status = erro.codigo.startsWith('PT') ? Number(erro.codigo.slice(2)) : erro.codigo === '42501' ? 403 : 400;
                return json(status, { code: erro.codigo, message: erro.message });
            }
        }
        const linhas = visiveis(discordId);
        if (nome === 'portal_nomes') {
            return json(200, linhas.filter(({ id }) => corpo.ids.includes(id))
                .map(({ id, author_id: autor, closer_id: fechou, atendente_id: atendente }) => ({ id, autor: pessoas[autor] ?? null, fechado_por: pessoas[fechou] ?? null, atendente: pessoas[atendente] ?? null })));
        }
        const comResumo = daEquipe(discordId);
        return json(200, {
            equipe: comResumo,
            total: linhas.length,
            tipos: Object.fromEntries(contarPor(linhas, (ticket) => ticket.channel_name.match(/-([^-a-z0-9]+)-/)?.[1])),
            meses: comResumo ? contarPor(linhas, (ticket) => mesDe(ticket.closed_at)).sort().reverse().map(([mes, total]) => ({ mes, total })) : [],
            pessoas: comResumo ? contarPor(linhas, (ticket) => ticket.closer_id).sort((a, b) => b[1] - a[1]).map(([id, total]) => ({ id, nome: pessoas[id] ?? null, total })) : []
        });
    }

    function consultarTickets(url, headers) {
        const discordId = lerConta(headers);
        if (!discordId) return json(401, { code: '42501', message: 'permission denied for table tickets' });

        const busca = url.searchParams;
        const colunas = busca.get('select').split(',');
        const permitidas = ['id', 'channel_id', 'channel_name', 'author_id', 'closer_id', 'closed_at', 'transcript_html', 'excluido_em', 'categoria', 'aberto_em', 'atendente_id'];
        if (colunas.some((coluna) => !permitidas.includes(coluna))) return json(403, { code: '42501', message: 'permission denied for table tickets' });

        let linhas = visiveis(discordId);
        for (const coluna of ['channel_id', 'author_id', 'closer_id']) {
            if (busca.has(coluna)) linhas = linhas.filter((ticket) => `eq.${ticket[coluna]}` === busca.get(coluna));
        }
        for (const condicao of busca.getAll('id')) {
            const [, operador, valor] = condicao.match(/^(in|neq)\.\(?([^)]*)\)?$/);
            linhas = linhas.filter((ticket) => valor.split(',').includes(String(ticket.id)) === (operador === 'in'));
        }
        for (const condicao of busca.getAll('channel_name')) {
            const [, operador, padrao] = condicao.match(/^(i?like)\.(.*)$/s);
            linhas = linhas.filter((ticket) => comoLike(padrao, operador === 'ilike' ? 'is' : 's').test(ticket.channel_name));
        }
        for (const condicao of busca.getAll('closed_at')) {
            const [, operador, valor] = condicao.match(/^(gte|lt)\.(.*)$/);
            linhas = linhas.filter((ticket) => (operador === 'gte') === (Date.parse(ticket.closed_at) >= Date.parse(valor)));
        }
        if (busca.has('or')) {
            const condicoes = busca.get('or').slice(1, -1).split(',').map((condicao) => condicao.split('.eq.'));
            linhas = linhas.filter((ticket) => condicoes.some(([coluna, valor]) => ticket[coluna] === valor));
        }
        const sentido = busca.get('order')?.startsWith('closed_at.asc') ? 1 : -1;
        linhas.sort((a, b) => sentido * a.closed_at.localeCompare(b.closed_at));

        const total = linhas.length;
        const inicio = Number(busca.get('offset') || 0);
        if (inicio > total) return json(416, { code: 'PGRST103', message: 'Requested range not satisfiable' });
        linhas = linhas.slice(inicio, inicio + Number(busca.get('limit') || total));
        const corpo = linhas.map((linha) => Object.fromEntries(colunas.map((coluna) => [coluna, linha[coluna] ?? null])));
        return json(200, corpo, { 'content-range': `${inicio}-${inicio + linhas.length - 1}/${total}` });
    }

    async function backend(requisicao) {
        const url = new URL(requisicao.url);
        if (requisicao.method === 'OPTIONS') return { status: 204, headers: CORS };
        estado.pedidos.push({ metodo: requisicao.method, url, corpo: requisicao.postData });

        if (url.pathname === '/auth/v1/settings') return json(200, { external: { discord: estado.discordHabilitado } });
        if (url.pathname === '/auth/v1/authorize') {
            const destino = new URL(url.searchParams.get('redirect_to'));
            for (const [nome, valor] of Object.entries(estado.retornoDoLogin || { code: 'codigo-de-teste' })) destino.searchParams.set(nome, valor);
            estado.desafio = url.searchParams.get('code_challenge');
            return { status: 302, headers: { location: destino.href } };
        }
        if (url.pathname === '/auth/v1/token') {
            const { auth_code: codigo, code_verifier: verificador } = JSON.parse(requisicao.postData);
            const calculado = crypto.createHash('sha256').update(verificador || '').digest('base64url');
            if (codigo !== 'codigo-de-teste' || calculado !== estado.desafio) return json(400, { error_code: 'bad_code_verifier', msg: 'invalid' });
            return json(200, sessaoDe(estado.conta.id, estado.conta.nome));
        }
        if (url.pathname === '/auth/v1/logout') return { status: 204, headers: CORS };
        if (url.pathname === '/rest/v1/tickets') {
            if (estado.falhaTickets === 'rede') return null;
            if (estado.falhaTickets) return json(estado.falhaTickets.status, estado.falhaTickets.corpo);
            return consultarTickets(url, requisicao.headers);
        }
        if (url.pathname.startsWith('/rest/v1/rpc/')) return chamarFuncao(url.pathname.split('/').at(-1), JSON.parse(requisicao.postData || '{}'), requisicao.headers);
        if (url.pathname === '/storage/v1/object/sign/transcricoes-anexos') {
            const { paths } = JSON.parse(requisicao.postData);
            return json(200, paths.map((caminho) => (anexos.includes(caminho)
                ? { path: caminho, signedURL: `/object/sign/transcricoes-anexos/${caminho}?token=teste`, error: null }
                : { path: caminho, signedURL: null, error: 'Either the object does not exist or you do not have access to it' })));
        }
        if (url.pathname.startsWith('/storage/v1/object/sign/')) return { status: 200, headers: { ...CORS, 'content-type': 'image/png' }, body: PNG };
        return null;
    }

    return { estado, backend };
}

module.exports = { criarSupabase, sessaoDe };
