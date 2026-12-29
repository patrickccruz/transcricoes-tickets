'use strict';
/** Supabase de mentira: login PKCE, tickets com a regra "autor vê os seus, equipe vê todos" e anexos assinados. */
const crypto = require('node:crypto');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const CORS = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*, authorization, apikey, content-type, x-client-info, x-supabase-api-version, accept-profile, content-profile, prefer, range, x-retry-count',
    'access-control-allow-methods': '*',
    'access-control-expose-headers': 'content-range'
};
const json = (status, corpo, headers = {}) => ({ status, headers: { ...CORS, 'content-type': 'application/json', ...headers }, body: JSON.stringify(corpo) });

/** Padrão do ILIKE: % e _ são curingas, e a barra invertida os torna literais */
function comoIlike(padrao) {
    const partes = padrao.match(/\\.|[^\\]/gs) || [];
    const literal = (texto) => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`^${partes.map((parte) => (parte === '%' ? '.*' : parte === '_' ? '.' : literal(parte.at(-1)))).join('')}$`, 'is');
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

function criarSupabase({ tickets = [], equipe = [], anexos = [], discordHabilitado = true, conta = { id: '100000000000000001', nome: 'autor.teste' } } = {}) {
    const estado = { tickets, conta, discordHabilitado, retornoDoLogin: null, falhaTickets: null, pedidos: [], desafio: null };

    function consultarTickets(url, headers) {
        const token = (headers.Authorization || headers.authorization || '').replace('Bearer ', '');
        const papel = token.split('.').length === 3 ? JSON.parse(Buffer.from(token.split('.')[1], 'base64url')) : {};
        if (papel.role !== 'authenticated') return json(401, { code: '42501', message: 'permission denied for table tickets' });

        const discordId = papel.sub.replace('usuario-', '');
        const busca = url.searchParams;
        const colunas = busca.get('select').split(',');
        const permitidas = ['id', 'channel_id', 'channel_name', 'author_id', 'closer_id', 'closed_at', 'transcript_html', 'excluido_em'];
        if (colunas.some((coluna) => !permitidas.includes(coluna))) return json(403, { code: '42501', message: 'permission denied for table tickets' });

        let linhas = estado.tickets.filter((ticket) => !ticket.excluido_em && (equipe.includes(discordId) || ticket.author_id === discordId));
        if (busca.has('channel_id')) linhas = linhas.filter((ticket) => `eq.${ticket.channel_id}` === busca.get('channel_id'));
        if (busca.has('channel_name')) {
            linhas = linhas.filter((ticket) => comoIlike(busca.get('channel_name').replace('ilike.', '')).test(ticket.channel_name));
        }
        if (busca.has('or')) {
            const condicoes = busca.get('or').slice(1, -1).split(',').map((condicao) => condicao.split('.eq.'));
            linhas = linhas.filter((ticket) => condicoes.some(([coluna, valor]) => ticket[coluna] === valor));
        }
        linhas.sort((a, b) => b.closed_at.localeCompare(a.closed_at));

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
