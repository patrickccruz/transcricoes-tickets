import { $, CHAVE_LISTA, DATA_COMPLETA, avisar, baixarArquivo, buscarNomes, contar, copiar, criar, criarIcone, estado, formatarData, formatarDuracao, lerNomeDoCanal, meuId, parametros, pintarAvatar, ticketId } from './base.js';
import { mostrarSemAcesso, tratarErroDeConsulta } from './conta.js';
import { limparAtendimento, mostrarAtendimento } from './atendimento.js';
import { aoLimpar, mostrarCarregando, telaAtual, trocarTela } from './telas.js';
import { simplificar } from './trecho.js';
import { abrirVisualizador, fecharVisualizador } from './visualizador.js';

const BUCKET_ANEXOS = 'transcricoes-anexos';
const ANEXOS_POR_LOTE = 100;
const VALIDADE_ANEXOS_S = 60 * 60;
const RENOVACAO_ANEXOS_MS = 50 * 60 * 1000;
const ESPERA_IMAGENS_MS = 15 * 1000;
const EPOCA_DISCORD = 1420070400000;
const AVATAR_ACEITO = /^(?:data:image\/[\w.+-]+;base64,[A-Za-z0-9+/=]+|https:\/\/cdn\.discordapp\.com\/[\w/.?=&%-]+)$/;

// Aplicado dentro da transcrição. As já salvas escondem o horário até passar o mouse (não existe no
// celular nem no papel) e usam letras claras, ilegíveis na impressão sem fundo.
const CSS_CONVERSA = `
    .embed, .texto-msg, .arquivo-info { overflow-wrap: anywhere; }
    .anexo-indisponivel { display: inline-block; margin-top: 4px; color: var(--text-muted); font-style: italic; }
    .data-msg, .hora-continuacao { opacity: 1 !important; }
    video { max-width: 100%; }
    @media screen {
        :root {
            --bg-main: #04080a; --bg-secondary: #0c1519; --bg-tertiary: #101b1f; --embed-bg: #0c1519;
            --text-normal: #dce7e9; --text-muted: #8fa5ab; --text-link: #22d3e6;
            --font-main: 'gg sans', 'Segoe UI', system-ui, 'Noto Sans', 'Helvetica Neue', Arial, sans-serif;
        }
        html { color-scheme: dark; scrollbar-width: thin; scrollbar-color: #2b4047 transparent; }
        .header-transcricao, .footer-transcricao { display: none; }
        .container { max-width: 1000px; margin: 0 auto; padding: 12px 0 40px; }
        .mensagem { position: relative; padding-right: 48px; }
        .mensagem:not(.mensagem-continuacao) { margin-top: 12px; }
        .mensagem-continuacao .avatar { height: 0; margin-top: 0; }
        .mensagem:hover { background: #091013; }
        .data-msg { margin-left: 0; }
        .tag-bot { background: #2b4047; }
        .mencao, .mencao-cargo, .mencao-canal { background: #0b3a42; color: #b9f3fa; cursor: default; }
        .mencao:hover { background: #0b3a42; }
        .nome-autor { cursor: default; }
        .nome-autor:hover { text-decoration: none; }
        .anexo-imagem img, img.embed-imagem { cursor: zoom-in; }
        .anexo-imagem img:hover { transform: none; }
        .portal-oculta { display: none !important; }
        .portal-atual, .portal-atual:hover { background: #0b2a30; }
        .mensagem[data-portal-autor] .conteudo-msg::before {
            content: attr(data-portal-autor); display: block; color: var(--text-muted); font-size: 13px; font-weight: 600;
        }
        .portal-link {
            position: absolute; top: 2px; right: 12px; display: flex; padding: 5px; border-radius: 6px;
            color: var(--text-muted); opacity: 0;
        }
        .portal-link svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
        .mensagem:hover .portal-link, .portal-link:focus-visible { opacity: 1; }
        .portal-link:hover { color: #22d3e6; background: #101b1f; }
        ::highlight(portal-busca) { background: #22d3e6; color: #021317; }
    }
    @media screen and (hover: none) { .portal-link { display: none; } }
    @media print {
        :root {
            --bg-main: #fff; --bg-secondary: #f2f3f5; --bg-tertiary: #e3e5e8; --embed-bg: #f2f3f5;
            --text-normal: #1e1f22; --text-muted: #4e5058; --text-link: #0056b3;
        }
        .portal-link { display: none; }
        .nome-autor, .embed-titulo, code, .mencao, .mencao-cargo, .mencao-canal, .anexo-ausente, .aviso-ausentes { color: #1e1f22 !important; }
        .mensagem, .embed, .anexo-imagem { break-inside: avoid; }
    }
`;

