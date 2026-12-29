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
const MODULOS = fs.readdirSync(path.join(RAIZ, 'js')).map((arquivo) => `js/${arquivo}`);

const AUTOR = { id: '100000000000000001', nome: 'autor.teste' };
const EQUIPE = { id: '100000000000000002', nome: 'equipe.teste' };
const TICKET = '900000000000000001';
const CHAVE_SESSAO = 'uni-portal-sessao';

const idDaMensagem = (minuto) => String(BigInt(Date.UTC(2026, 0, 1, 12, minuto) - 1420070400000) << 22n);
const mensagem = (autor, texto, cor = 'rgb(26, 188, 156)', minuto = null) => `
    <div class="mensagem" style="display: flex"${minuto === null ? '' : ` id="msg-${idDaMensagem(minuto)}"`}><div class="conteudo-msg">
        <div class="header-msg"><span class="nome-autor" style="color: ${cor}">${autor}</span></div><div class="texto-msg">${texto}</div>
    </div></div>`;
const continuacao = (texto, minuto) => `<div class="mensagem mensagem-continuacao" id="msg-${idDaMensagem(minuto)}"><div class="conteudo-msg"><div class="texto-msg">${texto}</div></div></div>`;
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
        const url = ler('js/base.js').match(/SUPABASE_URL = '([^']+)'/)[1];
        assert.match(politica, /default-src 'none'; script-src 'self';/);
        assert.ok(politica.includes(`connect-src ${url};`));
        assert.deepEqual([...html.matchAll(/<script[^>]*src="([^"]+)"/g)].filter(([, src]) => /^(https?:)?\/\//.test(src)), []);
        assert.doesNotMatch(html, /<script(?![^>]*src=)|\son\w+="/);
        for (const modulo of MODULOS) assert.doesNotMatch(ler(modulo), /innerHTML|insertAdjacentHTML|document\.write/, modulo);
    });

    test('as bibliotecas são as versões registradas', () => {
        for (const [, arquivo, hash] of ler('bibliotecas/VERSOES.txt').matchAll(/^(\S+)\r?\n[\s\S]*?SHA-256: (\w{64})/gm)) {
            const conteudo = fs.readFileSync(path.join(RAIZ, 'bibliotecas', arquivo));
            assert.equal(crypto.createHash('sha256').update(conteudo).digest('hex'), hash, arquivo);
            assert.ok(ler('index.html').includes(arquivo) || ler('css/portal.css').includes(arquivo), arquivo);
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
        assert.equal(await texto(pagina, 'aviso-titulo'), 'Entre para ver a conversa');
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
        assert.equal(await pagina.avaliar(`document.querySelector('.pessoa .avatar').style.getPropertyValue('--cor')`), 'rgb(26, 188, 156)');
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
        assert.equal(await texto(semAcesso, 'aviso-titulo'), 'Conversa não disponível');
        assert.match(await texto(semAcesso, 'aviso-texto'), /autor\.teste/);

        const pausado = criarSupabase({ tickets: [ticket(1)] });
        pausado.estado.falhaTickets = { status: 540, corpo: { message: 'project paused' } };
        const pagina = await abrir(pausado, `?id=${TICKET}`, { conta: AUTOR });
        await pagina.esperar(avisoAberto);
        assert.equal(await texto(pagina, 'aviso-titulo'), 'Erro de conexão');
        pausado.estado.falhaTickets = 'rede';
        await clicar(pagina, '#aviso-acoes button');
        await pagina.esperar(`document.getElementById('aviso').hidden`);
        await pagina.esperar(avisoAberto);
        assert.equal(await texto(pagina, 'aviso-titulo'), 'Erro de conexão');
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
        assert.equal(await pagina.avaliar(visiveis), 100);
        await clicar(pagina, '#btn-so-encontradas');
        assert.equal(await pagina.avaliar(visiveis), 1);

        await pagina.avaliar(`document.getElementById('transcript-iframe').contentWindow.print = () => { window.impressoes = (window.impressoes || 0) + 1; }`);
        await clicar(pagina, '#btn-imprimir');
        await pagina.esperar(`window.impressoes === 1 && !document.getElementById('btn-imprimir').disabled`);
        await pagina.avaliar(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, cancelable: true }))`);
        await pagina.esperar('window.impressoes === 2');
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

    test('em 390 px a conversa ocupa a largura toda e o painel abre por botão', async () => {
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
        assert.equal(await visivel('painel'), false);
        await clicar(pagina, '#btn-painel');
        await clicar(pagina, '#aba-pessoas');
        assert.deepEqual([await visivel('painel-pessoas'), await visivel('painel-detalhes')], [true, false]);
        await clicar(pagina, '#btn-fechar-painel');
        assert.equal(await visivel('painel'), false);
    });

    const escolher = (pagina, id, valor) => pagina.avaliar(`(() => {
        const campo = document.getElementById('${id}');
        campo.value = ${JSON.stringify(valor)};
        campo.dispatchEvent(new Event('change'));
    })()`);
    const titulos = (pagina) => pagina.avaliar(`[...document.querySelectorAll('.ticket-numero')].map((item) => item.textContent)`);
    const situacao = (valor) => `document.getElementById('situacao-lista').textContent === '${valor}'`;
    const OUTRA = '100000000000000003';
    const TICKETS_COM_TIPO = [
        ticket(1, { channel_name: '🚫-0204-🧰-suporte-autor-teste-equipe-teste', closed_at: '2026-08-01T03:30:00Z' }),
        ticket(2, { channel_name: '🚫-0203-🚫-denuncia-fulano-equipe-teste', author_id: '100000000000000009', closed_at: '2026-08-01T02:30:00Z' }),
        ticket(3, { channel_name: '✅-0202-🧰-suporte-fulano', author_id: '100000000000000009', closer_id: OUTRA, closed_at: '2026-07-10T12:00:00Z' }),
        ticket(4, { channel_name: 'canal-renomeado', author_id: '100000000000000009', closer_id: OUTRA, closed_at: '2026-06-10T12:00:00Z' })
    ];

    test('a equipe filtra por tipo, mês e pessoa, e a conversa volta para a lista filtrada', async () => {
        const pessoas = { [AUTOR.id]: 'autor.teste', [EQUIPE.id]: 'equipe.teste', [OUTRA]: 'outra.pessoa' };
        const supabase = criarSupabase({ tickets: TICKETS_COM_TIPO, equipe: [EQUIPE.id], pessoas });
        const pagina = await abrir(supabase, '', { conta: EQUIPE });
        await pagina.esperar(`${telaEh('lista')} && !document.getElementById('resumo').hidden`);
        assert.deepEqual(await titulos(pagina), ['0204', '0203', '0202']);
        assert.equal(await pagina.avaliar(`document.querySelector('.ticket-pessoas').textContent`), 'Aberto por autor.testeEncerrado por você');
        assert.deepEqual(await pagina.avaliar(`[...document.querySelectorAll('#filtro-tipos button')].map((item) => item.textContent)`), ['Todos4', '🧰 Suporte2', '🚫 Denúncia1']);
        // 2h30 em UTC ainda é o último dia do mês anterior em Brasília
        assert.deepEqual(await pagina.avaliar(`[...document.querySelectorAll('#resumo-meses button')].map((item) => item.textContent)`), ['agosto de 20261', 'julho de 20262', 'junho de 20261']);

        await clicar(pagina, '[data-tipo="denuncia"]');
        await pagina.esperar(situacao('1 ticket'));
        assert.deepEqual(await titulos(pagina), ['0203']);
        await clicar(pagina, '#btn-limpar');
        await pagina.esperar(situacao('4 tickets'));
        await clicar(pagina, '[data-chave="2026-07"]');
        await pagina.esperar(situacao('2 tickets'));
        await escolher(pagina, 'filtro-ordem', 'antigos');
        await pagina.esperar(`document.querySelector('.ticket-numero').textContent === '0202'`);
        await escolher(pagina, 'filtro-pessoa', OUTRA);
        await pagina.esperar(situacao('1 ticket'));
        await buscar(pagina, 'nada');
        await pagina.esperar(situacao('Nenhum ticket encontrado com estes filtros.'));
        await buscar(pagina, '');
        await pagina.esperar(situacao('1 ticket'));

        const filtros = `?periodo=2026-07&pessoa=${OUTRA}&ordem=antigos`;
        assert.equal(await pagina.avaliar('location.search'), filtros);
        await clicar(pagina, '.ticket-link');
        await pagina.esperar(transcricaoPronta);
        assert.equal(await texto(pagina, 'val-titulo'), '🧰 Suporte 0202');
        assert.equal(await pagina.avaliar(`document.querySelector('.voltar').getAttribute('href')`), `./${filtros}`);
        await clicar(pagina, '.voltar');
        await pagina.esperar(`${telaEh('lista')} && ${situacao('1 ticket')}`);
        assert.equal(await pagina.avaliar(`document.getElementById('filtro-pessoa').value`), OUTRA);
    });

    test('quem não é da equipe não recebe o resumo; sem as funções do banco, a lista mostra os IDs', async () => {
        const doAutor = await abrir(criarSupabase({ tickets: TICKETS_COM_TIPO, equipe: [EQUIPE.id] }), '', { conta: AUTOR });
        await doAutor.esperar(`${telaEh('lista')} && document.querySelector('#filtro-tipos .total')`);
        assert.ok(await doAutor.avaliar(`document.getElementById('resumo').hidden && document.getElementById('campo-pessoa').hidden`));

        const semFuncoes = await abrir(criarSupabase({ tickets: TICKETS_COM_TIPO, equipe: [EQUIPE.id], funcoes: false }), '', { conta: EQUIPE });
        await semFuncoes.esperar(telaEh('lista'));
        assert.equal(await semFuncoes.avaliar(`document.querySelector('.ticket-pessoas').textContent`), `Aberto por ${AUTOR.id}Encerrado por você`);
        await clicar(semFuncoes, '[data-tipo="suporte"]');
        await semFuncoes.esperar(situacao('2 tickets'));
        await clicar(semFuncoes, '.ticket-link');
        await semFuncoes.esperar(transcricaoPronta);
        assert.equal(await texto(semFuncoes, 'val-author'), AUTOR.id);
    });

    const CONVERSA = transcricao(`<div class="separador-data"><span>01/01/2026</span></div>
        ${mensagem('Ana', 'O carro sumiu da garagem', 'rgb(0, 0, 80)', 0)}${continuacao('Não sei o que fazer', 1)}
        ${mensagem('Beto', 'Em qual garagem?', 'rgb(26, 188, 156)', 5)}${mensagem('Ana', 'Na garagem do centro<br>obrigada', 'rgb(0, 0, 80)', 65)}`);
    const visiveisNaConversa = `[...${quadro}.querySelectorAll('.mensagem')].filter((item) => item.getClientRects().length > 0).map((item) => item.querySelector('.texto-msg').textContent)`;
    const marcada = `${quadro}.querySelector('.portal-atual .texto-msg')?.textContent`;

    test('a busca na conversa ignora acentos, destaca, anda entre os resultados e filtra', async () => {
        const pagina = await abrir(criarSupabase({ tickets: [ticket(1, { transcript_html: CONVERSA })] }), `?id=${TICKET}`, { conta: AUTOR });
        await pagina.esperar(transcricaoPronta);
        const tecla = (nome, shift = false) => pagina.avaliar(`document.getElementById('search-input').dispatchEvent(new KeyboardEvent('keydown', { key: '${nome}', shiftKey: ${shift}, cancelable: true }))`);

        await buscar(pagina, 'garagem');
        assert.equal(await texto(pagina, 'situacao-busca'), '1 de 3');
        assert.equal((await pagina.avaliar(visiveisNaConversa)).length, 4);
        assert.equal(await pagina.avaliar(`document.getElementById('transcript-iframe').contentWindow.CSS.highlights.get('portal-busca').size`), 3);
        await tecla('Enter');
        assert.equal(await pagina.avaliar(marcada), 'Em qual garagem?');
        await tecla('Enter', true);
        await tecla('Enter', true);
        assert.equal(await texto(pagina, 'situacao-busca'), '3 de 3');

        await clicar(pagina, '#btn-so-encontradas');
        await buscar(pagina, 'NAO SEI');
        assert.deepEqual(await pagina.avaliar(visiveisNaConversa), ['Não sei o que fazer']);
        assert.equal(await pagina.avaliar(`${quadro}.querySelector('.mensagem-continuacao').dataset.portalAutor`), 'Ana, 01/01/2026, 09:01');
        await buscar(pagina, 'inexistente');
        assert.equal(await texto(pagina, 'situacao-busca'), 'Nenhuma mensagem');
        assert.equal(await pagina.avaliar(`${quadro}.querySelector('.separador-data').getClientRects().length`), 0);
        await tecla('Escape');
        assert.equal((await pagina.avaliar(visiveisNaConversa)).length, 4);
    });

    test('filtra por pessoa, resume a conversa e baixa em texto', async () => {
        const pagina = await abrir(criarSupabase({ tickets: [ticket(1, { transcript_html: CONVERSA })], pessoas: { [AUTOR.id]: 'ana.rp', [EQUIPE.id]: 'beto.staff' } }), `?id=${TICKET}`, { conta: AUTOR });
        await pagina.esperar(`${transcricaoPronta} && document.getElementById('val-closer-nome').textContent`);
        assert.equal(await texto(pagina, 'val-closer-nome'), 'beto.staff');
        assert.equal(await texto(pagina, 'val-duracao'), '1 h 5 min');
        assert.equal(await texto(pagina, 'val-inicio'), '01/01/2026, 09:00:00');
        assert.deepEqual(await pagina.avaliar(`[...document.querySelectorAll('.pessoa')].map((item) => item.textContent)`), ['AAna3', 'BBeto1']);

        await clicar(pagina, '.pessoa');
        assert.equal((await pagina.avaliar(visiveisNaConversa)).length, 3);
        assert.equal(await texto(pagina, 'texto-pessoa'), 'Mostrando só as mensagens de Ana (3).');
        await clicar(pagina, '#btn-todas');
        assert.equal((await pagina.avaliar(visiveisNaConversa)).length, 4);
        // A cor de cargo escura foi clareada para o fundo do portal
        assert.notEqual(await pagina.avaliar(`${quadro}.querySelector('.nome-autor').style.color`), 'rgb(0, 0, 80)');

        await pagina.avaliar(`URL.createObjectURL = (arquivo) => { window.baixado = arquivo; return 'blob:teste'; }`);
        await clicar(pagina, '#btn-baixar');
        const baixado = await pagina.avaliar('window.baixado.text()');
        assert.match(baixado, /Aberto por: ana\.rp \(100000000000000001\)/);
        assert.match(baixado, /Encerrado por: beto\.staff \(100000000000000002\)/);
        assert.match(baixado, /\[01\/01\/2026, 09:01:00\] Ana: Não sei o que fazer\r\n/);
        assert.match(baixado, /Ana: Na garagem do centro\r\n {4}obrigada$/);
    });

    test('o link de uma mensagem abre a conversa nela e pode ser copiado', async () => {
        const corpo = Array.from({ length: 50 }, (_, i) => mensagem('Ana', `linha ${i}<br><br><br>`, undefined, i)).join('');
        const supabase = criarSupabase({ tickets: [ticket(1, { transcript_html: transcricao(corpo) })] });
        const endereco = `?id=${TICKET}&msg=${idDaMensagem(40)}`;
        const pagina = await abrir(supabase, endereco, { conta: AUTOR });
        await pagina.esperar(`${transcricaoPronta} && ${marcada}`);
        assert.equal(await pagina.avaliar(marcada), 'linha 40');
        assert.ok(await pagina.avaliar(`(() => { const { top, bottom } = ${quadro}.querySelector('.portal-atual').getBoundingClientRect(); return top >= 0 && bottom <= document.getElementById('transcript-iframe').clientHeight; })()`));

        await pagina.avaliar(`navigator.clipboard.writeText = async (valor) => { window.copiado = valor; }`);
        await pagina.avaliar(`${quadro}.querySelectorAll('.portal-link')[40].click()`);
        assert.equal(await pagina.avaliar('window.copiado'), navegador.endereco + endereco);
        await pagina.esperar(`document.getElementById('toast').textContent === 'Link da mensagem copiado'`);
        await clicar(pagina, '#btn-copiar-link');
        assert.equal(await pagina.avaliar('window.copiado'), `${navegador.endereco}?id=${TICKET}`);
    });

    test('a galeria reúne imagens e arquivos e abre o visualizador', async () => {
        const caminhos = ['1.png', '2.png', 'nota.pdf'].map((nome) => `${TICKET}/${nome}`);
        const corpo = mensagem('Ana', '', undefined, 0).replace('</div></div>', `</div>
            <div class="anexo-imagem"><img data-anexo="${caminhos[0]}" alt="um.png"></div><div class="anexo-imagem"><img data-anexo="${caminhos[1]}" alt="dois.png"></div>
            <div class="anexo-arquivo"><div class="arquivo-info"><a data-anexo="${caminhos[2]}" data-nome="nota.pdf">nota.pdf</a></div></div>
            <div class="anexo-arquivo"><div class="arquivo-info"><a href="javascript:top.xss=1">isca</a></div></div></div>`);
        const pagina = await abrir(criarSupabase({ tickets: [ticket(1, { transcript_html: transcricao(corpo) })], anexos: caminhos }), `?id=${TICKET}`, { conta: AUTOR });
        await pagina.esperar(`${transcricaoPronta} && document.querySelectorAll('#galeria button').length === 2`);
        assert.equal(await texto(pagina, 'aba-anexos'), 'Anexos (3)');
        assert.deepEqual(await pagina.avaliar(`[...document.querySelectorAll('#arquivos button')].map((item) => item.textContent)`), ['nota.pdf']);

        const aberto = `document.getElementById('visualizador').open`;
        await clicar(pagina, '#galeria button');
        assert.equal(await texto(pagina, 'foto-nome'), 'um.png (1 de 2)');
        assert.equal(await texto(pagina, 'foto-origem'), 'Ana, 01/01/2026, 09:00');
        await clicar(pagina, '#btn-foto-proxima');
        assert.equal(await texto(pagina, 'foto-nome'), 'dois.png (2 de 2)');
        assert.ok(await pagina.avaliar(`document.getElementById('btn-foto-proxima').disabled`));
        await pagina.esperar(`document.getElementById('foto').naturalWidth === 1`);
        await clicar(pagina, '#btn-foto-conversa');
        assert.equal(await pagina.avaliar(aberto), false);
        assert.ok(await pagina.avaliar(`Boolean(${quadro}.querySelector('.portal-atual'))`));
        await pagina.avaliar(`${quadro}.querySelector('.anexo-imagem img').click()`);
        assert.equal(await pagina.avaliar(aberto), true);
        assert.deepEqual(pagina.violacoes, []);
    });
});
