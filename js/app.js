import { $, CHAVE_SESSAO, SUPABASE_CHAVE, SUPABASE_URL, TEMPO_LIMITE_MS, estado, ticketId } from './base.js';
import { consumirRetornoDoLogin, haSessaoSalva, mostrarConta, mostrarFalhaDeLogin, mostrarLogin, sair } from './conta.js';
import { abrirTicket, prepararTicket } from './conversa.js';
import { abrirLista, prepararLista } from './lista.js';
import { mostrarAviso, mostrarFalhaDeConexao, telaAtual } from './telas.js';
import { prepararVisualizador } from './visualizador.js';

/** A tecla / leva à busca, como no campo indica */
function aoTeclar(evento) {
    if (evento.key !== '/' || evento.ctrlKey || evento.metaKey || evento.altKey) return;
    if (telaAtual() === 'aviso' || $('visualizador').open || evento.target.matches('input, select, textarea')) return;
    evento.preventDefault();
    $('search-input').focus();
    $('search-input').select();
}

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
    document.addEventListener('keydown', aoTeclar);
    prepararVisualizador();
    if (ticketId) prepararTicket();
    else prepararLista();
    // O botão Voltar pode reabrir a página como estava, inclusive depois de sair da conta
    window.addEventListener('pageshow', (evento) => {
        if (evento.persisted && (!estado.usuario || !haSessaoSalva())) window.location.reload();
    });

    estado.cliente = window.supabase.createClient(SUPABASE_URL, SUPABASE_CHAVE, {
        auth: { flowType: 'pkce', storageKey: CHAVE_SESSAO },
        db: { timeout: TEMPO_LIMITE_MS }
    });
    const { error: erroInicial } = await estado.cliente.auth.initialize();
    const { data, error: erroSessao } = await estado.cliente.auth.getSession();
    const retorno = consumirRetornoDoLogin();

    if (!data.session) {
        const semRede = [erroInicial, erroSessao].some((erro) => erro?.name === 'AuthRetryableFetchError');
        if (semRede) mostrarFalhaDeConexao(() => window.location.reload());
        else if (retorno.erro || retorno.codigo) mostrarFalhaDeLogin(retorno);
        else mostrarLogin();
        return;
    }

    estado.usuario = data.session.user;
    mostrarConta();
    estado.cliente.auth.onAuthStateChange((evento, sessao) => {
        if (!estado.usuario) return;
        if (evento === 'SIGNED_OUT') mostrarLogin('Sua sessão foi encerrada. Entre novamente para continuar.');
        else if (sessao && sessao.user.id !== estado.usuario.id) window.location.reload();
    });

    await (ticketId ? abrirTicket() : abrirLista());
}

iniciar().catch((erro) => {
    console.error('[Portal] Erro inesperado:', erro);
    mostrarFalhaDeConexao(() => window.location.reload());
});
