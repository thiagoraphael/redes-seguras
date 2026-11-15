import { describe, expect, test } from 'vitest';
import { redeSchema } from '@/schemas';
import { executar } from '@/components/interativos/Terminal/motor';
import { respostaCorreta } from '@/components/interativos/comum/respostas';
import json from '../src/content/dados/redes/lab-encontro-04.json';

const rede = redeSchema.parse(json);
const ctx = { rede, historico: [], rng: () => 0.5, agora: () => new Date('2026-11-16T14:02:00-03:00'), root: false };
const rodar = (c: string) => executar(c, ctx).linhas.join('\n');

describe('nmap simulado, encontro 4', () => {
  test('-sn acha 5 hosts', () => expect(rodar('sudo nmap -sn 192.168.56.0/24')).toContain('256 IP addresses (5 hosts up)'));
  test('MAC só com sudo', () => {
    expect(rodar('sudo nmap -sn 192.168.56.0/24')).toContain('MAC Address: 52:54:00:12:35:01 (QEMU virtual NIC)');
    expect(rodar('nmap -sn 192.168.56.0/24')).not.toContain('MAC Address');
  });
  test('varredura padrão do srv-lab', () => {
    const s = rodar('sudo nmap 192.168.56.20');
    expect(s).toContain('Not shown: 998 closed tcp ports (reset)');
    expect(s).toContain('8080/tcp open  http-proxy');
    expect(s).not.toContain('5432');
  });
  test('-sV mostra versão', () => expect(rodar('sudo nmap -sV 192.168.56.20')).toContain('8080/tcp open  http    nginx 1.24.0 (Ubuntu)'));
  test('gateway filtrado', () => {
    const s = rodar('sudo nmap 192.168.56.1');
    expect(s).toContain('Not shown: 996 filtered tcp ports (no-response)');
    expect(s).toContain('22/tcp  closed ssh');
  });
  test('host down e -Pn', () => {
    expect(rodar('sudo nmap 10.0.0.15')).toContain('Host seems down');
    expect(rodar('sudo nmap -Pn 10.0.0.15')).toContain('Not shown: 1000 filtered tcp ports (no-response)');
  });
  test('-O exige root', () => {
    expect(rodar('nmap -O 192.168.56.20')).toContain('requires root privileges');
    expect(rodar('sudo nmap -O 192.168.56.20')).toContain('OS details: Linux 4.15 - 5.19');
  });
  test('-p lista as portas pedidas', () => expect(rodar('sudo nmap -p 22,3306 192.168.56.20')).toContain('3306/tcp closed mysql'));
});

describe('missões do encontro 4 batem com a saída', () => {
  const casos: Record<string, [string, string]> = {
    'hosts-ligados': ['5 hosts up', '5'],
    'porta-web': ['8080/tcp open', '8080'],
    'versao-nginx': ['nginx 1.24.0', '1.24.0'],
    'gw-abertas': ['443/tcp open', '3'],
    pn: ['try -Pn', '-Pn'],
    'so-srv-lab': ['Running: Linux', 'linux'],
  };
  test.each(rede.missoes.map((m) => [m.id, m] as const))('%s', (id, m) => {
    const [trecho, resposta] = casos[id]!;
    const saida = m.comandosSugeridos.map((c) => rodar(c)).join('\n');
    expect(saida).toContain(trecho);
    expect(respostaCorreta(m.resposta, resposta)).toBe(true);
  });
  test('gateway tem exatamente 3 portas open', () => {
    expect(rodar('sudo nmap 192.168.56.1').match(/\/tcp\s+open/g)?.length).toBe(3);
  });
});