const quadro = $('transcript-iframe');
const campoBusca = $('search-input');

let ticket = null;
let nomes = null;
let mensagens = [];
let separadores = [];
let pessoas = [];
let pessoaEscolhida = null;
let achadas = [];
let atual = -1;
let renovacaoAnexos = null;

/* ---------- Abertura ---------- */

export async function abrirTicket() {
    campoBusca.placeholder = 'Buscar nesta conversa';
    campoBusca.setAttribute('aria-label', 'Buscar mensagens nesta conversa');
    for (const link of document.querySelectorAll('.link-lista')) link.href = `./${sessionStorage.getItem(CHAVE_LISTA) || ''}`;
    mostrarCarregando('Carregando a conversa...');

    const pedido = ++estado.pedido;
    const { data, error, status } = await estado.cliente
        .from('tickets')
        .select('id, channel_id, channel_name, author_id, closer_id, closed_at, aberto_em, atendente_id, transcript_html')
        .eq('channel_id', ticketId)
        .is('excluido_em', null)
        .maybeSingle();
    if (pedido !== estado.pedido) return;

    if (error) {
        tratarErroDeConsulta(error, status, abrirTicket);
        return;
    }
    if (!data) {
        mostrarSemAcesso();
        return;
    }

    const { transcript_html: html, ...dados } = data;
    ticket = dados;
    mostrarFicha();
    buscarNomes([ticket.id]).then((resposta) => {
        if (pedido !== estado.pedido) return;
        nomes = resposta.get(ticket.id);
        mostrarFicha();
    });
    mostrarAtendimento(ticket, () => pedido === estado.pedido);

    $('sem-conteudo').hidden = Boolean(html);
    if (html) {
        quadro.onload = () => prepararConversa(quadro.contentDocument);
        quadro.srcdoc = html;
    }
    trocarTela('ticket');
}

const nomeDe = (id, nome) => (id && id === meuId() ? 'você' : nome || '');

function mostrarFicha() {
    const { emoji, titulo } = lerNomeDoCanal(ticket.channel_name);
    const datas = mensagens.map(({ data }) => data).filter(Boolean);
    const duracao = datas.length > 1 ? formatarDuracao(Math.max(...datas) - Math.min(...datas)) : '';
    const abriu = nomeDe(ticket.author_id, nomes?.autor);

    $('val-titulo').textContent = emoji ? `${emoji} ${titulo}` : titulo;
    $('val-resumo').textContent = [
        abriu && `Aberto por ${abriu}`,
        `Encerrado em ${formatarData(ticket.closed_at)}`,
        mensagens.length > 0 && contar(mensagens.length, 'mensagem', 'mensagens')
    ].filter(Boolean).join(' · ');
    $('val-name').textContent = `#${ticket.channel_name || 'ticket-sem-nome'}`;
    $('val-id').textContent = ticket.channel_id;
    $('val-author').textContent = ticket.author_id || 'Desconhecido';
    $('val-author-nome').textContent = abriu;
    $('val-closer').textContent = ticket.closer_id || 'Sistema';
    $('val-closer-nome').textContent = nomeDe(ticket.closer_id, nomes?.fechado_por);
    $('val-atendente').textContent = nomeDe(ticket.atendente_id, nomes?.atendente || ticket.atendente_id);
    $('ficha-atendente').hidden = !ticket.atendente_id;
    $('val-date').textContent = formatarData(ticket.closed_at, DATA_COMPLETA);
    $('val-inicio').textContent = datas.length > 0 ? formatarData(Math.min(...datas), DATA_COMPLETA) : '---';
    $('val-duracao').textContent = duracao || '---';
    $('val-mensagens').textContent = mensagens.length || '---';
    document.title = `${titulo} | Tickets | UiN`;
}

