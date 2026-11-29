import { describe, expect, test } from 'vitest';
import { relatorioSchema } from '@/schemas';
import { faixa, lerVetor, notaBase } from '@/lib/cvss';
import { respostaCorreta } from '@/components/interativos/comum/respostas';
import json from '../src/content/dados/relatorios/lab-encontro-06.json';

const nota = (v: string) => notaBase(lerVetor(`CVSS:3.1/${v}`)!);

describe('CVSS 3.1', () => {
  test('notas conhecidas', () => {
    expect(nota('AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:H/A:H')).toBe(8.1); // CVE-2024-6387
    expect(nota('AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H')).toBe(9.8);
    expect(nota('AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N')).toBe(6.1);
    expect(nota('AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H')).toBe(7.8);
    expect(nota('AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H')).toBe(10);
    expect(nota('AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:N')).toBe(0);
  });
  test('faixas', () => {
    expect([0, 0.1, 3.9, 4, 6.9, 7, 8.9, 9, 10].map(faixa)).toEqual(['Log', 'Low', 'Low', 'Medium', 'Medium', 'High', 'High', 'Critical', 'Critical']);
  });
  test('vetor inválido', () => {
    expect(lerVetor('CVSS:3.1/AV:N/AC:H')).toBeNull();
    expect(lerVetor('CVSS:3.0/AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:H/A:H')).toBeNull();
    expect(lerVetor('CVSS:3.1/AV:X/AC:H/PR:N/UI:N/S:U/C:H/I:H/A:H')).toBeNull();
  });
});

describe('relatório do encontro 6', () => {
  const r = relatorioSchema.parse(json);
  const visiveis = r.achados.filter((a) => a.qod >= r.qodMinimo);
  const m = (id: string) => r.missoes.find((x) => x.id === id)!;

  test('severidade bate com o vetor', () => {
    for (const a of r.achados) if (a.vetor) expect(a.severidade).toBe(notaBase(lerVetor(a.vetor)!));
  });
  test('respostas das missões batem com os dados', () => {
    const graves = visiveis.filter((a) => a.severidade >= 7).length;
    expect(respostaCorreta(m('quantos-graves').resposta, String(graves))).toBe(true);
    const srv = r.achados.find((a) => a.host === 'srv-lab' && a.porta === '22/tcp')!;
    expect(respostaCorreta(m('cve-srv-lab').resposta, srv.cve[0]!)).toBe(true);
    const maior = Math.max(...r.achados.map((a) => a.severidade));
    expect(respostaCorreta(m('maior-nota').resposta, String(maior))).toBe(true);
    const escondidos = [...new Set(r.achados.filter((a) => a.qod < r.qodMinimo).map((a) => a.host))];
    expect(escondidos).toEqual(['srv-legado']);
    expect(respostaCorreta(m('escondido').resposta, escondidos[0]!)).toBe(true);
    expect(srv.observacao).toContain('1:9.6p1-3ubuntu13.3');
    for (const v of ['1:9.6p1-3ubuntu13.3', '3ubuntu13.3', '9.6p1-3ubuntu13.3']) expect(respostaCorreta(m('pacote-corrigido').resposta, v)).toBe(true);
    expect(respostaCorreta(m('pacote-corrigido').resposta, '3ubuntu13.5')).toBe(false);
    const p9100 = r.achados.find((a) => a.porta === '9100/tcp')!;
    expect(lerVetor(p9100.vetor!)!.AV).toBe('A');
    expect(respostaCorreta(m('av-9100').resposta, 'av:a')).toBe(true);
  });
});
