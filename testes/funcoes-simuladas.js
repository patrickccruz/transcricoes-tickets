'use strict';
/**
 * Funções portal_* e painel_* de mentira, com as mesmas permissões e formatos do banco
 * (migracoes/2026-12-29_portal_completo.sql, no repositório do bot).
 */
const TODAS = ['tickets', 'moderacao', 'oficiais', 'manutencao', 'acessos'];
const NOTAS_DO_BOT = { situacao: 'concluido', titulo: '✅ Feito', texto: 'O comando terminou.', campos: [] };

class Recusa extends Error {
    constructor(codigo, mensagem) { super(mensagem); this.codigo = codigo; }
}

const semAcento = (texto) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const agora = () => new Date().toISOString();

/** `dados` é o estado do banco simulado; os testes leem e mudam direto. */
function criarFuncoes({ visiveis, equipe, pessoas, dados }) {
    Object.assign(dados, {
        admins: [], bloqueios: [], abertos: [], mensagens: [], avaliacoes: {}, anotacoes: [], etiquetas: {}, desempenho: null,
        oficiais: [], fichas: {}, gerencia: [], painel: null, erros: [], comandos: [], respostas: {}, loginRecente: true, botNoAr: true, ...dados
    });
    const nomeDe = (id) => pessoas[id] ?? null;
    const admin = (id) => dados.admins.find((item) => item.id === id);
    const areasDe = (id) => (admin(id)?.dono ? TODAS : admin(id)?.areas ?? null);
    const daEquipe = (id) => equipe.includes(id) || Boolean(areasDe(id)?.includes('tickets'));
    const bloqueio = (id) => dados.bloqueios.find((item) => item.id === id && item.site);
    let proximo = 1;

    function exigirAdmin(id, area, agir = false) {
        if (!areasDe(id) || (area && !areasDe(id).includes(area))) throw new Recusa('42501', 'Sua conta não tem acesso a esta parte do painel.');
        if (agir && !dados.loginRecente) throw new Recusa('PT401', 'Por segurança, saia e entre de novo com o Discord para continuar.');
    }
    const exigirEquipe = (id) => { if (!daEquipe(id)) throw new Recusa('42501', 'Só a staff pode usar esta parte do portal.'); };
    const meuTicket = (id, ticket) => visiveis(id).find((item) => item.id === ticket);
    const registrar = (id, acao, valores) => dados.comandos.unshift({
        id: proximo++, area: 'acessos', acao, dados: valores, situacao: 'concluido', resposta: null, criado_em: agora(), concluido_em: agora(), admin_id: id, admin: nomeDe(id)
    });

    const FUNCOES = {
        portal_conta: (eu) => ({
            id: eu, equipe: !bloqueio(eu) && daEquipe(eu), dono: Boolean(admin(eu)?.dono), areas: areasDe(eu),
            oficiais: dados.gerencia.includes(eu) || areasDe(eu)?.includes('oficiais') ? 'todos' : dados.oficiais.some(({ id }) => id === eu) ? 'proprio' : null,
            login_recente: dados.loginRecente, bloqueio: bloqueio(eu) ? { motivo: bloqueio(eu).motivo, termina_em: bloqueio(eu).termina_em ?? null } : null
        }),
        portal_abertos: (eu) => dados.abertos.filter((ticket) => daEquipe(eu) || ticket.autor_id === eu),
        portal_buscar(eu, { termo, pular }) {
            const tickets = new Map(visiveis(eu).map((ticket) => [ticket.channel_id, ticket]));
            const achadas = dados.mensagens.filter((item) => tickets.has(item.channel_id) && semAcento(item.trecho).includes(semAcento(termo)));
            return achadas.slice(pular, pular + 30).map((item) => ({ ...item, ticket_id: tickets.get(item.channel_id).id, channel_name: tickets.get(item.channel_id).channel_name, total: achadas.length }));
        },
        portal_avaliacao: (eu, { ticket }) => (meuTicket(eu, ticket) && dados.avaliacoes[ticket]) || null,
        portal_avaliar(eu, { ticket, nota, comentario }) {
            if (meuTicket(eu, ticket)?.author_id !== eu) throw new Recusa('42501', 'Só quem abriu o ticket pode avaliar o atendimento.');
            dados.avaliacoes[ticket] = { nota, comentario, criado_em: agora() };
        },
        portal_interno(eu, { ticket }) {
            exigirEquipe(eu);
            return {
                anotacoes: dados.anotacoes.filter((item) => item.ticket === ticket).map((item) => ({ ...item, autor: nomeDe(item.autor_id), minha: item.autor_id === eu })),
                etiquetas: Object.keys(dados.etiquetas).filter((nome) => dados.etiquetas[nome].includes(ticket)).sort()
            };
        },
        portal_anotar(eu, { ticket, texto }) {
            exigirEquipe(eu);
            dados.anotacoes.push({ id: proximo++, ticket, texto: texto.trim(), criado_em: agora(), autor_id: eu });
        },
        portal_apagar_anotacao(eu, { anotacao }) {
            const indice = dados.anotacoes.findIndex((item) => item.id === anotacao && (item.autor_id === eu || admin(eu)?.dono));
            if (indice === -1) throw new Recusa('42501', 'Só quem escreveu a anotação pode apagá-la.');
            dados.anotacoes.splice(indice, 1);
        },
        portal_etiquetar(eu, { ticket, etiqueta, ligar }) {
            exigirEquipe(eu);
            const nome = etiqueta.trim().toLowerCase();
            if (nome.length < 2) throw new Recusa('22023', 'A etiqueta precisa ter de 2 a 30 caracteres.');
            dados.etiquetas[nome] = (dados.etiquetas[nome] ?? []).filter((id) => id !== ticket);
            if (ligar) dados.etiquetas[nome].push(ticket);
            if (dados.etiquetas[nome].length === 0) delete dados.etiquetas[nome];
        },
        portal_etiquetas: (eu) => (daEquipe(eu) ? dados.etiquetas : {}),
        portal_desempenho(eu, pedido) {
            exigirEquipe(eu);
            dados.periodoPedido = pedido.dias;
            return dados.desempenho ?? { tickets: 0, com_resposta: 0, espera: null, duracao: null, nota: null, avaliacoes: 0, meses: [], atendentes: [] };
        },
        portal_oficiais(eu) {
            const { oficiais } = FUNCOES.portal_conta(eu);
            return dados.oficiais.filter(({ id }) => oficiais === 'todos' || (oficiais === 'proprio' && id === eu));
        },
        portal_ficha(eu, { oficial }) {
            const { oficiais } = FUNCOES.portal_conta(eu);
            return oficiais === 'todos' || (oficiais === 'proprio' && oficial === eu) ? dados.fichas[oficial] ?? [] : [];
        },

        painel_inicio(eu) {
            exigirAdmin(eu);
            return {
                agora: agora(), estado: null, medicoes: [], abertos: dados.abertos.length, esperando: dados.abertos.filter((ticket) => ticket.esperando).length, bloqueios: dados.bloqueios.length, ...dados.painel,
                erros: dados.erros.filter((erro) => !erro.resolvido_em && erro.nivel === 'error').length, avisos: dados.erros.filter((erro) => !erro.resolvido_em && erro.nivel === 'warn').length
            };
        },
        painel_erros(eu, { resolvidos, pular }) {
            exigirAdmin(eu);
            return dados.erros.filter((erro) => Boolean(erro.resolvido_em) === resolvidos).slice(pular, pular + 50);
        },
        painel_resolver_erros(eu, { ids }) {
            exigirAdmin(eu, 'manutencao');
            for (const erro of dados.erros) if (ids.includes(erro.id)) Object.assign(erro, { resolvido_em: agora(), resolvido_por: nomeDe(eu) });
            return ids.length;
        },
        painel_enviar(eu, { area, acao, dados: valores }) {
            exigirAdmin(eu, area, true);
            if (!dados.botNoAr) throw new Recusa('PT503', 'O bot está fora do ar. O comando não foi enviado.');
            const pedido = { id: proximo++, area, acao, dados: valores, situacao: 'pendente', resposta: null, criado_em: agora(), concluido_em: null, admin_id: eu, admin: nomeDe(eu) };
            dados.comandos.unshift(pedido);
            return pedido.id;
        },
        painel_comandos(eu, { comando, pular }) {
            exigirAdmin(eu);
            // O bot de mentira responde na hora em que o site pergunta
            for (const pedido of dados.comandos) {
                if (pedido.situacao !== 'pendente') continue;
                const { situacao, ...resposta } = { ...NOTAS_DO_BOT, ...dados.respostas[`${pedido.area}/${pedido.acao}`] };
                Object.assign(pedido, { situacao, resposta, concluido_em: agora() });
            }
            const meus = dados.comandos.filter((pedido) => admin(eu).dono || pedido.admin_id === eu);
            return (comando ? meus.filter(({ id }) => id === comando) : meus.filter(({ acao }) => acao !== 'ler').slice(pular, pular + 50))
                .map((pedido) => ({ ...pedido, pessoa: nomeDe(pedido.dados?.usuario) }));
        },
        painel_pessoas(eu, { termo }) {
            exigirAdmin(eu);
            return Object.entries(pessoas).filter(([id, nome]) => `${id} ${semAcento(nome)}`.includes(semAcento(termo))).slice(0, 10).map(([id, nome]) => ({ id, nome, detalhe: 'Personagem de teste' }));
        },
        painel_acessos(eu) {
            exigirAdmin(eu, 'acessos');
            return { admins: dados.admins.map((item) => ({ areas: [], dono: false, criado_em: agora(), ...item, nome: nomeDe(item.id) })), bloqueios: dados.bloqueios.map((item) => ({ criado_em: agora(), ...item, nome: nomeDe(item.id) })) };
        },
        painel_bloquear(eu, { pessoa, ...resto }) {
            exigirAdmin(eu, 'acessos', true);
            if (pessoa === eu || admin(pessoa)) throw new Recusa('42501', 'Você não pode bloquear essa pessoa.');
            dados.bloqueios = [{ id: pessoa, criado_em: agora(), criado_por: nomeDe(eu), ...resto }, ...dados.bloqueios.filter(({ id }) => id !== pessoa)];
            registrar(eu, 'bloquear', { usuario: pessoa, ...resto });
        },
        painel_desbloquear(eu, { pessoa }) {
            exigirAdmin(eu, 'acessos', true);
            dados.bloqueios = dados.bloqueios.filter(({ id }) => id !== pessoa);
            registrar(eu, 'desbloquear', { usuario: pessoa });
        },
        painel_definir_admin(eu, { pessoa, areas }) {
            exigirAdmin(eu, null, true);
            if (!admin(eu).dono) throw new Recusa('42501', 'Só o dono do painel pode liberar ou retirar acessos de admin.');
            dados.admins = dados.admins.filter(({ id }) => id !== pessoa);
            if (areas.length > 0) dados.admins.push({ id: pessoa, areas, criado_em: agora() });
            registrar(eu, 'definir_admin', { usuario: pessoa, areas });
        }
    };
    return { FUNCOES, daEquipe, estaBloqueado: (id) => Boolean(bloqueio(id)) };
}

module.exports = { criarFuncoes, Recusa };