function prepararConversa(doc) {
    const estilo = doc.createElement('style');
    estilo.textContent = CSS_CONVERSA;
    doc.head.append(estilo);

    for (const link of doc.querySelectorAll('a[href]')) {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
    }
    doc.addEventListener('keydown', aoTeclar);
    // Alguns navegadores ignoram cliques dentro do iframe sem scripts: o painel oferece as mesmas ações
    doc.addEventListener('click', aoClicarNaConversa);

    lerMensagens(doc);
    mostrarFicha();
    mostrarPessoas();
    atualizarConversa();
    irParaMensagemDoLink(carregarAnexos());
    clearInterval(renovacaoAnexos);
    renovacaoAnexos = setInterval(carregarAnexos, RENOVACAO_ANEXOS_MS);
    $('btn-imprimir').disabled = false;
    $('btn-baixar').disabled = false;
}

function lerMensagens(doc) {
    const porChave = new Map();
    let pessoa = null;
    mensagens = [...doc.querySelectorAll('.mensagem')].map((elemento) => {
        const autor = elemento.querySelector('.nome-autor');
        if (autor) {
            const nome = autor.textContent.trim();
            const chave = autor.title || nome;
            autor.style.color = clarear(autor.style.color);
            if (!porChave.has(chave)) {
                porChave.set(chave, { nome, cor: autor.style.color, imagem: lerAvatar(elemento), bot: autor.classList.contains('bot'), total: 0 });
            }
            pessoa = porChave.get(chave);
        }
        if (pessoa) pessoa.total++;

        const [, id] = elemento.id.match(/^msg-(\d{15,21})$/) || [];
        const mensagem = {
            elemento, id, pessoa,
            continuacao: !autor,
            busca: simplificar(elemento.textContent),
            // O ID do Discord guarda o momento do envio
            data: id ? Number(BigInt(id) >> 22n) + EPOCA_DISCORD : null
        };
        if (id) elemento.append(criarLinkDaMensagem(doc, id));
        return mensagem;
    });
    pessoas = [...porChave.values()].filter(({ nome }) => nome);
    separadores = [...doc.querySelectorAll('.separador-data')].filter((elemento) => /^\d{2}\/\d{2}\/\d{4}$/.test(elemento.textContent.trim()));
}

/** Cores escuras de cargo ficariam ilegíveis no fundo do portal */
function clarear(cor) {
    const [r, g, b] = (cor.match(/\d+/g) || []).map(Number);
    if (b === undefined) return cor;
    const falta = 130 - (0.299 * r + 0.587 * g + 0.114 * b);
    if (falta <= 0) return cor;
    const parte = Math.min(0.6, falta / 130);
    return `rgb(${[r, g, b].map((canal) => Math.round(canal + (255 - canal) * parte)).join(', ')})`;
}

function lerAvatar(mensagem) {
    const avatar = mensagem.querySelector('.avatar');
    if (!avatar) return '';
    const fundo = quadro.contentWindow.getComputedStyle(avatar).backgroundImage;
    const endereco = avatar.localName === 'img' ? avatar.src : fundo.replace(/^url\("(.*)"\)$/, '$1');
    return AVATAR_ACEITO.test(endereco) ? endereco : '';
}

/* ---------- Links ---------- */

function enderecoDoTicket(mensagem) {
    const url = new URL(window.location.pathname, window.location.href);
    url.searchParams.set('id', ticketId);
    if (mensagem) url.searchParams.set('msg', mensagem);
    return url.href;
}

