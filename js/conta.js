import { $, CHAVE_SESSAO, SUPABASE_CHAVE, SUPABASE_URL, TEMPO_LIMITE_MS, estado, pintarAvatar, ticketId } from './base.js';
import { limparDados, mostrarAviso, mostrarCarregando, mostrarFalhaDeConexao } from './telas.js';

export function nomeDaConta() {
    const dados = estado.usuario?.user_metadata || {};
    return dados.full_name || dados.name || 'Discord';
}

export function mostrarConta() {
    const imagem = String(estado.usuario?.user_metadata?.avatar_url || '');
    $('conta-nome').textContent = estado.usuario ? nomeDaConta() : '';
    pintarAvatar($('conta-avatar'), {
        nome: nomeDaConta(),
        imagem: /^https:\/\/cdn\.discordapp\.com\/[\w/.?=&-]+$/.test(imagem) ? imagem : ''
    });
}

export function mostrarLogin(texto) {
    limparDados();
    mostrarConta();
    mostrarAviso({
        titulo: ticketId ? 'Entre para ver a conversa' : 'Entre para ver os tickets',
        texto: texto || 'Use a conta do Discord com que você abriu o ticket. Cada pessoa vê os próprios tickets, e a equipe vê todos.',
        acoes: [['Entrar com Discord', entrar]],
        estilo: 'btn-discord'
    });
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

    const { error } = await estado.cliente.auth.signInWithOAuth({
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

export async function sair(mensagem) {
    estado.usuario = null;
    mostrarCarregando('Saindo...');
    const { error } = await estado.cliente.auth.signOut({ scope: 'local' });
    // Sem rede o servidor não confirma a saída, mas a sessão não pode continuar neste aparelho
    if (error) localStorage.removeItem(CHAVE_SESSAO);
    mostrarLogin(mensagem);
}

export function haSessaoSalva() {
    try {
        return localStorage.getItem(CHAVE_SESSAO) !== null;
    } catch {
        return false;
    }
}

/** Lê e apaga da URL o que o login devolveu, preservando ?id= e os filtros da lista */
export function consumirRetornoDoLogin() {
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

export function mostrarFalhaDeLogin(retorno) {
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

export function mostrarSemAcesso() {
    mostrarAviso({
        titulo: 'Conversa não disponível',
        texto: `O link está incorreto, o ticket foi removido ou a conta conectada (${nomeDaConta()}) não tem acesso a ele.`,
        erro: true,
        acoes: [
            ['Ver a lista de tickets', () => window.location.assign('./')],
            ['Trocar de conta', () => sair('Entre com a conta do Discord com que você abriu o ticket.')]
        ]
    });
}

export function tratarErroDeConsulta(erro, status, tentarDeNovo) {
    console.error('[Portal] Falha na consulta:', status, erro.code, erro.message);
    if (status === 401) {
        sair('Sua sessão expirou. Entre novamente para continuar.');
    } else if (erro.code === '42501') {
        mostrarSemAcesso();
    } else {
        mostrarFalhaDeConexao(tentarDeNovo);
    }
}
