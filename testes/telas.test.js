'use strict';
// Telas da equipe e painel de administração. Rode na raiz do portal: node --test testes/telas.test.js
const { after, before, describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { EXECUTAVEL, abrirNavegador } = require('./navegador');
const { criarSupabase, sessaoDe } = require('./supabase-simulado');

const AUTOR = { id: '100000000000000001', nome: 'autor.teste' };
const EQUIPE = { id: '100000000000000002', nome: 'equipe.teste' };
const DONO = { id: '100000000000000003', nome: 'dono.teste' };
const ALVO = '100000000000000004';
const PESSOAS = { [AUTOR.id]: AUTOR.nome, [EQUIPE.id]: EQUIPE.nome, [DONO.id]: DONO.nome, [ALVO]: 'alvo.teste' };
const SOU_DONO = { admins: [{ id: DONO.id, dono: true }] };
const MINUTO = 60 * 1000;
const ha = (ms) => new Date(Date.now() - ms).toISOString();

const ticket = (id, dados = {}) => ({
    id, channel_id: String(900000000000000000n + BigInt(id)), channel_name: `🚫-0${200 + id}-🧰-suporte-autor-equipe`,
    author_id: AUTOR.id, closer_id: EQUIPE.id, atendente_id: EQUIPE.id, closed_at: ha(id * 24 * 60 * MINUTO),
    transcript_html: '<!DOCTYPE html><html><head></head><body><main><div class="mensagem" id="msg-1455000000000000001"><div class="conteudo-msg"><span class="nome-autor">Ana</span><div class="texto-msg">Olá</div></div></div></main></body></html>', ...dados
});
const aberto = (numero, dados = {}) => ({
    canal: String(910000000000000000n + BigInt(numero)), numero: `0${numero}`, categoria: 'suporte', aberto_em: ha(30 * MINUTO), autor_id: AUTOR.id, autor: AUTOR.nome,
    atendente_id: null, atendente: null, esperando: true, primeira_resposta_em: null, em_transferencia: false, inatividade: 0, ...dados
});
const U = { nome: 'usuario', tipo: 'User', obrigatorio: true, descricao: 'Quem vai receber', escolhas: null };
const CATALOGO = {
    moderacao: [
        { nome: 'avisar', titulo: 'Avisar no privado', grave: false, campos: [U, { nome: 'mensagem', tipo: 'String', obrigatorio: true, escolhas: null, maximo: 1500 }] },
        { nome: 'castigar', titulo: 'Aplicar castigo', grave: true, campos: [U, { nome: 'duracao', tipo: 'Integer', obrigatorio: true, escolhas: [{ name: '1 hora', value: 60 }] }, { nome: 'motivo', tipo: 'String', obrigatorio: false, escolhas: null, maximo: 500 }] }
    ],
    oficiais: [], manutencao: [{ nome: 'backup', titulo: 'Fazer backup agora', grave: false, campos: [] }]
};
const noAr = (dados = {}) => ({ estado: { iniciado_em: ha(120 * MINUTO), visto_em: ha(5000), encerramento: null, dados: { versao: '2.0.0', ping: 90, memoria: 120 }, verificacoes: { feita_em: ha(MINUTO), itens: [{ nome: 'Banco de dados', situacao: 'ok', detalhe: 'Responde.' }, { nome: 'Canais', situacao: 'erro', detalhe: 'Falta um canal.' }] }, catalogo: CATALOGO, ...dados } });

describe('telas da equipe e painel', { skip: !EXECUTAVEL && 'Edge ou Chrome não encontrado', concurrency: 4 }, () => {
    let navegador;
    before(async () => { navegador = await abrirNavegador(); });
    after(() => navegador?.fechar());

    async function abrir(caminho, conta, { dados, tickets = [ticket(1)], ...opcoes } = {}) {
        const supabase = criarSupabase({ tickets, equipe: [EQUIPE.id], pessoas: PESSOAS, conta, dados });
        const antes = `if (window === top && !sessionStorage.preparado) { sessionStorage.preparado = 1; localStorage.setItem('uni-portal-sessao', ${JSON.stringify(JSON.stringify(sessaoDe(conta.id, conta.nome)))}); }`;
        const pagina = await navegador.novaPagina({ caminho, backend: supabase.backend, antes, ...opcoes });
        pagina.dados = supabase.estado.dados;
        pagina.textos = (seletor) => pagina.avaliar(`[...document.querySelectorAll(${JSON.stringify(seletor)})].map((item) => item.textContent)`);
        pagina.clicar = async (texto, seletor = 'button') => {
            const alvo = `[...document.querySelectorAll(${JSON.stringify(seletor)})].find((item) => item.textContent.trim() === ${JSON.stringify(texto)} && item.getClientRects().length > 0)`;
            await pagina.esperar(alvo);
            await pagina.avaliar(`${alvo}.click()`);
        };
        pagina.digitar = (seletor, valor) => pagina.avaliar(`(() => {
            const campo = document.querySelector(${JSON.stringify(seletor)}); campo.focus(); campo.value = ${JSON.stringify(valor)};
            campo.dispatchEvent(new Event('input')); campo.dispatchEvent(new Event('change')); })()`);
        return pagina;
    }
    const tela = (nome) => `document.body.dataset.tela === '${nome}'`;
    const aviso = `document.getElementById('toast').textContent`;

    test('o menu mostra só o que a conta pode usar', async () => {
        const oficiais = [{ id: AUTOR.id, nome: 'Ana', rank: 'Sergeant', ordem: 1, saiu: false, registros: 0 }];
        const casos = [
            [AUTOR, {}, ['Tickets', 'Abertos']],
            [AUTOR, { oficiais }, ['Tickets', 'Abertos', 'Oficiais']],
            [EQUIPE, {}, ['Tickets', 'Abertos', 'Desempenho']],
            [EQUIPE, { admins: [{ id: EQUIPE.id, areas: ['moderacao'] }] }, ['Tickets', 'Abertos', 'Desempenho', 'Painel']],
            [DONO, SOU_DONO, ['Tickets', 'Abertos', 'Desempenho', 'Oficiais', 'Painel']]
        ];
        for (const [conta, dados, esperado] of casos) {
            const pagina = await abrir('', conta, { dados });
            await pagina.esperar(tela('lista'));
            assert.deepEqual(await pagina.textos('#secoes a'), esperado);
        }
        // Digitar o endereço não abre o que o menu esconde
        for (const secao of ['painel', 'desempenho', 'oficiais']) {
            const pagina = await abrir(`?ver=${secao}`, AUTOR);
            await pagina.esperar(`document.getElementById('aviso-titulo').textContent === 'Esta parte não está liberada'`);
        }
    });

    test('conta bloqueada vê o motivo e nenhum ticket', async () => {
        const pagina = await abrir('', AUTOR, { dados: { bloqueios: [{ id: AUTOR.id, site: true, motivo: 'Uso indevido.', termina_em: '2030-01-02T15:00:00Z' }] } });
        await pagina.esperar(`document.getElementById('aviso-titulo').textContent === 'Acesso bloqueado'`);
        assert.match(await pagina.avaliar(`document.getElementById('aviso-texto').textContent`), / Uso indevido\. O bloqueio termina em 02\/01\/2030, 12:00\.$/);
        assert.equal(await pagina.avaliar(`getComputedStyle(document.getElementById('aviso')).borderBottomWidth`), '0px');
        assert.equal(await pagina.avaliar(`document.querySelectorAll('.ticket-link').length`), 0);
    });

    test('tickets abertos: quem abriu acompanha; o admin assume, lê, responde e fecha com confirmação', async () => {
        const abertos = [aberto(301), aberto(302, { autor_id: ALVO, autor: 'alvo.teste', esperando: false, atendente_id: EQUIPE.id, atendente: EQUIPE.nome })];
        const doAutor = await abrir('?ver=abertos', AUTOR, { dados: { abertos } });
        await doAutor.esperar(tela('secao'));
        assert.deepEqual(await doAutor.textos('.cartao h2'), ['🧰Suporte 0301']);
        assert.deepEqual(await doAutor.textos('.cartao-acoes > *'), ['Abrir no Discord']);

        const respostas = { 'tickets/ler': { mensagens: [{ autor: 'Ana', bot: false, em: ha(MINUTO), texto: '<b>oi</b>', anexos: [] }] }, 'tickets/responder': { titulo: 'Resposta enviada', texto: 'Publicada no canal.' } };
        const pagina = await abrir('?ver=abertos', DONO, { dados: { ...SOU_DONO, abertos, respostas } });
        await pagina.esperar(tela('secao'));
        assert.equal(await pagina.avaliar(`document.getElementById('secao-resumo').textContent`), '2 tickets, 1 sem atendente');
        await pagina.clicar('Assumir');
        await pagina.esperar(`${aviso}.includes('O comando terminou.')`);
        assert.deepEqual([pagina.dados.comandos[0].acao, pagina.dados.comandos[0].dados], ['assumir', { canal: abertos[0].canal }]);

        await pagina.clicar('Ver conversa');
        await pagina.esperar(`document.querySelector('.mensagens p')`);
        assert.equal(await pagina.avaliar(`document.querySelector('.mensagens p').textContent`), '<b>oi</b>');
        await pagina.digitar('.conversa-aberta textarea', 'Já estou vendo.');
        await pagina.clicar('Responder');
        await pagina.esperar(`${aviso} === 'Publicada no canal.'`);
        assert.equal(pagina.dados.comandos.find(({ acao }) => acao === 'responder').dados.mensagem, 'Já estou vendo.');
        await pagina.clicar('Ver conversa');

        await pagina.clicar('Fechar');
        await pagina.clicar('Cancelar', '.janela button');
        assert.ok(!pagina.dados.comandos.some(({ acao }) => acao === 'fechar'));
        await pagina.clicar('Fechar');
        await pagina.clicar('Fechar ticket', '.janela button');
        await pagina.esperar(`!document.querySelector('.janela')`);
        for (let i = 0; i < 100 && !pagina.dados.comandos.some(({ acao }) => acao === 'fechar'); i++) await new Promise((resolver) => { setTimeout(resolver, 50); });
        assert.ok(pagina.dados.comandos.some(({ acao }) => acao === 'fechar'));
        assert.deepEqual(pagina.violacoes, []);
    });

    test('a busca nas conversas destaca o termo e abre a mensagem', async () => {
        const mensagens = [{ channel_id: ticket(1).channel_id, closed_at: ha(0), mensagem_id: '1455000000000000001', autor_nome: 'Ana', criado_em: ha(0), trecho: 'O VEÍCULO <i>sumiu</i>' },
            { channel_id: '999999999999999999', closed_at: ha(0), mensagem_id: '2', autor_nome: 'Outra', criado_em: ha(0), trecho: 'veiculo de outra pessoa' }];
        const pagina = await abrir('?busca=veiculo', AUTOR, { dados: { mensagens } });
        await pagina.esperar(tela('lista'));
        await pagina.clicar('Dentro das conversas');
        await pagina.esperar(`document.getElementById('situacao-lista').textContent === '1 mensagem'`);
        assert.equal(await pagina.avaliar(`document.querySelector('.trecho mark').textContent`), 'VEÍCULO');
        assert.equal(await pagina.avaliar(`document.querySelector('.trecho p').textContent`), 'Ana: O VEÍCULO <i>sumiu</i>');
        assert.ok(await pagina.avaliar(`document.getElementById('filtros').hidden`));
        assert.equal(await pagina.avaliar('location.search'), '?busca=veiculo&em=conversas');
        await pagina.avaliar(`document.querySelector('.trecho').click()`);
        await pagina.esperar(`${tela('ticket')} && document.getElementById('transcript-iframe').contentDocument.querySelector('.portal-atual')`);
    });

    test('quem abriu avalia e pode alterar; a equipe só vê a nota', async () => {
        const pagina = await abrir(`?id=${ticket(1).channel_id}`, AUTOR);
        await pagina.esperar(`document.querySelector('.notas')`);
        await pagina.avaliar(`document.querySelectorAll('.notas input')[3].click()`);
        await pagina.digitar('#avaliacao-comentario', 'Muito bom');
        await pagina.clicar('Enviar avaliação');
        await pagina.esperar(`document.querySelector('.estrelas')`);
        assert.equal(await pagina.avaliar(`document.querySelector('.estrelas').getAttribute('aria-label')`), 'Nota 4 de 5');
        assert.deepEqual({ ...pagina.dados.avaliacoes[1], criado_em: null }, { nota: 4, comentario: 'Muito bom', criado_em: null });
        assert.ok(await pagina.avaliar(`document.getElementById('aba-interno').hidden`));
        await pagina.clicar('Alterar');
        assert.equal(await pagina.avaliar(`document.querySelector('.notas input:checked').value`), '4');

        const daEquipe = await abrir(`?id=${ticket(1).channel_id}`, EQUIPE, { dados: { avaliacoes: { 1: { nota: 2, comentario: null } } } });
        await daEquipe.esperar(`document.querySelector('.estrelas')`);
        assert.ok(!await daEquipe.avaliar(`[...document.querySelectorAll('#avaliacao button')].length`));
    });

    test('a aba da equipe guarda etiquetas e anotações e lista os outros tickets da pessoa', async () => {
        const pagina = await abrir(`?id=${ticket(1).channel_id}`, EQUIPE, { tickets: [ticket(1), ticket(2), ticket(3, { author_id: ALVO })], dados: { anotacoes: [{ id: 90, ticket: 1, texto: 'De outra pessoa', criado_em: ha(0), autor_id: DONO.id }] } });
        await pagina.esperar(`document.querySelector('#nova-etiqueta')`);
        await pagina.avaliar(`document.getElementById('aba-interno').click()`);
        await pagina.digitar('#nova-anotacao', 'rascunho que não pode sumir');
        await pagina.digitar('#nova-etiqueta', 'Reembolso');
        await pagina.clicar('Adicionar');
        await pagina.esperar(`document.querySelector('.etiqueta')?.textContent === 'reembolso×'`);
        assert.equal(await pagina.avaliar(`document.getElementById('nova-anotacao').value`), 'rascunho que não pode sumir');
        await pagina.clicar('Anotar');
        await pagina.esperar(`document.querySelectorAll('#interno-notas .registro').length === 2`);
        assert.equal((await pagina.textos('#interno-notas .btn-texto')).length, 1); // só a própria pode ser apagada
        await pagina.clicar('Apagar');
        await pagina.esperar(`document.querySelectorAll('#interno-notas .registro').length === 1`);
        assert.deepEqual(await pagina.avaliar(`[...document.querySelectorAll('.outros a')].map((link) => link.getAttribute('href'))`), [`?id=${ticket(2).channel_id}`]);

        // A etiqueta vira filtro na lista
        const lista = await abrir('', EQUIPE, { tickets: [ticket(1), ticket(2)], dados: { etiquetas: { reembolso: [2] } } });
        await lista.esperar(`${tela('lista')} && !document.getElementById('campo-etiqueta').hidden`);
        await lista.digitar('#filtro-etiqueta', 'reembolso');
        await lista.esperar(`document.getElementById('situacao-lista').textContent === '1 ticket'`);
        assert.equal(await lista.avaliar(`document.querySelector('.ticket-numero').textContent`), '0202');
    });

    test('desempenho e fichas dos oficiais', async () => {
        const desempenho = { tickets: 12, com_resposta: 10, espera: 1500, duracao: 7200, nota: 4.25, avaliacoes: 4, meses: [{ mes: '2026-11', tickets: 12, espera: 1500, nota: null, avaliacoes: 0 }], atendentes: [{ id: EQUIPE.id, nome: EQUIPE.nome, tickets: 12, espera: null, nota: null, avaliacoes: 0 }] };
        const pagina = await abrir('?ver=desempenho', EQUIPE, { dados: { desempenho } });
        await pagina.esperar(tela('secao'));
        assert.deepEqual(await pagina.textos('.numeros b'), ['25 min', '2 h', '★ 4,3']);
        assert.deepEqual(await pagina.textos('.tabela tbody td'), ['12', '—', 'sem avaliação']);
        assert.equal(pagina.dados.periodoPedido, 90);
        await pagina.digitar('#secao .filtros select', '');
        for (let i = 0; i < 100 && pagina.dados.periodoPedido !== null; i++) await new Promise((resolver) => { setTimeout(resolver, 50); });
        assert.equal(pagina.dados.periodoPedido, null);
        await pagina.esperar(`${tela('secao')} && document.querySelector('#secao .filtros select')?.value === ''`);

        const oficiais = [{ id: AUTOR.id, nome: 'Ana', rank: 'Sergeant', ordem: 1, saiu: false, registros: 1 }, { id: ALVO, nome: 'Beto', rank: null, ordem: null, saiu: true, registros: 0 }];
        const fichas = { [AUTOR.id]: [{ id: 1, tipo: 'sancao', detalhe: 'Advertência', motivo: 'Atraso', criado_em: ha(0), termina_em: '2099-01-01T12:00:00Z', executor: 'dono.teste' }] };
        const deTodos = await abrir('?ver=oficiais', DONO, { dados: { ...SOU_DONO, oficiais, fichas } });
        await deTodos.esperar(tela('secao'));
        assert.equal(await deTodos.avaliar(`document.getElementById('secao-resumo').textContent`), '1 oficial');
        await deTodos.avaliar(`document.querySelector('.pessoa').click()`);
        await deTodos.esperar(`document.querySelector('.registro .etiqueta')`);
        assert.match((await deTodos.textos('.registro'))[0], /SançãoAdvertênciaem vigorAtraso.*até 01\/01\/2099/);
        const propria = await abrir('?ver=oficiais', AUTOR, { dados: { oficiais, fichas } });
        await propria.esperar(`document.querySelector('.registro')`);
        assert.deepEqual([await propria.textos('#secao h1'), await propria.textos('.pessoa')], [['Minha ficha'], []]);
    });

    test('painel: saúde do bot e quando ele está fora do ar', async () => {
        const medicoes = Array.from({ length: 12 }, (_, i) => [ha((12 - i) * 5 * MINUTO), 80 + i, 100]);
        const pagina = await abrir('?ver=painel', DONO, { dados: { ...SOU_DONO, painel: { ...noAr(), medicoes } } });
        await pagina.esperar(tela('secao'));
        assert.equal(await pagina.avaliar(`document.getElementById('secao-resumo').textContent`), '✓No ar há 2 h');
        assert.deepEqual(await pagina.textos('.verificacoes b'), ['Canais', 'Banco de dados']); // problemas primeiro
        assert.equal(await pagina.avaliar(`document.querySelectorAll('.grafico svg .linha').length`), 2);
        await pagina.avaliar(`document.querySelector('.grafico svg').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))`);
        assert.match(await pagina.avaliar(`document.querySelector('.grafico .dica').textContent`), /: 91 ms$/);

        for (const [estado, esperado] of [[{ visto_em: ha(10 * MINUTO) }, /Fora do ar há 10 min/], [{ visto_em: ha(10 * MINUTO), encerramento: 'reinício pedido' }, /Desligado há 10 min: reinício pedido/]]) {
            const parado = await abrir('?ver=painel', DONO, { dados: { ...SOU_DONO, painel: noAr(estado) } });
            await parado.esperar(tela('secao'));
            assert.match(await parado.avaliar(`document.getElementById('secao-resumo').textContent`), esperado);
        }
    });

    test('painel: comando grave pede confirmação, mostra o resultado e fica no histórico', async () => {
        const respostas = { 'moderacao/castigar': { titulo: 'Castigo aplicado', texto: 'Ver no canal: https://discord.com/channels/1/2 e https://exemplo.com/x', campos: [] } };
        const pagina = await abrir('?ver=painel&aba=comandos', DONO, { dados: { ...SOU_DONO, painel: noAr(), respostas } });
        await pagina.clicar('Aplicar castigo', '.pessoa');
        await pagina.digitar('.comando .escolha input', 'alvo');
        await pagina.esperar(`document.querySelector('.sugestoes b')`);
        await pagina.avaliar(`document.querySelector('.sugestoes [role=option]').dispatchEvent(new PointerEvent('pointerdown', { cancelable: true }))`);
        await pagina.digitar('.comando select', '60');
        await pagina.clicar('Aplicar castigo', '.comando button');
        await pagina.esperar(`document.querySelector('.janela')`);
        assert.deepEqual(await pagina.textos('.janela dd'), ['alvo.teste', '1 hora']);
        assert.equal(pagina.dados.comandos.length, 0);
        await pagina.clicar('Aplicar castigo', '.janela button');
        await pagina.esperar(`document.querySelector('.resultado')`);
        assert.deepEqual(pagina.dados.comandos[0].dados, { usuario: ALVO, duracao: 60 });
        assert.deepEqual(await pagina.avaliar(`[...document.querySelectorAll('.resultado a')].map((link) => link.href)`), ['https://discord.com/channels/1/2']);

        await pagina.clicar('Histórico');
        await pagina.esperar(`document.querySelector('.erro dd')`);
        assert.deepEqual((await pagina.textos('.erro dd')).slice(0, 2), [`alvo.teste (${ALVO})`, '1 hora']);
        assert.deepEqual(pagina.violacoes, []);
    });

    test('painel: bot parado e login antigo não perdem o que foi digitado nem viram erro genérico', async () => {
        const parado = await abrir('?ver=painel&aba=comandos', DONO, { dados: { ...SOU_DONO, painel: noAr(), botNoAr: false } });
        await parado.clicar('Avisar no privado', '.pessoa');
        await parado.digitar('.comando .escolha input', 'nome solto');
        await parado.digitar('.comando textarea', 'Texto importante');
        await parado.clicar('Avisar no privado', '.comando button');
        assert.equal(parado.dados.comandos.length, 0); // nome que não foi escolhido na lista
        await parado.digitar('.comando .escolha input', ALVO);
        await parado.clicar('Avisar no privado', '.comando button');
        await parado.esperar(`document.querySelector('.resultado p')?.textContent === 'O bot está fora do ar. O comando não foi enviado.'`);
        assert.equal(await parado.avaliar(`document.querySelector('.comando textarea').value`), 'Texto importante');

        const antigo = await abrir('?ver=painel&aba=comandos', DONO, { dados: { ...SOU_DONO, painel: noAr(), loginRecente: false } });
        await antigo.clicar('Fazer backup agora', '.pessoa');
        await antigo.clicar('Fazer backup agora', '.comando button');
        await antigo.esperar(`document.getElementById('aviso-texto').textContent.includes('pedem um login recente')`);
    });

    test('painel: erros por código, resolver, bloquear pessoa e liberar outro admin', async () => {
        const erro = (id, codigo, mensagem) => ({ id, codigos: [codigo], nivel: 'error', mensagem, causa: null, rastro: null, comando: null, usuario_id: null, usuario: null, vezes: 1, primeira_vez: ha(0), ultima_vez: ha(0), resolvido_em: null });
        const pagina = await abrir('?ver=painel&aba=erros', DONO, { dados: { ...SOU_DONO, painel: noAr(), erros: [erro(1, 'E-AAAAA', 'Falha A'), erro(2, 'E-BBBBB', 'Falha B')] } });
        await pagina.esperar(`document.querySelectorAll('.erro').length === 2`);
        await pagina.digitar('#secao .filtros input', 'e-bbbbb');
        assert.deepEqual(await pagina.textos('.erro-texto b'), ['Falha B']);
        await pagina.avaliar(`document.querySelector('.erro').open = true`);
        await pagina.clicar('Marcar como resolvido');
        await pagina.esperar(`document.querySelector('.erro-texto b').textContent === 'Falha A'`);

        await pagina.clicar('Acessos');
        await pagina.esperar(`document.querySelector('#bloqueio-motivo')`);
        await pagina.digitar('.escolha input', ALVO);
        await pagina.digitar('#bloqueio-motivo', 'Spam de tickets');
        await pagina.digitar('#bloqueio-prazo', '7');
        await pagina.clicar('Bloquear');
        await pagina.esperar(`${aviso}.includes('pelo menos um acesso')`);
        await pagina.avaliar(`document.querySelector('input[name=tickets]').click()`);
        await pagina.clicar('Bloquear');
        await pagina.clicar('Bloquear', '.janela button');
        await pagina.esperar(`document.querySelector('.registro b')?.textContent === 'alvo.teste'`);
        const [bloqueio] = pagina.dados.bloqueios;
        assert.deepEqual([bloqueio.site, bloqueio.tickets, bloqueio.comandos, bloqueio.motivo], [false, true, false, 'Spam de tickets']);
        assert.ok(Math.abs(Date.parse(bloqueio.termina_em) - Date.now() - 7 * 24 * 60 * MINUTO) < MINUTO);

        await pagina.avaliar(`document.querySelectorAll('.escolha input')[1].value = '${EQUIPE.id}'`);
        await pagina.avaliar(`document.querySelector('input[name=moderacao]').click()`);
        await pagina.clicar('Liberar no painel');
        await pagina.clicar('Liberar', '.janela button');
        await pagina.esperar(`${aviso} === 'Acesso liberado'`);
        assert.deepEqual(pagina.dados.admins.at(-1).areas, ['moderacao']);

        // Quem foi liberado só em uma parte não vê as outras
        const limitado = await abrir('?ver=painel&aba=acessos', EQUIPE, { dados: { admins: [{ id: EQUIPE.id, areas: ['moderacao'] }], painel: noAr() } });
        await limitado.esperar(tela('secao'));
        assert.deepEqual(await limitado.textos('[data-aba]'), ['Saúde', 'Erros', 'Comandos', 'Histórico']);
        await limitado.clicar('Comandos');
        await limitado.esperar(`document.querySelector('.lista-e-ficha')`);
        assert.deepEqual(await limitado.textos('.lista-e-ficha .pessoa'), ['Avisar no privado', 'Aplicar castigo']);
    });

    test('nenhuma tela passa da largura do celular', async () => {
        const dados = { ...SOU_DONO, painel: noAr(), abertos: [aberto(301)], erros: [{ id: 1, codigos: ['E-AAAAA'], nivel: 'error', mensagem: 'x'.repeat(300), causa: 'y'.repeat(300), rastro: 'z'.repeat(900), vezes: 1, primeira_vez: ha(0), ultima_vez: ha(0), resolvido_em: null }] };
        const pagina = await abrir('?ver=abertos', DONO, { dados, largura: 360, altura: 740, celular: true });
        for (const caminho of ['?ver=abertos', '?ver=desempenho', '?ver=oficiais', '?ver=painel', '?ver=painel&aba=erros', '?ver=painel&aba=comandos', '?ver=painel&aba=acessos']) {
            await pagina.abrir(caminho);
            await pagina.esperar(`${tela('secao')} && location.search.startsWith('${caminho}')`);
            assert.ok(await pagina.avaliar('document.documentElement.scrollWidth <= 360 && document.querySelector(".so-secao").scrollWidth <= 360'), caminho);
        }
        assert.ok(await pagina.avaliar(`document.querySelector('[data-aba][aria-pressed="true"]').getBoundingClientRect().right <= 360`), 'a aba aberta aparece inteira');
    });
});