function criarLinkDaMensagem(doc, id) {
    const link = doc.importNode(criar('a', {
        class: 'portal-link', href: enderecoDoTicket(id), target: '_blank', rel: 'noopener',
        title: 'Copiar link desta mensagem', 'aria-label': 'Copiar link desta mensagem', 'data-msg': id
    }));
    const icone = doc.importNode(criarIcone('link'));
    // O desenho do ícone fica na página de fora, que o iframe não alcança
    for (const traco of $('i-link').children) icone.append(doc.importNode(traco));
    link.append(icone);
    return link;
}

async function irParaMensagemDoLink(anexosProntos) {
    const mensagem = mensagens.find(({ id }) => id && id === parametros.get('msg'));
    if (!mensagem) return;
    marcar(mensagem, 'instant');
    const posicao = quadro.contentWindow.scrollY;

    // As imagens acima empurram a conversa ao carregar; quem já rolou a tela fica onde está
    await anexosProntos;
    await imagensProntas();
    if (Math.abs(quadro.contentWindow.scrollY - posicao) < 4) marcar(mensagem, 'instant');
}

function marcar(mensagem, comportamento) {
    const suave = window.matchMedia('(prefers-reduced-motion: no-preference)').matches ? 'smooth' : 'instant';
    for (const outra of mensagens) outra.elemento.classList.toggle('portal-atual', outra === mensagem);
    mensagem.elemento.scrollIntoView({ block: 'center', behavior: comportamento || suave });
}

function aoClicarNaConversa(evento) {
    const link = evento.target.closest('.portal-link');
    if (link) {
        evento.preventDefault();
        copiar(enderecoDoTicket(link.dataset.msg), 'Link da mensagem copiado');
        return;
    }
    const indice = listarImagens().findIndex(({ elemento }) => elemento === evento.target);
    if (indice !== -1) verImagem(indice);
}

/* ---------- Busca e filtro por pessoa ---------- */

function atualizarConversa() {
    const termo = simplificar(campoBusca.value.trim());
    const soEncontradas = $('btn-so-encontradas').getAttribute('aria-pressed') === 'true';
    const daPessoa = ({ pessoa }) => !pessoaEscolhida || pessoa === pessoaEscolhida;
    achadas = termo ? mensagens.filter((mensagem) => daPessoa(mensagem) && mensagem.busca.includes(termo)) : [];
    atual = -1;

    const encontrada = new Set(achadas);
    let autorVisivel = false;
    for (const mensagem of mensagens) {
        const { elemento, continuacao, pessoa, data } = mensagem;
        const visivel = daPessoa(mensagem) && (!termo || !soEncontradas || encontrada.has(mensagem));
        elemento.classList.toggle('portal-oculta', !visivel);
        elemento.classList.remove('portal-atual');
        if (!continuacao) autorVisivel = false;
        // Uma continuação não traz o autor: se a mensagem que traz estiver oculta, o nome vai junto dela
        if (visivel && continuacao && !autorVisivel && pessoa) {
            elemento.dataset.portalAutor = data ? `${pessoa.nome}, ${formatarData(data)}` : pessoa.nome;
        } else {
            delete elemento.dataset.portalAutor;
        }
        autorVisivel ||= visivel;
    }
    for (const separador of separadores) separador.classList.toggle('portal-oculta', !temMensagemVisivel(separador));

    destacar(termo);
    $('busca-conversa').hidden = !termo;
    if (achadas.length > 0) irParaResultado(0);
    else mostrarSituacao();
}

function temMensagemVisivel(separador) {
    for (let irmao = separador.nextElementSibling; irmao && !irmao.matches('.separador-data'); irmao = irmao.nextElementSibling) {
        if (irmao.matches('.mensagem:not(.portal-oculta)')) return true;
    }
    return false;
}

