import { describe, expect, test } from 'vitest';
import { redeSchema, conjuntoMissoesSchema } from '@/schemas';
import { executar } from '@/components/interativos/Terminal/motor';
import { respostaCorreta } from '@/components/interativos/comum/respostas';
import json from '../src/content/dados/redes/lab-encontro-04.json';
import missoesJson from '../src/content/dados/missoes/lab-encontro-05.json';

const rede = redeSchema.parse(json);
const ctx = { rede, historico: [], rng: () => 0.5, agora: () => new Date('2026-11-23T14:02:00-03:00'), root: false };
const rodar = (c: string) => executar(c, ctx).linhas.join('\n');

describe('scripts NSE no nmap simulado, encontro 5', () => {
  test('--script-help igual ao slide', () => {
    const s = rodar('nmap --script-help http-title');
    expect(s).toContain('http-title\nCategories: default discovery safe\nhttps://nmap.org/nsedoc/scripts/http-title.html\n  Shows the title of the default page of a web server.');
  });
  test('-sC igual ao slide 07', () => {
    const s = rodar('sudo nmap -sC -p 22,8080 192.168.56.20');
    expect(s).toContain(
      'PORT     STATE SERVICE\n22/tcp   open  ssh\n| ssh-hostkey:\n|   256 3c:8e:21:7a:55:0b:9f:d4:6e:12:aa:40:c1:7f:2e:91 (ECDSA)\n|_  256 9a:1f:63:c0:48:e2:b7:15:3d:8a:06:fe:72:c9:5b:14 (ED25519)\n8080/tcp open  http-proxy\n|_http-title: Intranet - Clinica Patas & Cia',
    );
  });
  test('categorias perigosas são recusadas', () => {
    for (const c of ['sudo nmap --script ssh-brute 192.168.56.20', 'sudo nmap --script vuln gw', 'sudo nmap --script "intrusive" gw', 'sudo nmap --script all gw']) {
      expect(rodar(c)).toContain('ficam fora do laboratório');
    }
  });
  test('"default and safe" funciona', () => expect(rodar('sudo nmap --script "default and safe" gw')).toContain('dns-nsid'));
  test('script desconhecido', () => expect(rodar('sudo nmap --script foo gw')).toContain("'foo' did not match a category"));
  test('-A inclui scripts padrão', () => expect(rodar('sudo nmap -A 192.168.56.20')).toContain('|_http-title: Intranet'));
});

describe('missões do encontro 5 batem com a saída', () => {
  const { missoes } = conjuntoMissoesSchema.parse(missoesJson);
  const casos: Record<string, [string, string]> = {
    'titulo-srv-lab': ['|_http-title: Intranet - Clinica Patas & Cia', 'Intranet - Clinica Patas & Cia'],
    'funcao-impressora': ['Impressora da recepcao', 'impressora'],
    'categoria-brute': ['Categories: brute intrusive', 'brute'],
    'versao-dns': ['bind.version: 9.18.28', '9.18.28'],
    'ssh-abertos': ['22/tcp open', '2'],
    'certificado-gw': ['Not valid after:  2035', '2035'],
  };
  test.each(missoes.map((m) => [m.id, m] as const))('%s', (id, m) => {
    const [trecho, resposta] = casos[id]!;
    expect(m.comandosSugeridos.map((c) => rodar(c)).join('\n')).toContain(trecho);
    expect(respostaCorreta(m.resposta, resposta)).toBe(true);
  });
  test('exatamente 2 hosts com a 22 aberta', () => {
    expect(rodar('sudo nmap -p 22 192.168.56.0/24').match(/22\/tcp\s+open/g)?.length).toBe(2);
  });
});
