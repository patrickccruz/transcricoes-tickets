'use strict';

(() => {
    const SUPABASE_URL = 'https://vowjzfqnvapmkmllvczu.supabase.co';
    const SUPABASE_CHAVE = 'sb_publishable_vb6TFky2P8CDsEKdlnKc2w_9cGO0Ljp';
    const CHAVE_SESSAO = 'uni-portal-sessao';
    const BUCKET_ANEXOS = 'transcricoes-anexos';
    const TICKETS_POR_PAGINA = 25;
    const ANEXOS_POR_LOTE = 100;
    const VALIDADE_ANEXOS_S = 60 * 60;
    const RENOVACAO_ANEXOS_MS = 50 * 60 * 1000;
    const TEMPO_LIMITE_MS = 20 * 1000;
    const ESPERA_IMAGENS_MS = 15 * 1000;

    // Aplicado dentro da transcrição. As já salvas escondem o horário até passar o mouse (não existe no
    // celular nem no papel) e usam letras claras, ilegíveis na impressão sem fundo.
    const CSS_TRANSCRICAO = `
        .embed, .texto-msg, .arquivo-info { overflow-wrap: anywhere; }
        .anexo-indisponivel { display: inline-block; margin-top: 4px; color: var(--text-muted); font-style: italic; }
        video { max-width: 100%; }
        @media screen {
            html { color-scheme: dark; }
            .portal-oculta { display: none !important; }
        }
        @media (hover: none) { .data-msg, .hora-continuacao { opacity: 1 !important; } }
        @media print {
            :root {
                --bg-main: #fff; --bg-secondary: #f2f3f5; --bg-tertiary: #e3e5e8; --embed-bg: #f2f3f5;
                --text-normal: #1e1f22; --text-muted: #4e5058; --text-link: #0056b3;
            }
            .data-msg, .hora-continuacao { opacity: 1 !important; }
            .nome-autor, .embed-titulo, code, .mencao, .mencao-cargo, .mencao-canal, .anexo-ausente, .aviso-ausentes { color: #1e1f22 !important; }
            .mensagem, .embed, .anexo-imagem { break-inside: avoid; }
        }
    `;

    const $ = (id) => document.getElementById(id);
    const quadro = $('transcript-iframe');
    const campoBusca = $('search-input');

    const parametros = new URLSearchParams(window.location.search);
    const ticketId = (parametros.get('id') || '').trim();
    const lista = {
        busca: (parametros.get('busca') || '').trim(),
        pagina: Math.max(1, Number.parseInt(parametros.get('pagina'), 10) || 1)
    };

    let cliente = null;
    let usuario = null;
    let mensagens = [];
    // Muda a cada consulta e ao sair da conta: resposta de um pedido antigo é descartada
    let pedidoAtual = 0;
    let renovacaoAnexos = null;

    /* ---------- Telas ---------- */

    function trocarTela(tela) {
        document.body.dataset.tela = tela;
        $('tela-aviso').hidden = tela !== 'aviso';
        $('portal').hidden = tela === 'aviso';
    }

    function mostrarCarregando(texto) {
        $('texto-carregando').textContent = texto;
        $('carregando').hidden = false;
        $('aviso').hidden = true;
        trocarTela('aviso');
    }

    function mostrarAviso({ titulo, texto, erro = false, acoes = [] }) {
        $('aviso-titulo').textContent = titulo;
        $('aviso-texto').textContent = texto;
        $('aviso').classList.toggle('erro', erro);
        $('aviso-acoes').replaceChildren(...acoes.map(([rotulo, aoClicar], indice) => {
            const botao = document.createElement('button');
            botao.type = 'button';
            botao.className = indice === 0 ? 'btn' : 'btn btn-secundario';
            botao.textContent = rotulo;
            botao.addEventListener('click', aoClicar);
            return botao;
        }));
        $('carregando').hidden = true;
        $('aviso').hidden = false;
        trocarTela('aviso');
        $('aviso').focus();
    }

    function mostrarLogin(texto) {
        usuario = null;
        pedidoAtual++;
        limparDados();
        mostrarAviso({
            titulo: ticketId ? 'Entre para ver a transcrição' : 'Entre para ver os tickets',
            texto: texto || 'Use a conta do Discord com que você abriu o ticket. Cada pessoa vê os próprios tickets, e a equipe vê todos.',
            acoes: [['Entrar com Discord', entrar]]
        });
    }

    function mostrarFalhaDeConexao(tentarDeNovo) {
        mostrarAviso({
            titulo: 'Erro de Conexão',
            texto: 'Não foi possível estabelecer contato com o banco de dados. Verifique sua internet e tente de novo. Isso não significa que o ticket foi apagado.',
            erro: true,
            acoes: [['Tentar novamente', tentarDeNovo]]
        });
    }

    function tratarErroDeConsulta(erro, status, tentarDeNovo) {
        console.error('[Portal] Falha na consulta:', status, erro.code, erro.message);
        if (status === 401) {
            sair('Sua sessão expirou. Entre novamente para continuar.');
        } else if (erro.code === '42501') {
            mostrarSemAcesso();
        } else {
            mostrarFalhaDeConexao(tentarDeNovo);
        }
    }

    function mostrarSemAcesso() {
        mostrarAviso({
            titulo: 'Transcrição não disponível',
            texto: `O link está incorreto, o ticket foi removido ou a conta conectada (${nomeDaConta()}) não tem acesso a ele.`,
            erro: true,
            acoes: [
                ['Lista de tickets', () => window.location.assign('./')],
                ['Trocar de conta', () => sair('Entre com a conta do Discord com que você abriu o ticket.')]
            ]
        });
    }

    function limparDados() {
        clearInterval(renovacaoAnexos);
        quadro.onload = null;
        quadro.removeAttribute('srcdoc');
        mensagens = [];
        campoBusca.value = '';
        for (const id of ['val-name', 'val-id', 'val-author', 'val-closer', 'val-date']) $(id).textContent = '---';
        for (const id of ['member-list', 'lista-tickets']) $(id).replaceChildren();
        for (const id of ['conta-nome', 'situacao-busca', 'situacao-lista']) $(id).textContent = '';
        document.title = 'Portal de Transcrições | UNI';
    }

    /* ---------- Conta ---------- */

    function nomeDaConta() {
        const dados = usuario?.user_metadata || {};
        return dados.full_name || dados.name || 'Discord';
    }

    async function entrar(evento) {
        const botao = evento.currentTarget;
        botao.disabled = true;

        // Com o provedor desligado, o Supabase responderia ao redirecionamento com um JSON cru na tela
        let configuracao;
        try {
            const resposta = await fetch(`${SUPABASE_URL}/auth/v1/settings`, {
                headers: { apikey: SUPABASE_CHAVE },
                signal: AbortSignal.timeout(TEMPO_LIMITE_MS)
            });
            if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
            configuracao = await resposta.json();
        } catch (erro) {
            console.error('[Portal] Falha ao consultar o login:', erro);
            mostrarFalhaDeConexao(() => mostrarLogin());
            return;
        }

        if (!configuracao.external?.discord) {
            mostrarLoginNaoHabilitado();
            return;
        }

        const { error } = await cliente.auth.signInWithOAuth({
            provider: 'discord',
            options: { scopes: 'identify', redirectTo: window.location.href.split('#')[0] }
        });
        if (error) mostrarFalhaDeConexao(() => mostrarLogin());
    }

    function mostrarLoginNaoHabilitado() {
        mostrarAviso({
            titulo: 'Login ainda não habilitado',
            texto: 'O login com Discord ainda não foi ativado neste portal. Avise a equipe e tente de novo mais tarde.',
            erro: true,
            acoes: [['Tentar novamente', () => mostrarLogin()]]
        });
    }

    async function sair(mensagem) {
        usuario = null;
        mostrarCarregando('Saindo...');
        const { error } = await cliente.auth.signOut({ scope: 'local' });
        // Sem rede o servidor não confirma a saída, mas a sessão não pode continuar neste aparelho
        if (error) localStorage.removeItem(CHAVE_SESSAO);
        mostrarLogin(mensagem);
    }

    function haSessaoSalva() {
        try {
            return localStorage.getItem(CHAVE_SESSAO) !== null;
        } catch {
            return false;
        }
    }

    /** Lê e apaga da URL o que o login devolveu, preservando ?id= e os filtros da lista */
    function consumirRetornoDoLogin() {
        const url = new URL(window.location.href);
        const fragmento = new URLSearchParams(url.hash.slice(1));
        const ler = (nome) => url.searchParams.get(nome) || fragmento.get(nome) || '';
        const retorno = {
            codigo: ler('code'),
            erro: ler('error'),
            detalhe: `${ler('error_code')} ${ler('error_description')}`.toLowerCase()
        };
        for (const nome of ['code', 'error', 'error_code', 'error_description']) url.searchParams.delete(nome);
        url.hash = '';
        window.history.replaceState(null, '', url);
        return retorno;
    }

    function mostrarFalhaDeLogin(retorno) {
        if (retorno.detalhe.includes('not enabled')) {
            mostrarLoginNaoHabilitado();
        } else if (retorno.erro === 'access_denied' && !retorno.detalhe.includes('signup')) {
            mostrarLogin('O login foi cancelado no Discord. Para ver os tickets, é preciso autorizar o acesso.');
        } else if (retorno.detalhe.includes('email')) {
            mostrarLogin('O Discord não informou um e-mail verificado para esta conta. Verifique o e-mail nas configurações do Discord e tente de novo.');
        } else if (retorno.erro) {
            mostrarLogin('O login com Discord não foi concluído. Tente novamente; se continuar, avise a equipe.');
        } else {
            mostrarLogin('O login expirou ou foi iniciado em outro navegador. Entre novamente.');
        }
    }

    /* ---------- Lista de tickets ---------- */

    function formatarData(valor, opcoes) {
        const data = valor ? new Date(valor) : null;
        return data && !Number.isNaN(data.getTime()) ? data.toLocaleString('pt-BR', opcoes) : 'Data não registrada';
    }

    const DATA_CURTA = { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' };

    function filtrarPorBusca(consulta, termo) {
        if (/^\d{15,21}$/.test(termo)) {
            return consulta.or(`channel_id.eq.${termo},author_id.eq.${termo},closer_id.eq.${termo}`);
        }
        // No PostgREST, * também é curinga; nomes de canal trocam espaço por hífen
        const padrao = termo.replace(/^#|\*/g, '').replace(/[\\%_]/g, '\\$&').replace(/\s+/g, '%');
        return padrao ? consulta.ilike('channel_name', `%${padrao}%`) : consulta;
    }

    async function abrirLista() {
        campoBusca.value = lista.busca;
        campoBusca.placeholder = 'Buscar por nome ou ID...';
        campoBusca.setAttribute('aria-label', 'Buscar tickets por nome do canal, ID do ticket ou ID de usuário');
        mostrarCarregando('Carregando os tickets...');
        await carregarLista();
    }

    async function carregarLista() {
        const pedido = ++pedidoAtual;
        $('lista-tickets').setAttribute('aria-busy', 'true');

        const inicio = (lista.pagina - 1) * TICKETS_POR_PAGINA;
        const consulta = cliente
            .from('tickets')
            .select('channel_id, channel_name, author_id, closed_at', { count: 'exact' })
            .is('excluido_em', null);
        const { data, error, count, status } = await filtrarPorBusca(consulta, lista.busca)
            .order('closed_at', { ascending: false, nullsFirst: false })
            .order('id', { ascending: false })
            .range(inicio, inicio + TICKETS_POR_PAGINA - 1);
        if (pedido !== pedidoAtual) return;
        $('lista-tickets').removeAttribute('aria-busy');

        // A página pedida deixou de existir (link antigo ou tickets excluídos)
        if (lista.pagina > 1 && (error?.code === 'PGRST103' || (!error && data.length === 0))) {
            lista.pagina = 1;
            await carregarLista();
            return;
        }
        if (error) {
            tratarErroDeConsulta(error, status, abrirLista);
            return;
        }

        const total = count ?? data.length;
        const paginas = Math.max(1, Math.ceil(total / TICKETS_POR_PAGINA));
        $('lista-tickets').replaceChildren(...data.map(criarItemDaLista));
        if (total > 0) {
            $('situacao-lista').textContent = total === 1 ? '1 ticket' : `${total} tickets`;
        } else {
            $('situacao-lista').textContent = lista.busca
                ? 'Nenhum ticket encontrado para esta busca.'
                : 'Nenhum ticket encerrado disponível para esta conta.';
        }
        $('paginacao').hidden = paginas === 1;
        $('pagina-atual').textContent = `Página ${lista.pagina} de ${paginas}`;
        $('btn-anterior').disabled = lista.pagina <= 1;
        $('btn-proxima').disabled = lista.pagina >= paginas;

        const url = new URL(window.location.href);
        url.search = '';
        if (lista.busca) url.searchParams.set('busca', lista.busca);
        if (lista.pagina > 1) url.searchParams.set('pagina', lista.pagina);
        window.history.replaceState(null, '', url);

        trocarTela('lista');
    }

    function criarItemDaLista(ticket) {
        const criar = (tag, classe, texto) => {
            const elemento = document.createElement(tag);
            elemento.className = classe;
            elemento.textContent = texto;
            return elemento;
        };
        const meu = ticket.author_id && ticket.author_id === usuario?.user_metadata?.provider_id;
        const link = criar('a', 'ticket-link', '');
        link.href = `?id=${encodeURIComponent(ticket.channel_id)}`;
        const ids = criar('span', 'ticket-ids', '');
        ids.append(
            criar('span', '', `Autor: ${meu ? 'você' : ticket.author_id || 'Desconhecido'}`),
            criar('span', '', `Ticket: ${ticket.channel_id}`)
        );
        link.append(
            criar('span', 'ticket-nome', `#${ticket.channel_name || 'ticket-sem-nome'}`),
            ids,
            criar('span', 'ticket-data', formatarData(ticket.closed_at, DATA_CURTA))
        );
        const item = document.createElement('li');
        item.append(link);
        return item;
    }

    async function mudarPagina(passo) {
        lista.pagina += passo;
        await carregarLista();
        if (document.body.dataset.tela === 'lista') $('titulo-lista').focus();
    }

    let esperaBusca = null;
    function aoBuscar() {
        if (ticketId) {
            filtrarMensagens();
            return;
        }
        clearTimeout(esperaBusca);
        esperaBusca = setTimeout(() => {
            const termo = campoBusca.value.trim();
            if (!usuario || termo === lista.busca) return;
            lista.busca = termo;
            lista.pagina = 1;
            carregarLista();
        }, 350);
    }

    /* ---------- Transcrição ---------- */

    async function abrirTicket() {
        campoBusca.placeholder = 'Pesquisar mensagens...';
        campoBusca.setAttribute('aria-label', 'Pesquisar mensagens na transcrição');
        mostrarCarregando('Carregando a transcrição...');

        const pedido = ++pedidoAtual;
        const { data, error, status } = await cliente
            .from('tickets')
            .select('channel_id, channel_name, author_id, closer_id, closed_at, transcript_html')
            .eq('channel_id', ticketId)
            .is('excluido_em', null)
            .maybeSingle();
        if (pedido !== pedidoAtual) return;

        if (error) {
            tratarErroDeConsulta(error, status, abrirTicket);
            return;
        }
        if (!data) {
            mostrarSemAcesso();
            return;
        }

        const nome = `#${data.channel_name || 'ticket-sem-nome'}`;
        $('val-name').textContent = nome;
        $('val-id').textContent = data.channel_id;
        $('val-author').textContent = data.author_id || 'Desconhecido';
        $('val-closer').textContent = data.closer_id || 'Sistema';
        $('val-date').textContent = formatarData(data.closed_at, { ...DATA_CURTA, second: '2-digit' });
        document.title = `${nome} | Portal de Transcrições | UNI`;

        $('sem-conteudo').hidden = Boolean(data.transcript_html);
        if (data.transcript_html) {
            quadro.onload = () => prepararTranscricao(quadro.contentDocument);
            quadro.srcdoc = data.transcript_html;
        }
        trocarTela('ticket');
    }

    function prepararTranscricao(doc) {
        const estilo = doc.createElement('style');
        estilo.textContent = CSS_TRANSCRICAO;
        doc.head.append(estilo);

        for (const link of doc.querySelectorAll('a[href]')) {
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
        }
        doc.addEventListener('keydown', aoTeclar);

        listarParticipantes(doc);
        mensagens = [...doc.querySelectorAll('.mensagem')];
        filtrarMensagens();
        carregarAnexos();
        clearInterval(renovacaoAnexos);
        renovacaoAnexos = setInterval(carregarAnexos, RENOVACAO_ANEXOS_MS);
        $('btn-imprimir').disabled = false;
    }

    function listarParticipantes(doc) {
        const participantes = new Map();
        for (const autor of doc.querySelectorAll('.nome-autor')) {
            const nome = autor.textContent.trim();
            if (nome && !participantes.has(nome)) participantes.set(nome, autor.style.color);
        }

        $('member-list').replaceChildren(...Array.from(participantes, ([nome, cor]) => {
            const avatar = document.createElement('div');
            avatar.className = 'member-avatar';
            avatar.setAttribute('aria-hidden', 'true');
            avatar.textContent = [...nome][0].toUpperCase();

            const rotulo = document.createElement('span');
            rotulo.className = 'member-name';
            rotulo.textContent = nome;

            const item = document.createElement('li');
            item.className = 'member-item';
            item.style.color = cor;
            item.append(avatar, rotulo);
            return item;
        }));
    }

    function filtrarMensagens() {
        const termo = campoBusca.value.trim().toLowerCase();
        let encontradas = 0;
        for (const mensagem of mensagens) {
            const visivel = !termo || mensagem.textContent.toLowerCase().includes(termo);
            mensagem.classList.toggle('portal-oculta', !visivel);
            if (visivel) encontradas++;
        }
        if (!termo || mensagens.length === 0) {
            $('situacao-busca').textContent = '';
        } else {
            $('situacao-busca').textContent = encontradas === 0
                ? 'Nenhuma mensagem encontrada'
                : `${encontradas} de ${mensagens.length} mensagens`;
        }
    }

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
            const { data, error } = await cliente.storage.from(BUCKET_ANEXOS).createSignedUrls(lote, VALIDADE_ANEXOS_S);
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

    /** Imprime o documento da transcrição, e não esta página, que só mostra a parte visível */
    async function imprimir() {
        const pendentes = [...quadro.contentDocument.images].filter((imagem) => !imagem.complete);
        if (pendentes.length > 0) {
            $('btn-imprimir').disabled = true;
            await Promise.race([
                Promise.allSettled(pendentes.map((imagem) => imagem.decode())),
                new Promise((resolver) => setTimeout(resolver, ESPERA_IMAGENS_MS))
            ]);
            $('btn-imprimir').disabled = false;
        }
        quadro.contentWindow.focus();
        quadro.contentWindow.print();
    }

    function aoTeclar(evento) {
        if (!(evento.ctrlKey || evento.metaKey) || evento.key.toLowerCase() !== 'p') return;
        if (document.body.dataset.tela !== 'ticket' || $('btn-imprimir').disabled) return;
        evento.preventDefault();
        imprimir();
    }

    function alternarPainel(botao) {
        const abrir = botao.getAttribute('aria-expanded') !== 'true';
        for (const outro of [$('btn-info'), $('btn-participantes')]) {
            const aberto = outro === botao && abrir;
            outro.setAttribute('aria-expanded', String(aberto));
            $(outro.getAttribute('aria-controls')).classList.toggle('aberto', aberto);
        }
    }

    /* ---------- Início ---------- */

    async function iniciar() {
        if (!window.supabase) {
            mostrarAviso({
                titulo: 'O portal não carregou por completo',
                texto: 'Uma parte da página não foi baixada. Verifique sua internet e tente de novo.',
                erro: true,
                acoes: [['Tentar novamente', () => window.location.reload()]]
            });
            return;
        }

        $('btn-sair').addEventListener('click', () => sair('Você saiu da sua conta.'));
        $('btn-imprimir').addEventListener('click', imprimir);
        $('btn-anexos').addEventListener('click', carregarAnexos);
        $('btn-anterior').addEventListener('click', () => mudarPagina(-1));
        $('btn-proxima').addEventListener('click', () => mudarPagina(1));
        for (const id of ['btn-info', 'btn-participantes']) $(id).addEventListener('click', (evento) => alternarPainel(evento.currentTarget));
        campoBusca.addEventListener('input', aoBuscar);
        document.addEventListener('keydown', aoTeclar);
        // O botão Voltar pode reabrir a página como estava, inclusive depois de sair da conta
        window.addEventListener('pageshow', (evento) => {
            if (evento.persisted && (!usuario || !haSessaoSalva())) window.location.reload();
        });

        cliente = window.supabase.createClient(SUPABASE_URL, SUPABASE_CHAVE, {
            auth: { flowType: 'pkce', storageKey: CHAVE_SESSAO },
            db: { timeout: TEMPO_LIMITE_MS }
        });
        const { error: erroInicial } = await cliente.auth.initialize();
        const { data, error: erroSessao } = await cliente.auth.getSession();
        const retorno = consumirRetornoDoLogin();

        if (!data.session) {
            const semRede = [erroInicial, erroSessao].some((erro) => erro?.name === 'AuthRetryableFetchError');
            if (semRede) mostrarFalhaDeConexao(() => window.location.reload());
            else if (retorno.erro || retorno.codigo) mostrarFalhaDeLogin(retorno);
            else mostrarLogin();
            return;
        }

        usuario = data.session.user;
        $('conta-nome').textContent = nomeDaConta();
        cliente.auth.onAuthStateChange((evento, sessao) => {
            if (!usuario) return;
            if (evento === 'SIGNED_OUT') mostrarLogin('Sua sessão foi encerrada. Entre novamente para continuar.');
            else if (sessao && sessao.user.id !== usuario.id) window.location.reload();
        });

        await (ticketId ? abrirTicket() : abrirLista());
    }

    iniciar().catch((erro) => {
        console.error('[Portal] Erro inesperado:', erro);
        mostrarFalhaDeConexao(() => window.location.reload());
    });
})();