function destacar(termo) {
    const { CSS: css, Highlight } = quadro.contentWindow;
    if (!css?.highlights || !Highlight) return;
    const doc = quadro.contentDocument;
    const trechos = [];
    for (const { elemento } of achadas) {
        const textos = doc.createTreeWalker(elemento, NodeFilter.SHOW_TEXT);
        while (textos.nextNode()) {
            const texto = simplificar(textos.currentNode.data);
            for (let i = texto.indexOf(termo); i !== -1; i = texto.indexOf(termo, i + termo.length)) {
                const trecho = doc.createRange();
                trecho.setStart(textos.currentNode, i);
                trecho.setEnd(textos.currentNode, i + termo.length);
                trechos.push(trecho);
            }
        }
    }
    css.highlights.set('portal-busca', new Highlight(...trechos));
}

function irParaResultado(indice) {
    if (achadas.length === 0) return;
    atual = (indice + achadas.length) % achadas.length;
    marcar(achadas[atual]);
    mostrarSituacao();
}

function mostrarSituacao() {
    $('situacao-busca').textContent = achadas.length === 0 ? 'Nenhuma mensagem' : `${atual + 1} de ${achadas.length}`;
    $('btn-busca-anterior').disabled = $('btn-busca-proxima').disabled = achadas.length < 2;
}

function escolherPessoa(pessoa) {
    pessoaEscolhida = pessoa === pessoaEscolhida ? null : pessoa;
    mostrarPessoas();
    atualizarConversa();
    alternarPainel(false);
}

function mostrarPessoas() {
    const foco = $('member-list').contains(document.activeElement);
    $('member-list').replaceChildren(...pessoas.map((pessoa) => {
        const avatar = criar('span', { class: 'avatar', 'aria-hidden': 'true' });
        pintarAvatar(avatar, pessoa);
        const nome = criar('span', { class: 'member-name' }, pessoa.nome);
        if (pessoa.bot) nome.append(criar('span', { class: 'bot' }, 'bot'));
        return criar('li', {}, criar('button', {
            type: 'button', class: 'pessoa', 'aria-pressed': String(pessoa === pessoaEscolhida), aoClicar: () => escolherPessoa(pessoa)
        }, avatar, nome, criar('span', { class: 'total', title: contar(pessoa.total, 'mensagem', 'mensagens') }, String(pessoa.total))));
    }));
    if (foco) $('member-list').querySelector('[aria-pressed="true"], button')?.focus();
    $('aba-pessoas').textContent = pessoas.length > 0 ? `Pessoas (${pessoas.length})` : 'Pessoas';
    $('aviso-pessoa').hidden = !pessoaEscolhida;
    if (pessoaEscolhida) $('texto-pessoa').textContent = `Mostrando só as mensagens de ${pessoaEscolhida.nome} (${pessoaEscolhida.total}).`;
}

/* ---------- Anexos ---------- */

/** Troca data-anexo por URL assinada; também renova as que vencem com a página aberta */
async function carregarAnexos() {
    const doc = quadro.contentDocument;
    const elementos = [...doc.querySelectorAll('[data-anexo]')].filter((elemento) => !anexoEmUso(elemento));
    const caminhos = [...new Set(elementos.map((elemento) => elemento.dataset.anexo))];
    const urls = new Map();
    const indisponiveis = new Set();
    let falhou = false;

    for (let i = 0; i < caminhos.length; i += ANEXOS_POR_LOTE) {
        const lote = caminhos.slice(i, i + ANEXOS_POR_LOTE);
        const { data, error } = await estado.cliente.storage.from(BUCKET_ANEXOS).createSignedUrls(lote, VALIDADE_ANEXOS_S);
        if (doc !== quadro.contentDocument) return;
        if (error) {
            console.error('[Portal] Falha ao assinar anexos:', error.message);
            falhou = true;
            continue;
        }
        for (const { path, signedUrl } of data) {
            if (signedUrl) urls.set(path, signedUrl);
            else indisponiveis.add(path);
        }
    }

    for (const elemento of elementos) {
        const url = urls.get(elemento.dataset.anexo);
        if (url) aplicarAnexo(elemento, url);
        else if (indisponiveis.has(elemento.dataset.anexo)) marcarIndisponivel(elemento);
    }
    $('aviso-anexos').hidden = !falhou;
    mostrarAnexos();
}

