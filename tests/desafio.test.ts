import { describe, expect, test } from 'vitest';
import { redeSchema } from '@/schemas';
import { executar } from '@/components/interativos/Terminal/motor';
import json from '../src/content/dados/redes/lab-desafio-07.json';

const rede = redeSchema.parse(json);
const ctx = { rede, historico: [], rng: () => 0.5, agora: () => new Date('2026-12-14T13:40:00-03:00'), root: false };
const rodar = (c: string) => executar(c, ctx).linhas.join('\n');

describe('desafio prático, encontro 7', () => {
  test('sem missões', () => expect(rede.missoes).toEqual([]));
  test('-sn não acha o pc-recepcao, -Pn acha', () => {
    const sn = rodar('sudo nmap -sn 192.168.70.0/24');
    expect(sn).toContain('(6 hosts up)');
    expect(sn).not.toContain('192.168.70.101');
    expect(rodar('sudo nmap -Pn 192.168.70.101')).toContain('3389/tcp open  ms-wbt-server');
  });
  test('-sC mostra o rdp-ntlm-info', () => {
    const s = rodar('sudo nmap -Pn -sC -p 3389 192.168.70.101');
    expect(s).toContain('| rdp-ntlm-info:');
    expect(s).toContain('Target_Name: PC-RECEPCAO');
  });
  test('portal é CNAME do srv-web', () => expect(rodar('dig portal.escritorio.home.arpa')).toContain('srv-web.escritorio.home.arpa'));
});

test('portas 135 e 554 com nome do nmap-services', () => {
  expect(rodar('nmap 192.168.70.50')).toContain('554/tcp open  rtsp');
  expect(rodar('sudo nmap -Pn 192.168.70.101')).toContain('135/tcp  open  msrpc');
});
