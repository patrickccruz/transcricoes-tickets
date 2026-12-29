'use strict';
/**
 * Abre o portal no Edge ou Chrome sem janela, servido em 127.0.0.1, com o Supabase simulado.
 * Nenhuma requisição sai da máquina: o que não é do servidor local cai na função backend do teste.
 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };

const EXECUTAVEL = [
    process.env.NAVEGADOR,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium'
].find((caminho) => caminho && fs.existsSync(caminho));

function servirPortal() {
    const servidor = http.createServer((req, res) => {
        const pedido = decodeURIComponent(new URL(req.url, 'http://local').pathname);
        const arquivo = path.join(RAIZ, pedido.endsWith('/') ? `${pedido}index.html` : pedido);
        if (!arquivo.startsWith(RAIZ) || !fs.existsSync(arquivo)) {
            res.writeHead(404).end();
            return;
        }
        res.writeHead(200, { 'content-type': TIPOS[path.extname(arquivo)] || 'text/plain', 'cache-control': 'no-store' });
        res.end(fs.readFileSync(arquivo));
    });
    return new Promise((resolver) => servidor.listen(0, '127.0.0.1', () => resolver(servidor)));
}

async function abrirNavegador() {
    const servidor = await servirPortal();
    const endereco = `http://127.0.0.1:${servidor.address().port}/`;
    const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-teste-'));
    const processo = spawn(EXECUTAVEL, [
        '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${perfil}`, '--no-first-run',
        '--disable-extensions', '--disable-background-networking', '--disable-component-update', '--disable-sync',
        '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1', 'about:blank'
    ], { stdio: ['ignore', 'ignore', 'pipe'] });

    const urlDepuracao = await new Promise((resolver, rejeitar) => {
        let saida = '';
        processo.stderr.on('data', (pedaco) => {
            saida += pedaco;
            const achado = saida.match(/DevTools listening on (ws:\S+)/);
            if (achado) resolver(achado[1]);
        });
        processo.once('exit', (codigo) => rejeitar(new Error(`O navegador encerrou (${codigo}): ${saida}`)));
    });

    const conexao = new WebSocket(urlDepuracao);
    await new Promise((resolver, rejeitar) => { conexao.onopen = resolver; conexao.onerror = rejeitar; });
    const pendentes = new Map();
    const ouvintes = new Map();
    let proximoId = 0;
    conexao.onmessage = ({ data }) => {
        const mensagem = JSON.parse(data);
        if (mensagem.id) {
            const { resolver, rejeitar, metodo } = pendentes.get(mensagem.id);
            pendentes.delete(mensagem.id);
            if (mensagem.error) rejeitar(new Error(`${metodo}: ${mensagem.error.message}`));
            else resolver(mensagem.result);
        } else {
            ouvintes.get(mensagem.sessionId)?.(mensagem.method, mensagem.params);
        }
    };
    const enviar = (metodo, params = {}, sessionId) => new Promise((resolver, rejeitar) => {
        const id = ++proximoId;
        pendentes.set(id, { resolver, rejeitar, metodo });
        conexao.send(JSON.stringify({ id, method: metodo, params, sessionId }));
    });

    async function novoContexto() {
        const { browserContextId } = await enviar('Target.createBrowserContext');
        return browserContextId;
    }

    /** backend(requisicao) devolve { status, headers, body }, ou null para simular falha de rede */
    async function novaPagina({ caminho = '', backend, largura = 1280, altura = 800, celular = false, contexto, bloquear, antes }) {
        const browserContextId = contexto || await novoContexto();
        const { targetId } = await enviar('Target.createTarget', { url: 'about:blank', browserContextId });
        const { sessionId } = await enviar('Target.attachToTarget', { targetId, flatten: true });
        const cdp = (metodo, params) => enviar(metodo, params, sessionId);
        const pagina = { cdp, externas: [], violacoes: [], console: [] };

        async function interceptar({ requestId, request }) {
            if (request.url.startsWith(endereco)) {
                if (bloquear?.test(request.url)) return cdp('Fetch.failRequest', { requestId, errorReason: 'ConnectionFailed' });
                return cdp('Fetch.continueRequest', { requestId });
            }
            pagina.externas.push(request.url);
            const resposta = await backend?.(request);
            if (!resposta) return cdp('Fetch.failRequest', { requestId, errorReason: 'ConnectionFailed' });
            return cdp('Fetch.fulfillRequest', {
                requestId,
                responseCode: resposta.status || 200,
                responsePhrase: 'Simulado',
                responseHeaders: Object.entries(resposta.headers || {}).map(([name, value]) => ({ name, value: String(value) })),
                body: Buffer.from(resposta.body || '').toString('base64')
            });
        }
        ouvintes.set(sessionId, (metodo, params) => {
            // A página pode ter navegado antes da resposta; nesse caso o pedido já não existe
            if (metodo === 'Fetch.requestPaused') interceptar(params).catch(() => {});
            if (metodo === 'Log.entryAdded' && /Content Security Policy/i.test(params.entry.text)) pagina.violacoes.push(params.entry.text);
            if (metodo === 'Runtime.exceptionThrown') pagina.console.push(params.exceptionDetails.exception?.description);
            if (metodo === 'Runtime.consoleAPICalled') pagina.console.push(params.args.map((arg) => arg.value ?? arg.description).join(' '));
        });

        await Promise.all([cdp('Page.enable'), cdp('Runtime.enable'), cdp('Log.enable'), cdp('Fetch.enable', { patterns: [{ urlPattern: '*' }] })]);
        await cdp('Emulation.setDeviceMetricsOverride', { width: largura, height: altura, deviceScaleFactor: 1, mobile: celular });
        if (celular) await cdp('Emulation.setTouchEmulationEnabled', { enabled: true });
        if (antes) await cdp('Page.addScriptToEvaluateOnNewDocument', { source: antes });

        pagina.avaliar = async (expressao) => {
            const { result, exceptionDetails } = await cdp('Runtime.evaluate', { expression: expressao, awaitPromise: true, returnByValue: true, userGesture: true });
            if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
            return result.value;
        };
        pagina.esperar = async (expressao, limiteMs = 12000) => {
            const fim = Date.now() + limiteMs;
            while (Date.now() < fim) {
                // Durante uma navegação a avaliação falha; tenta de novo
                if (await pagina.avaliar(`Boolean(${expressao})`).catch(() => false)) return;
                await new Promise((resolver) => setTimeout(resolver, 25));
            }
            const tela = await pagina.avaliar('document.body.innerText').catch(() => '(sem página)');
            throw new Error(`Tempo esgotado esperando: ${expressao}\nTela: ${tela}\nConsole: ${pagina.console.join('\n')}`);
        };
        pagina.captura = async (arquivo) => {
            const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
            fs.writeFileSync(arquivo, Buffer.from(data, 'base64'));
        };
        pagina.abrir = (destino) => cdp('Page.navigate', { url: endereco + destino });

        await pagina.abrir(caminho);
        return pagina;
    }

    async function fechar() {
        const encerrado = new Promise((resolver) => processo.once('exit', resolver));
        await enviar('Browser.close').catch(() => {});
        await encerrado;
        conexao.close();
        servidor.closeAllConnections();
        await new Promise((resolver) => servidor.close(resolver));
        try {
            fs.rmSync(perfil, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
        } catch {
            // O Windows pode segurar arquivos do perfil por instantes; ficam na pasta temporária
        }
    }

    return { endereco, novoContexto, novaPagina, fechar };
}

module.exports = { EXECUTAVEL, abrirNavegador };