function anexoEmUso(elemento) {
    if (elemento.localName === 'img') return elemento.complete && elemento.naturalWidth > 0;
    if (elemento.localName === 'video' || elemento.localName === 'audio') return !elemento.paused || elemento.currentTime > 0;
    return false;
}

function aplicarAnexo(elemento, url) {
    if (elemento.localName === 'a') {
        // download= faz o Storage entregar como arquivo, com o nome original, em vez de abrir no navegador
        elemento.href = `${url}&download=${encodeURIComponent(elemento.dataset.nome || '')}`;
        elemento.target = '_blank';
        elemento.rel = 'noopener noreferrer';
    } else {
        // Imagem adiada não carregaria antes da impressão
        if (elemento.localName === 'img') elemento.loading = 'eager';
        elemento.src = url;
    }
}

function marcarIndisponivel(elemento) {
    const nome = elemento.dataset.nome || elemento.getAttribute('alt') || '';
    const aviso = elemento.ownerDocument.createElement('span');
    aviso.className = 'anexo-indisponivel';
    aviso.textContent = nome ? `Anexo indisponível: ${nome}` : 'Anexo indisponível';
    elemento.replaceWith(aviso);
}

function origemDe(elemento) {
    const mensagem = mensagens.find((item) => item.elemento.contains(elemento));
    return [mensagem?.pessoa?.nome, mensagem?.data && formatarData(mensagem.data)].filter(Boolean).join(', ');
}

const listarImagens = () => [...quadro.contentDocument.querySelectorAll('.anexo-imagem img, img.embed-imagem')]
    .filter(({ src }) => src)
    .map((elemento) => ({ elemento, nome: elemento.alt || 'imagem', origem: origemDe(elemento) }));

function verImagem(indice) {
    abrirVisualizador(listarImagens(), indice, (elemento) => {
        alternarPainel(false);
        const mensagem = mensagens.find((item) => item.elemento.contains(elemento));
        if (!mensagem) return;
        if (mensagem.elemento.classList.contains('portal-oculta')) mostrarTodas();
        marcar(mensagem);
    });
}

function mostrarAnexos() {
    const imagens = listarImagens();
    const arquivos = [...quadro.contentDocument.querySelectorAll('.arquivo-info a')].filter(({ href }) => href.startsWith('https:'));

    $('galeria').replaceChildren(...imagens.map(({ elemento, nome, origem }, indice) => {
        const miniatura = criar('canvas', { width: 320, height: 240 });
        elemento.decode().then(() => desenharMiniatura(miniatura, elemento), () => {});
        return criar('li', {}, criar('button', { type: 'button', 'aria-label': `Ver ${nome}`, title: origem, aoClicar: () => verImagem(indice) }, miniatura));
    }));
    $('arquivos').replaceChildren(...arquivos.map((link) => criar('li', {}, criar('button', {
        type: 'button', title: origemDe(link),
        aoClicar: () => criar('a', { href: link.href, target: '_blank', rel: 'noopener noreferrer' }).click()
    }, criarIcone('arquivo'), link.textContent.trim() || 'arquivo'))));

    const total = imagens.length + arquivos.length;
    $('sem-anexos').hidden = total > 0;
    $('aba-anexos').textContent = total > 0 ? `Anexos (${total})` : 'Anexos';
}

/** Desenha a partir da imagem já aberta na conversa, sem baixar de novo */
function desenharMiniatura(tela, imagem) {
    const escala = Math.max(tela.width / imagem.naturalWidth, tela.height / imagem.naturalHeight);
    const largura = imagem.naturalWidth * escala;
    const altura = imagem.naturalHeight * escala;
    const pincel = tela.getContext('2d');
    pincel.imageSmoothingQuality = 'high';
    pincel.drawImage(imagem, (tela.width - largura) / 2, (tela.height - altura) / 2, largura, altura);
}

