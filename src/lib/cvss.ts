/**
 * Cálculo da nota base do CVSS v3.1, seguindo as fórmulas da especificação da FIRST
 * (https://www.first.org/cvss/v3.1/specification-document, seções 7.1 e 7.4 e apêndice A).
 * Usado para conferir que a nota de cada achado do relatório bate com o vetor.
 */

export type Faixa = 'Log' | 'Low' | 'Medium' | 'High' | 'Critical';

const PESOS = {
  AV: { N: 0.85, A: 0.62, L: 0.55, P: 0.2 },
  AC: { L: 0.77, H: 0.44 },
  PR: { N: 0.85, L: 0.62, H: 0.27 },
  PR_C: { N: 0.85, L: 0.68, H: 0.5 },
  UI: { N: 0.85, R: 0.62 },
  CIA: { H: 0.56, L: 0.22, N: 0 },
} as const;

export interface Vetor {
  AV: 'N' | 'A' | 'L' | 'P';
  AC: 'L' | 'H';
  PR: 'N' | 'L' | 'H';
  UI: 'N' | 'R';
  S: 'U' | 'C';
  C: 'H' | 'L' | 'N';
  I: 'H' | 'L' | 'N';
  A: 'H' | 'L' | 'N';
}

const VALIDOS: Record<keyof Vetor, string[]> = {
  AV: ['N', 'A', 'L', 'P'],
  AC: ['L', 'H'],
  PR: ['N', 'L', 'H'],
  UI: ['N', 'R'],
  S: ['U', 'C'],
  C: ['H', 'L', 'N'],
  I: ['H', 'L', 'N'],
  A: ['H', 'L', 'N'],
};

/** Lê "CVSS:3.1/AV:N/AC:H/..." e devolve as oito métricas base, ou null se faltar alguma. */
export function lerVetor(texto: string): Vetor | null {
  const partes = texto.trim().split('/');
  if (partes[0] !== 'CVSS:3.1') return null;
  const v: Partial<Record<keyof Vetor, string>> = {};
  for (const p of partes.slice(1)) {
    const [k, val] = p.split(':') as [keyof Vetor, string];
    if (!(k in VALIDOS) || !VALIDOS[k].includes(val) || k in v) return null;
    v[k] = val;
  }
  return (Object.keys(VALIDOS) as (keyof Vetor)[]).every((k) => k in v) ? (v as Vetor) : null;
}

/** Roundup do apêndice A da especificação 3.1 (evita erro de ponto flutuante). */
export function arredondarParaCima(x: number): number {
  const inteiro = Math.round(x * 100000);
  if (inteiro % 10000 === 0) return inteiro / 100000;
  return (Math.floor(inteiro / 10000) + 1) / 10;
}

export function notaBase(v: Vetor): number {
  const iss = 1 - (1 - PESOS.CIA[v.C]) * (1 - PESOS.CIA[v.I]) * (1 - PESOS.CIA[v.A]);
  const impacto = v.S === 'U' ? 6.42 * iss : 7.52 * (iss - 0.029) - 3.25 * Math.pow(iss - 0.02, 15);
  const pr = v.S === 'U' ? PESOS.PR[v.PR] : PESOS.PR_C[v.PR];
  const exploracao = 8.22 * PESOS.AV[v.AV] * PESOS.AC[v.AC] * pr * PESOS.UI[v.UI];
  if (impacto <= 0) return 0;
  const soma = v.S === 'U' ? impacto + exploracao : 1.08 * (impacto + exploracao);
  return arredondarParaCima(Math.min(soma, 10));
}

/** Faixa qualitativa (tabela 14 da especificação). Nota 0 aparece como "Log", como no OpenVAS. */
export function faixa(nota: number): Faixa {
  if (nota === 0) return 'Log';
  if (nota < 4) return 'Low';
  if (nota < 7) return 'Medium';
  if (nota < 9) return 'High';
  return 'Critical';
}

/** Tradução curta de cada pedaço do vetor, para mostrar ao aluno. */
export const SIGNIFICADO: Record<keyof Vetor, { nome: string; valores: Record<string, string> }> = {
  AV: { nome: 'Por onde o ataque chega', valores: { N: 'pela rede (Network)', A: 'só da rede local (Adjacent)', L: 'com acesso local à máquina (Local)', P: 'com acesso físico (Physical)' } },
  AC: { nome: 'Dificuldade', valores: { L: 'fácil de executar (Low)', H: 'difícil de executar (High)' } },
  PR: { nome: 'Login necessário', valores: { N: 'não precisa de login (None)', L: 'precisa de conta comum (Low)', H: 'precisa de conta de administrador (High)' } },
  UI: { nome: 'Ajuda da vítima', valores: { N: 'não precisa (None)', R: 'precisa que alguém clique ou abra algo (Required)' } },
  S: { nome: 'Alcance', valores: { U: 'fica no próprio componente (Unchanged)', C: 'atinge outros componentes (Changed)' } },
  C: { nome: 'Confidencialidade', valores: { H: 'impacto alto', L: 'impacto baixo', N: 'sem impacto' } },
  I: { nome: 'Integridade', valores: { H: 'impacto alto', L: 'impacto baixo', N: 'sem impacto' } },
  A: { nome: 'Disponibilidade', valores: { H: 'impacto alto', L: 'impacto baixo', N: 'sem impacto' } },
};
