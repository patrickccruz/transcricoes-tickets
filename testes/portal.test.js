'use strict';
// Rode na raiz do portal: node --test testes/portal.test.js
const { after, before, describe, test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { EXECUTAVEL, abrirNavegador } = require('./navegador');
const { criarSupabase, sessaoDe } = require('./supabase-simulado');

const RAIZ = path.join(__dirname, '..');
const ler = (arquivo) => fs.readFileSync(path.join(RAIZ, arquivo), 'utf8');

const AUTOR = { id: '100000000000000001', nome: 'autor.teste' };
const EQUIPE = { id: '100000000000000002', nome: 'equipe.teste' };
const TICKET = '900000000000000001';
const CHAVE_SESSAO = 'uni-portal-sessao';

const mensagem = (autor, texto, cor = 'rgb(26, 188, 156)') => `
    <div class="mensagem" style="display: flex"><div class="conteudo-msg">
        <span class="nome-autor" style="color: ${cor}">${autor}</span><div class="texto-msg">${texto}</div>
    </div></div>`;
const transcricao = (corpo) => `<!DOCTYPE html><html><head><title>t</title></head><body><main>${corpo}</main></body></html>`;

function ticket(numero, dados = {}) {
    return {
        id: numero,
        channel_id: String(900000000000000000n + BigInt(numero)),
        channel_name: `suporte-${numero}`,
        author_id: AUTOR.id,
        closer_id: EQUIPE.id,
        closed_at: new Date(Date.UTC(2026, 0, 1) - numero * 60000).toISOString(),
        transcript_html: transcricao(mensagem('autor.teste', 'Olá')),
        ...dados
    };
}

describe('arquivos do portal', () => {
    test('a página só carrega scripts próprios e a política bloqueia o resto', () => {
        const html = ler('index.html');
        const politica = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
        const url = ler('app.js').match(/SUPABASE_URL = '([^']+)'/)[1];
        assert.match(politica, /default-src 'none'; script-src 'self';/);
        assert.ok(politica.includes(`connect-src ${url};`));
        assert.deepEqual([...html.matchAll(/<script[^>]*src="([^"]+)"/g)].filter(([, src]) => /^(https?:)?\/\//.test(src)), []);
        assert.doesNotMatch(html, /<script(?![^>]*src=)|\son\w+="/);
        assert.doesNotMatch(ler('app.js'), /innerHTML|insertAdjacentHTML|document\.write/);
    });

    test('as bibliotecas são as versões registradas', () => {
        for (const [, arquivo, hash] of ler('bibliotecas/VERSOES.txt').matchAll(/^(\S+)\r?\n[\s\S]*?SHA-256: (\w{64})/gm)) {
            const conteudo = fs.readFileSync(path.join(RAIZ, 'bibliotecas', arquivo));
            assert.equal(crypto.createHash('sha256').update(conteudo).digest('hex'), hash, arquivo);
            assert.ok(ler('index.html').includes(arquivo) || ler('estilo.css').includes(arquivo), arquivo);
        }
    });
});

describe('portal no navegador', { skip: !EXECUTAVEL && 'Edge ou Chrome não encontrado', concurrency: 4 }, () => {
    let navegador;
    before(async () => { navegador = await abrirNavegador(); });
    after(() => navegador?.fechar());

    /** Abre o portal; com conta, já entra com a sessão salva */
    function abrir(supabase, caminho, { conta, ...opcoes } = {}) {
        const antes = conta && `if (window === top && !sessionStorage.preparado) {
            sessionStorage.preparado = 1;
            localStorage.setItem('${CHAVE_SESSAO}', ${JSON.stringify(JSON.stringify(sessaoDe(conta.id, conta.nome)))});
        }`;
        return navegador.novaPagina({ caminho, backend: supabase.backend, antes, ...opcoes });
    }
    const telaEh = (tela) => `document.body.dataset.tela === '${tela}'`;
    const avisoAberto = `!document.getElementById('aviso').hidden && document.getElementById('aviso-titulo').textContent`;
    const transcricaoPronta = `${telaEh('ticket')} && !document.getElementById('btn-imprimir').disabled`;
    const texto = (pagina, id) => pagina.avaliar(`document.getElementById('${id}').textContent`);
    const clicar = (pagina, seletor) => pagina.avaliar(`document.querySelector('${seletor}').click()`);
    const buscar = (pagina, termo) => pagina.avaliar(`(() => {
        const campo = document.getElementById('search-input');
        campo.value = ${JSON.stringify(termo)};
        campo.dispatchEvent(new Event('input'));
    })()`);
    const consultas = (supabase) => supabase.estado.pedidos.filter(({ url }) => url.pathname === '/rest/v1/tickets');
    const quadro = `document.getElementById('transcript-iframe').contentDocument`;

    test('sem login não consulta tickets; o login com Discord volta para o mesmo ticket', async () => {
        const supabase = criarSupabase({ tickets: [ticket(1)] });
        const pagina = await abrir(supabase, `?id=${TICKET}`);
        await pagina.esperar(avisoAberto);
        assert.equal(await texto(pagina, 'aviso-titulo'), 'Entre para ver a transcrição');
        assert.equal(consultas(supabase).length, 0);

        await clicar(pagina, '#aviso-acoes button');
        await pagina.esperar(transcricaoPronta);
        const autorizacao = supabase.estado.pedidos.find(({ url }) => url.pathname === '/auth/v1/authorize').url.searchParams;
        assert.equal(autorizacao.get('provider'), 'discord');
        assert.equal(autorizacao.get('scopes'), 'identify');
        assert.equal(autorizacao.get('code_challenge_method'), 's256');
        assert.equal(autorizacao.get('redirect_to'), `${navegador.endereco}?id=${TICKET}`);
        assert.equal(await pagina.avaliar('location.href'), `${navegador.endereco}?id=${TICKET}`);
        assert.equal(await texto(pagina, 'val-name'), '#suporte-1');
        assert.equal(await texto(pagina, 'conta-nome'), AUTOR.nome);
        assert.deepEqual(pagina.violacoes, []);
    });

    test('avisa quando o login com Discord não está habilitado, foi cancelado ou expirou', async () => {
        const supabase = criarSupabase({ discordHabilitado: false });
        const pagina = await abrir(supabase, '');
        await pagina.esperar(avisoAberto);
        await clicar(pagina, '#aviso-acoes button');
        await pagina.esperar(`${avisoAberto}.includes('não habilitado')`);
        assert.ok(!supabase.estado.pedidos.some(({ url }) => url.pathname === '/auth/v1/authorize'));

        supabase.estado.discordHabilitado = true;
        supabase.estado.retornoDoLogin = { error: 'access_denied', error_description: '<b>texto de fora</b>' };
        await clicar(pagina, '#aviso-acoes button');
        await pagina.esperar(`${avisoAberto}.startsWith('Entre')`);
        await clicar(pagina, '#aviso-acoes button');
        await pagina.esperar(`document.getElementById('aviso-texto').textContent.includes('cancelado')`);
        assert.equal(await pagina.avaliar('location.search + location.hash'), '');

        await pagina.abrir(`?id=${TICKET}&code=de-outro-navegador`);
        await pagina.esperar(`document.getElementById('aviso-texto').textContent.includes('outro navegador')`);
        assert.equal(await pagina.avaliar('location.search'), `?id=${TICKET}`);
    });

    test('nome de participante e transcrição maliciosos não executam código', async () => {
        const nome = '&lt;img src=x onerror=top.xss=1&gt;';
        const html = transcricao(`
            <script>top.xss = 2</script><img src="x" onerror="top.xss = 3">
            <a id="isca" href="javascript:top.xss=4">isca</a>${mensagem(nome, 'oi')}`);
        const pagina = await abrir(criarSupabase({ tickets: [ticket(1, { transcript_html: html })] }), `?id=${TICKET}`, { conta: AUTOR });
        await pagina.esperar(transcricaoPronta);
        await pagina.avaliar(`${quadro}.getElementById('isca').click()`);
        await new Promise((resolver) => setTimeout(resolver, 200));
        assert.equal(await pagina.avaliar('window.xss ?? null'), null);
        assert.equal(await pagina.avaliar(`document.querySelector('.member-name').textContent`), '<img src=x onerror=top.xss=1>');
        assert.equal(await pagina.avaliar(`document.querySelectorAll('#member-list img').length`), 0);
        assert.equal(await pagina.avaliar(`document.querySelector('.member-item').style.color`), 'rgb(26, 188, 156)');
        assert.doesNotMatch(await pagina.avaliar(`document.getElementById('transcript-iframe').getAttribute('sandbox')`), /allow-scripts/);
    });

    test('a lista mostra só o que a conta pode ver, com busca e páginas, sem baixar transcrições', async () => {
        const tickets = Array.from({ length: 60 }, (_, i) => ticket(i + 1, {
            author_id: i < 3 ? AUTOR.id : '100000000000000009',
            channel_name: i === 40 ? 'denuncia-joao_50%' : `suporte-${i + 1}`
        }));
        const supabase = criarSupabase({ tickets, equipe: [EQUIPE.id] });

        const doAutor = await abrir(supabase, '', { conta: AUTOR });
        await doAutor.esperar(telaEh('lista'));
        assert.equal(await texto(doAutor, 'situacao-lista'), '3 tickets');
        assert.ok(await doAutor.avaliar(`document.getElementById('paginacao').hidden`));

        const daEquipe = await abrir(supabase, '?pagina=99', { conta: EQUIPE });
        await daEquipe.esperar(telaEh('lista'));
        assert.equal(await texto(daEquipe, 'situacao-lista'), '60 tickets');
        assert.equal(await texto(daEquipe, 'pagina-atual'), 'Página 1 de 3');
        await clicar(daEquipe, '#btn-proxima');
        await daEquipe.esperar(`document.getElementById('pagina-atual').textContent === 'Página 2 de 3'`);
        assert.equal(await daEquipe.avaliar(`document.querySelectorAll('.ticket-link').length`), 25);
        assert.equal(await daEquipe.avaliar(`document.querySelector('.ticket-link').getAttribute('href')`), '?id=900000000000000026');
        assert.equal(await daEquipe.avaliar('location.search'), '?pagina=2');

        await buscar(daEquipe, 'joao_50%');
        await daEquipe.esperar(`document.getElementById('situacao-lista').textContent === '1 ticket'`);
        await buscar(daEquipe, '900000000000000007');
        await daEquipe.esperar(`document.querySelector('.ticket-nome').textContent === '#suporte-7'`);
        await buscar(daEquipe, 'nada parecido');
        await daEquipe.esperar(`document.getElementById('situacao-lista').textContent.startsWith('Nenhum ticket encontrado')`);

        for (const { url } of consultas(supabase)) {
            assert.doesNotMatch(url.searchParams.get('select'), /transcript/);
            assert.equal(url.searchParams.get('excluido_em'), 'is.null');
        }
    });

    test('separa ticket sem acesso, falha do banco, falha de rede e sessão expirada', async () => {
        const deOutro = criarSupabase({ tickets: [ticket(1, { author_id: '100000000000000009' })] });
        const semAcesso = await abrir(deOutro, `?id=${TICKET}`, { conta: AUTOR });
        await semAcesso.esperar(avisoAberto);
        assert.equal(await texto(semAcesso, 'aviso-titulo'), 'Transcrição não disponível');
        assert.match(await texto(semAcesso, 'aviso-texto'), /autor\.teste/);

        const pausado = criarSupabase({ tickets: [ticket(1)] });
        pausado.estado.falhaTickets = { status: 540, corpo: { message: 'project paused' } };
        const pagina = await abrir(pausado, `?id=${TICKET}`, { conta: AUTOR });
        await pagina.esperar(avisoAberto);
        assert.equal(await texto(pagina, 'aviso-titulo'), 'Erro de Conexão');
        pausado.estado.falhaTickets = 'rede';
        await clicar(pagina, '#aviso-acoes button');
        await pagina.esperar(`document.getElementById('aviso').hidden`);
        await pagina.esperar(avisoAberto);
        assert.equal(await texto(pagina, 'aviso-titulo'), 'Erro de Conexão');
        pausado.estado.falhaTickets = null;
        await clicar(pagina, '#aviso-acoes button');
        await pagina.esperar(transcricaoPronta);

        const expirado = criarSupabase();
        expirado.estado.falhaTickets = { status: 401, corpo: { code: 'PGRST303', message: 'JWT expired' } };
        const expirada = await abrir(expirado, `?id=${TICKET}`, { conta: AUTOR });
        await expirada.esperar(`document.getElementById('aviso-texto').textContent.includes('expirou')`);
        assert.equal(await expirada.avaliar(`localStorage.getItem('${CHAVE_SESSAO}')`), null);
    });

    test('biblioteca que não carrega mostra erro em vez de carregar para sempre', async () => {
        const pagina = await abrir(criarSupabase(), '', { bloquear: /supabase-js/ });
        await pagina.esperar(avisoAberto);
        assert.equal(await texto(pagina, 'aviso-titulo'), 'O portal não carregou por completo');
    });

    test('anexos recebem URL assinada em lotes; o que não abre é avisado', async () => {
        const caminhos = Array.from({ length: 230 }, (_, i) => `${TICKET}/${i}.png`);
        const corpo = caminhos.slice(0, 228).map((caminho) => `<img data-anexo="${caminho}" alt="foto">`).join('')
            + `<a data-anexo="${caminhos[228]}" data-nome="relatório &amp; notas.pdf">relatório</a><video controls data-anexo="${caminhos[229]}"></video>`
            + `<img id="perdida" data-anexo="${TICKET}/perdida.png" alt="perdida.png">`;
        const supabase = criarSupabase({ tickets: [ticket(1, { transcript_html: transcricao(mensagem('a', corpo)) })], anexos: caminhos });
        const pagina = await abrir(supabase, `?id=${TICKET}`, { conta: AUTOR });
        await pagina.esperar(`${telaEh('ticket')} && ${quadro}.querySelector('.anexo-indisponivel')`);

        const lotes = supabase.estado.pedidos.filter(({ url }) => url.pathname.endsWith('/sign/transcricoes-anexos')).map(({ corpo: envio }) => JSON.parse(envio).paths.length);
        assert.deepEqual(lotes, [100, 100, 31]);
        assert.equal(await pagina.avaliar(`${quadro}.querySelector('.anexo-indisponivel').textContent`), 'Anexo indisponível: perdida.png');
        await pagina.esperar(`[...${quadro}.images].every((imagem) => imagem.naturalWidth === 1)`);
        assert.match(await pagina.avaliar(`${quadro}.querySelector('a').href`), /228\.png\?token=teste&download=relat%C3%B3rio%20%26%20notas\.pdf$/);
        assert.match(await pagina.avaliar(`${quadro}.querySelector('video').src`), /229\.png\?token=teste$/);
        assert.deepEqual(pagina.violacoes, []);
    });

    test('imprime a transcrição inteira, mesmo com busca ativa', async () => {
        const corpo = Array.from({ length: 100 }, (_, i) => mensagem('autor', `linha ${i + 1}.`)).join('');
        const pagina = await abrir(criarSupabase({ tickets: [ticket(1, { transcript_html: transcricao(corpo) })] }), `?id=${TICKET}`, { conta: AUTOR });
        await pagina.esperar(transcricaoPronta);
        await buscar(pagina, 'linha 100.');
        const visiveis = `[...${quadro}.querySelectorAll('.mensagem')].filter((item) => item.getClientRects().length > 0).length`;
        assert.equal(await pagina.avaliar(visiveis), 1);
        assert.equal(await texto(pagina, 'situacao-busca'), '1 de 100 mensagens');

        await pagina.avaliar(`document.getElementById('transcript-iframe').contentWindow.print = () => { window.impressoes = (window.impressoes || 0) + 1; }`);
        await clicar(pagina, '#btn-imprimir');
        await pagina.avaliar(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, cancelable: true }))`);
        assert.equal(await pagina.avaliar('window.impressoes'), 2);
        await pagina.cdp('Emulation.setEmulatedMedia', { media: 'print' });
        await pagina.avaliar(`document.querySelector('.portal').style.setProperty('display', 'flex', 'important')`);
        assert.equal(await pagina.avaliar(visiveis), 100);
    });

    test('sair apaga a sessão e a conversa da tela, mesmo sem rede', async () => {
        const supabase = criarSupabase({ tickets: [ticket(1)] });
        const pagina = await abrir({ backend: (req) => (req.url.includes('/logout') ? null : supabase.backend(req)) }, `?id=${TICKET}`, { conta: AUTOR });
        await pagina.esperar(transcricaoPronta);
        await clicar(pagina, '#btn-sair');
        await pagina.esperar(avisoAberto);
        assert.equal(await texto(pagina, 'aviso-texto'), 'Você saiu da sua conta.');
        assert.equal(await pagina.avaliar(`localStorage.getItem('${CHAVE_SESSAO}')`), null);
        await pagina.esperar(`!${quadro}.querySelector('.mensagem')`);
        assert.equal(await texto(pagina, 'val-name'), '---');
    });

    test('em 390 px a conversa ocupa a largura toda e os painéis abrem por botão', async () => {
        // Como o bot gera: horários ocultos até passar o mouse, inclusive nas mensagens de continuação
        const corpo = `<style>.data-msg, .hora-continuacao { opacity: 0; }</style><span class="data-msg">09:00</span>
            <div class="mensagem mensagem-continuacao"><div class="hora-continuacao">09:01</div><div class="texto-msg">Olá</div></div>`;
        const pagina = await abrir(criarSupabase({ tickets: [ticket(1, { transcript_html: transcricao(corpo) })] }), `?id=${TICKET}`, { conta: AUTOR, largura: 390, altura: 844, celular: true });
        await pagina.esperar(transcricaoPronta);
        for (const classe of ['data-msg', 'hora-continuacao']) {
            assert.equal(await pagina.avaliar(`getComputedStyle(${quadro}.querySelector('.${classe}')).opacity`), '1', classe);
        }
        assert.equal(await pagina.avaliar('document.documentElement.scrollWidth'), 390);
        assert.equal(await pagina.avaliar(`document.getElementById('transcript-iframe').getBoundingClientRect().width`), 390);
        assert.ok(await pagina.avaliar(`document.getElementById('transcript-iframe').getBoundingClientRect().height > 500`));
        assert.ok(await pagina.avaliar(`document.getElementById('btn-imprimir').getBoundingClientRect().right <= 390`));
        const visivel = (id) => pagina.avaliar(`document.getElementById('${id}').getClientRects().length > 0`);
        assert.equal(await visivel('painel-participantes'), false);
        await clicar(pagina, '#btn-participantes');
        assert.equal(await visivel('painel-participantes'), true);
        await clicar(pagina, '#btn-info');
        assert.deepEqual([await visivel('painel-participantes'), await visivel('painel-info')], [false, true]);
    });
});