/* ---------- Texto e impressão ---------- */

const EM_LINHA_PROPRIA = new Set(['div', 'pre', 'ul', 'li']);

function extrairTexto(no) {
    if (no.nodeType === Node.TEXT_NODE) return no.parentElement.closest('pre') ? no.data : no.data.replace(/\s+/g, ' ');
    if (no.nodeType !== Node.ELEMENT_NODE || no.matches('.header-msg, .arquivo-icone')) return '';
    if (no.localName === 'br') return '\n';
    if (no.localName === 'img') return no.matches('.emoji-customizado') ? `:${no.alt}:` : no.matches('.anexo-imagem *, .embed-imagem, .sticker-msg *') ? `[imagem: ${no.alt || 'sem nome'}]` : '';
    const texto = Array.from(no.childNodes, extrairTexto).join('');
    return EM_LINHA_PROPRIA.has(no.localName) ? `\n${texto}\n` : texto;
}

const identificar = (id, nome) => (nome ? `${nome} (${id})` : id || 'desconhecido');

function baixarTexto() {
    const linhas = [
        $('val-titulo').textContent,
        `Canal: ${$('val-name').textContent}`,
        `Aberto por: ${identificar(ticket.author_id, nomes?.autor)}`,
        `Encerrado por: ${identificar(ticket.closer_id, nomes?.fechado_por)}`,
        `Encerrado em: ${$('val-date').textContent}`,
        `Endereço: ${enderecoDoTicket()}`,
        ''
    ];
    for (const { elemento, pessoa, data } of mensagens) {
        const conteudo = elemento.querySelector('.conteudo-msg');
        const texto = (conteudo ? extrairTexto(conteudo) : '').split('\n').map((linha) => linha.trim()).filter(Boolean).join('\r\n    ');
        linhas.push(`[${data ? formatarData(data, DATA_COMPLETA) : 'sem data'}] ${pessoa?.nome || 'Desconhecido'}: ${texto || '(sem texto)'}`);
    }
    const { titulo } = lerNomeDoCanal(ticket.channel_name);
    // O BOM faz o Bloco de Notas e o Excel reconhecerem os acentos
    baixarArquivo(new Blob(['\ufeff', linhas.join('\r\n')], { type: 'text/plain;charset=utf-8' }), `${titulo.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').toLowerCase()}.txt`);
    avisar('Conversa baixada em texto');
}

async function imagensProntas() {
    const pendentes = [...quadro.contentDocument.images].filter((imagem) => !imagem.complete);
    if (pendentes.length === 0) return;
    await Promise.race([
        Promise.allSettled(pendentes.map((imagem) => imagem.decode())),
        new Promise((resolver) => setTimeout(resolver, ESPERA_IMAGENS_MS))
    ]);
}

/** Imprime o documento da transcrição, e não esta página, que só mostra a parte visível */
async function imprimir() {
    $('btn-imprimir').disabled = true;
    await imagensProntas();
    $('btn-imprimir').disabled = false;
    quadro.contentWindow.focus();
    quadro.contentWindow.print();
}

/* ---------- Painel, teclado e início ---------- */

function escolherAba(aba) {
    for (const outra of document.querySelectorAll('.abas [role="tab"]')) {
        const escolhida = outra === aba;
        outra.setAttribute('aria-selected', String(escolhida));
        outra.tabIndex = escolhida ? 0 : -1;
        $(outra.getAttribute('aria-controls')).hidden = !escolhida;
    }
}

function aoTeclarNasAbas(evento) {
    const passo = { ArrowRight: 1, ArrowLeft: -1 }[evento.key];
    if (!passo) return;
    const abas = [...document.querySelectorAll('.abas [role="tab"]:not([hidden])')];
    const proxima = abas[(abas.indexOf(evento.target) + passo + abas.length) % abas.length];
    if (!proxima) return;
    escolherAba(proxima);
    proxima.focus();
}

