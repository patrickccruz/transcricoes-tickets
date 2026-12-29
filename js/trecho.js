import { criar } from './base.js';

/** Ignora maiúsculas e acentos sem mudar o tamanho do texto, para as posições valerem no original */
export const simplificar = (texto) => texto.replace(/[\u00c0-\u017f]/g, (letra) => letra.normalize('NFD')[0]).toLowerCase();

/** Partes do texto com o termo procurado destacado */
export function criarTrecho(texto, termo) {
    const procurado = simplificar(termo.trim());
    const base = simplificar(texto);
    const partes = [];
    let fim = 0;
    for (let i = base.indexOf(procurado); procurado && i !== -1; i = base.indexOf(procurado, fim)) {
        partes.push(texto.slice(fim, i), criar('mark', {}, texto.slice(i, i + procurado.length)));
        fim = i + procurado.length;
    }
    partes.push(texto.slice(fim));
    return partes.filter((parte) => parte !== '');
}
