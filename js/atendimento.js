import { $, avisar, contar, criar, estado, formatarData, lerNomeDoCanal, meuId } from './base.js';
import { chamar, comBotao } from './banco.js';
import { botao, vazio } from './secoes.js';

const NOTAS = ['Péssimo', 'Ruim', 'Regular', 'Bom', 'Ótimo'];
const OUTROS_POR_VEZ = 20;
const estrelas = (nota) => '★'.repeat(nota) + '☆'.repeat(5 - nota);

/* ---------- Avaliação ---------- */

function mostrarNota({ nota, comentario }, titulo, alterar) {
    return [
        criar('h2', {}, titulo),
        criar('p', { class: 'estrelas', role: 'img', 'aria-label': `Nota ${nota} de 5` }, estrelas(nota)),
        ...(comentario ? [criar('p', {}, comentario)] : []), ...(alterar ? [botao('Alterar', alterar)] : [])
    ];
}

function formularioDeNota(ticket, atual, salvo) {
    const opcoes = NOTAS.map((nome, indice) => {
        const entrada = criar('input', { type: 'radio', name: 'nota', value: String(indice + 1), required: '', 'aria-label': `${indice + 1}: ${nome}` });
        entrada.checked = atual?.nota === indice + 1;
        return criar('label', { title: nome }, entrada, criar('span', { 'aria-hidden': 'true' }, '★'));
    });
    const comentario = criar('textarea', { id: 'avaliacao-comentario', class: 'campo', rows: '3', maxlength: '1000' });
    comentario.value = atual?.comentario ?? '';
    const enviar = criar('button', { type: 'submit', class: 'btn btn-principal btn-pequeno' }, 'Enviar avaliação');
    const formulario = criar('form', { class: 'formulario' },
        criar('fieldset', { class: 'notas' }, criar('legend', {}, 'Como foi o atendimento?'), ...opcoes),
        criar('div', { class: 'linha-campo' }, criar('label', { for: 'avaliacao-comentario' }, 'Comentário ', criar('span', { class: 'opcional' }, '(opcional)')), comentario),
        criar('small', {}, 'A equipe vê a sua nota e o seu comentário.'), enviar);
    formulario.addEventListener('submit', async (evento) => {
        evento.preventDefault();
        const nota = Number(new FormData(formulario).get('nota'));
        const texto = comentario.value.trim() || null;
        if (await comBotao(enviar, async () => { await chamar('portal_avaliar', { ticket: ticket.id, nota, comentario: texto }); return true; })) {
            avisar('Avaliação enviada. Obrigado!');
            salvo({ nota, comentario: texto });
        }
    });
    return formulario;
}

function mostrarAvaliacao(ticket, avaliacao) {
    const destino = $('avaliacao');
    const euAbri = ticket.author_id === meuId() && ticket.atendente_id !== meuId();
    destino.hidden = !avaliacao && !euAbri;
    if (destino.hidden) return;
    const editar = (atual) => destino.replaceChildren(formularioDeNota(ticket, atual, (nova) => mostrarAvaliacao(ticket, nova)));
    if (!avaliacao) editar(null);
    else destino.replaceChildren(...mostrarNota(avaliacao, euAbri ? 'Sua avaliação' : 'Avaliação de quem abriu', euAbri ? () => editar(avaliacao) : null));
}

/* ---------- Aba da equipe: etiquetas, anotações e outros tickets da pessoa ---------- */

