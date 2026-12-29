import { TEMPO_LIMITE_MS, avisar, estado } from './base.js';
import { sair } from './conta.js';

/** Recusas escritas pelo próprio banco para a pessoa ler: sem permissão, valor inválido ou códigos PT (login, limite, bot parado) */
const COM_TEXTO = /^(42501|22023|PT\d{3})$/;

/** Chama uma função do banco. Em falha, lança um erro com texto pronto para a tela. */
export async function chamar(funcao, dados = {}) {
    const { data, error, status } = await estado.cliente.rpc(funcao, dados).abortSignal(AbortSignal.timeout(TEMPO_LIMITE_MS));
    if (!error) return data;
    console.warn(`[Portal] ${funcao}:`, status, error.code, error.message);
    if (status === 401 && error.code !== 'PT401') {
        sair('Sua sessão expirou. Entre novamente para continuar.');
        throw Object.assign(new Error('Sua sessão expirou.'), { codigo: 'sessao' });
    }
    const texto = COM_TEXTO.test(error.code) ? error.message : 'Não foi possível falar com o banco de dados. Tente de novo em instantes.';
    throw Object.assign(new Error(texto), { codigo: error.code });
}

/** Executa uma ação de botão: desliga o botão durante o envio e mostra o erro sem perder o que foi digitado. */
export async function comBotao(botao, acao) {
    botao.disabled = true;
    try {
        return await acao();
    } catch (erro) {
        if (erro.codigo === 'PT401') sair('Por segurança, os comandos do painel pedem um login recente. Entre de novo para continuar.');
        else if (erro.codigo !== 'sessao') avisar(erro.message);
        if (!erro.codigo) console.error('[Portal]', erro);
        return undefined;
    } finally {
        botao.disabled = false;
    }
}