/** No celular o painel abre por cima da conversa; no computador ele está sempre visível */
function alternarPainel(abrir) {
    $('painel').classList.toggle('aberto', abrir);
    $('btn-painel').setAttribute('aria-expanded', String(abrir));
}

function mostrarTodas() {
    pessoaEscolhida = null;
    campoBusca.value = '';
    mostrarPessoas();
    atualizarConversa();
}

function aoTeclar(evento) {
    if (telaAtual() !== 'ticket' || !(evento.ctrlKey || evento.metaKey) || evento.key.toLowerCase() !== 'p') return;
    if ($('btn-imprimir').disabled) return;
    evento.preventDefault();
    imprimir();
}

function aoTeclarNaBusca(evento) {
    if (evento.key === 'Enter') {
        evento.preventDefault();
        irParaResultado(atual + (evento.shiftKey ? -1 : 1));
    } else if (evento.key === 'Escape' && campoBusca.value) {
        campoBusca.value = '';
        atualizarConversa();
    }
}

export function prepararTicket() {
    campoBusca.addEventListener('input', atualizarConversa);
    campoBusca.addEventListener('keydown', aoTeclarNaBusca);
    document.addEventListener('keydown', aoTeclar);
    $('btn-busca-anterior').addEventListener('click', () => irParaResultado(atual - 1));
    $('btn-busca-proxima').addEventListener('click', () => irParaResultado(atual + 1));
    $('btn-so-encontradas').addEventListener('click', ({ currentTarget }) => {
        currentTarget.setAttribute('aria-pressed', String(currentTarget.getAttribute('aria-pressed') !== 'true'));
        atualizarConversa();
    });
    $('btn-todas').addEventListener('click', () => escolherPessoa(null));
    $('btn-anexos').addEventListener('click', carregarAnexos);
    $('btn-copiar-link').addEventListener('click', () => copiar(enderecoDoTicket(), 'Link do ticket copiado'));
    $('btn-baixar').addEventListener('click', baixarTexto);
    $('btn-imprimir').addEventListener('click', imprimir);
    $('btn-painel').addEventListener('click', ({ currentTarget }) => alternarPainel(currentTarget.getAttribute('aria-expanded') !== 'true'));
    $('btn-fechar-painel').addEventListener('click', () => {
        alternarPainel(false);
        $('btn-painel').focus();
    });
    for (const aba of document.querySelectorAll('.abas [role="tab"]')) {
        aba.addEventListener('click', () => escolherAba(aba));
        aba.addEventListener('keydown', aoTeclarNasAbas);
    }
    for (const id of ['val-author', 'val-closer', 'val-id']) {
        $(id).after(criar('button', {
            type: 'button', class: 'btn-icone', 'aria-label': 'Copiar ID', title: 'Copiar ID', aoClicar: () => copiar($(id).textContent, 'ID copiado')
        }, criarIcone('copiar')));
    }
}

aoLimpar(() => {
    clearInterval(renovacaoAnexos);
    fecharVisualizador();
    limparAtendimento();
    alternarPainel(false);
    quadro.onload = null;
    quadro.removeAttribute('srcdoc');
    ticket = nomes = pessoaEscolhida = null;
    mensagens = [];
    separadores = [];
    pessoas = [];
    achadas = [];
    campoBusca.value = '';
    for (const id of ['val-name', 'val-id', 'val-author', 'val-closer', 'val-date', 'val-inicio', 'val-duracao', 'val-mensagens']) $(id).textContent = '---';
    for (const id of ['val-titulo', 'val-resumo', 'val-author-nome', 'val-closer-nome', 'val-atendente', 'situacao-busca', 'texto-pessoa']) $(id).textContent = '';
    for (const id of ['member-list', 'galeria', 'arquivos']) $(id).replaceChildren();
    document.title = 'Tickets | UiN';
});