async function mostrarInterno(ticket, valido) {
    const [interno, etiquetas] = await Promise.all([chamar('portal_interno', { ticket: ticket.id }), chamar('portal_etiquetas')]);
    if (!valido()) return;
    const recarregar = () => mostrarInterno(ticket, valido).catch((erro) => avisar(erro.message));
    const etiquetar = (etiqueta, ligar, origem) => comBotao(origem, async () => { await chamar('portal_etiquetar', { ticket: ticket.id, etiqueta, ligar }); await recarregar(); });

    const nova = criar('input', { type: 'text', class: 'campo', id: 'nova-etiqueta', maxlength: '30', minlength: '2', required: '', list: 'etiquetas-em-uso', placeholder: 'Nova etiqueta', 'aria-label': 'Nova etiqueta' });
    const juntar = criar('button', { type: 'submit', class: 'btn btn-pequeno' }, 'Adicionar');
    const formularioEtiqueta = criar('form', { class: 'linha-unica' }, nova, juntar,
        criar('datalist', { id: 'etiquetas-em-uso' }, ...Object.keys(etiquetas).filter((nome) => !interno.etiquetas.includes(nome)).map((nome) => criar('option', { value: nome }))));
    formularioEtiqueta.addEventListener('submit', (evento) => { evento.preventDefault(); etiquetar(nova.value, true, juntar); });

    const texto = criar('textarea', { class: 'campo', id: 'nova-anotacao', rows: '3', maxlength: '2000', required: '', placeholder: 'Escreva uma anotação', 'aria-label': 'Nova anotação' });
    // O que já estava escrito continua no campo quando a aba é redesenhada
    texto.value = $('nova-anotacao')?.value ?? '';
    const anotar = criar('button', { type: 'submit', class: 'btn btn-pequeno' }, 'Anotar');
    const formularioAnotacao = criar('form', { class: 'formulario' }, texto, anotar);
    formularioAnotacao.addEventListener('submit', (evento) => {
        evento.preventDefault();
        comBotao(anotar, async () => { await chamar('portal_anotar', { ticket: ticket.id, texto: texto.value }); texto.value = ''; await recarregar(); });
    });

    $('interno-notas').replaceChildren(
        criar('h2', {}, 'Etiquetas'),
        criar('ul', { class: 'etiquetas' }, ...interno.etiquetas.map((nome) => criar('li', { class: 'etiqueta' }, nome,
            criar('button', { type: 'button', 'aria-label': `Retirar a etiqueta ${nome}`, title: 'Retirar', aoClicar: ({ currentTarget }) => etiquetar(nome, false, currentTarget) }, '×')))),
        formularioEtiqueta,
        criar('h2', {}, 'Anotações'),
        criar('ul', { class: 'registros' }, ...interno.anotacoes.map((anotacao) => criar('li', { class: 'registro' },
            criar('div', {}, criar('p', {}, anotacao.texto), criar('small', {}, `${anotacao.minha ? 'você' : anotacao.autor || anotacao.autor_id} · ${formatarData(anotacao.criado_em)}`)),
            ...(anotacao.minha || estado.conta.dono ? [botao('Apagar', ({ currentTarget }) => comBotao(currentTarget, async () => {
                await chamar('portal_apagar_anotacao', { anotacao: anotacao.id });
                await recarregar();
            }), { classe: 'btn-texto' })] : [])))),
        formularioAnotacao
    );
}

async function mostrarOutros(ticket, valido) {
    const { data, count, error } = await estado.cliente.from('tickets')
        .select('id, channel_id, channel_name, closed_at', { count: 'exact' })
        .eq('author_id', ticket.author_id).neq('id', ticket.id).is('excluido_em', null)
        .order('closed_at', { ascending: false }).range(0, OUTROS_POR_VEZ - 1);
    if (!valido()) return;
    const titulo = criar('h2', {}, 'Outros tickets desta pessoa');
    if (error) return $('interno-outros').replaceChildren(titulo, vazio('Não foi possível carregar os outros tickets.'));
    const itens = data.map((outro) => {
        const { emoji, titulo: nome } = lerNomeDoCanal(outro.channel_name);
        return criar('li', {}, criar('a', { href: `?id=${encodeURIComponent(outro.channel_id)}` }, criar('span', {}, emoji ? `${emoji} ${nome}` : nome),
            criar('small', {}, formatarData(outro.closed_at, { day: '2-digit', month: '2-digit', year: 'numeric' }))));
    });
    return $('interno-outros').replaceChildren(titulo,
        itens.length === 0 ? vazio('Este é o único ticket encerrado dela.') : criar('ul', { class: 'outros' }, ...itens),
        ...(count > itens.length ? [criar('a', { class: 'btn btn-pequeno', href: `./?busca=${encodeURIComponent(ticket.author_id)}` }, `Ver todos (${contar(count, 'ticket', 'tickets')})`)] : []));
}

/** Completa a ficha do ticket com a avaliação e, para a equipe, com a aba interna. Nada aqui impede a leitura da conversa. */
export function mostrarAtendimento(ticket, valido) {
    chamar('portal_avaliacao', { ticket: ticket.id })
        .then((avaliacao) => { if (valido()) mostrarAvaliacao(ticket, avaliacao); }).catch(() => { });
    if (!estado.conta?.equipe) return;
    $('aba-interno').hidden = false;
    $('painel-interno').replaceChildren(
        criar('p', { class: 'dica' }, 'Só a equipe vê esta aba.'),
        criar('section', { id: 'interno-notas' }), ...(ticket.author_id ? [criar('section', { id: 'interno-outros' })] : []));
    mostrarInterno(ticket, valido).catch((erro) => { if (valido()) $('interno-notas').replaceChildren(vazio(erro.message)); });
    if (ticket.author_id) mostrarOutros(ticket, valido);
}

export function limparAtendimento() {
    $('avaliacao').hidden = $('aba-interno').hidden = true;
    $('avaliacao').replaceChildren();
    $('painel-interno').replaceChildren();
}
