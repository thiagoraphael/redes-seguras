/**
 * nmap simulado. Os resultados vêm dos dados da rede (hosts[].servicos, demaisPortas, so...).
 * Suporta: -sn, varredura padrão (1000 portas TCP), -sV, -O, -A, -Pn, -p, -F, -n, --open.
 * Aceita e ignora: -sS, -sT, -v, -T0..-T5.
 */
import type { Comando, Contexto } from '../tipos';
import { falha, ok } from '../tipos';
import { ehIpv4, numeroParaIp, parseCidr } from '@/lib/ip';
import { caminhoAte, ehLocal, hostPorIp, nomeReverso, resolver, rotaPara } from '../rede';
import type { HostRede } from '@/schemas';
import { ErroNse, formatarScript, PROIBIDAS, selecionar, type ScriptNse } from './nse';

const VERSAO = '7.94SVN';

/** Nomes do arquivo nmap-services (sem -sV o nmap só "chuta" pelo número). */
const NMAP_SERVICOS: Record<number, string> = {
  21: 'ftp', 22: 'ssh', 23: 'telnet', 25: 'smtp', 53: 'domain', 80: 'http', 110: 'pop3', 135: 'msrpc', 139: 'netbios-ssn',
  143: 'imap', 443: 'https', 445: 'microsoft-ds', 515: 'printer', 554: 'rtsp', 631: 'ipp', 3306: 'mysql', 3389: 'ms-wbt-server',
  5432: 'postgresql', 8080: 'http-proxy', 8443: 'https-alt', 9100: 'jetdirect',
};
const nomeNmap = (p: number) => NMAP_SERVICOS[p] ?? 'unknown';

const OUI: Record<string, string> = {
  '52:54:00': 'QEMU virtual NIC',
  '08:00:27': 'Oracle VirtualBox virtual NIC',
};

const USO = `Nmap ${VERSAO} ( https://nmap.org )
Usage: nmap [Scan Type(s)] [Options] {target specification}
  -sn: Ping Scan - disable port scan
  -Pn: Treat all hosts as online -- skip host discovery
  -p <port ranges>: Only scan specified ports
  -F: Fast mode - Scan fewer ports than the default scan
  -sV: Probe open ports to determine service/version info
  -O: Enable OS detection
  -A: Enable OS detection and version detection
  -sC: equivalent to --script=default
  --script=<Lua scripts>: comma separated list of scripts or script-categories
  --script-help=<Lua scripts>: Show help about scripts
  -n: Never do DNS resolution
  --open: Only show open ports
(simulador: só a rede fictícia do lab responde)`;

interface Porta {
  porta: number;
  estado: 'open' | 'closed' | 'filtered';
  nome: string;
  produto?: string;
  scripts?: { id: string; saida: string[] }[];
}

interface Alvo {
  ip: string;
  host?: HostRede;
  local: boolean;
}

function dataNmap(d: Date): string {
  const p = (x: number) => String(x).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const tz = `${off >= 0 ? '+' : '-'}${p(Math.floor(Math.abs(off) / 60))}`;
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())} ${tz}`;
}

function expandirAlvo(texto: string, ctx: Contexto): string[] | { erro: string } {
  if (texto.includes('/')) {
    const c = parseCidr(texto);
    if (!c) return { erro: `Failed to resolve "${texto}".` };
    if (c.prefixo < 16) return { erro: '(simulador: use faixas de /16 para baixo, como 192.168.56.0/24)' };
    const total = 2 ** (32 - c.prefixo);
    return Array.from({ length: total }, (_, i) => numeroParaIp((c.rede + i) >>> 0));
  }
  const faixa = /^(\d+\.\d+\.\d+\.)(\d+)-(\d+)$/.exec(texto);
  if (faixa) {
    const [, base, ini, fim] = faixa;
    const a = Number(ini);
    const b = Number(fim);
    if (a > b || b > 255) return { erro: `Failed to resolve "${texto}".` };
    return Array.from({ length: b - a + 1 }, (_, i) => `${base}${a + i}`);
  }
  if (ehIpv4(texto)) return [texto];
  const r = resolver(ctx.rede, texto);
  if (!r) return { erro: `Failed to resolve "${texto}".` };
  return [r.ip];
}

function lerPortas(spec: string): number[] | null {
  if (spec === '-') return Array.from({ length: 65535 }, (_, i) => i + 1);
  const out = new Set<number>();
  for (const parte of spec.split(',')) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(parte.trim());
    if (!m) return null;
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    if (a < 1 || b > 65535 || a > b) return null;
    for (let p = a; p <= b; p++) out.add(p);
  }
  return [...out].sort((x, y) => x - y);
}

/** Portas TCP que o alvo expõe, olhando de fora. */
function portasDo(alvo: Alvo, ctx: Contexto): { lista: Porta[]; demais: 'closed' | 'filtered' } {
  if (alvo.local) {
    const lista: Porta[] = [];
    for (const s of ctx.rede.local.sockets) {
      if (s.proto !== 'tcp' || s.estado !== 'LISTEN') continue;
      const host = s.local.slice(0, s.local.lastIndexOf(':')).replace(/%.*$/, '');
      const porta = Number(s.local.slice(s.local.lastIndexOf(':') + 1));
      const todas = ['0.0.0.0', '*', '[::]'].includes(host);
      const alcança = todas || host === alvo.ip || (alvo.ip.startsWith('127.') && host.startsWith('127.'));
      if (alcança && !lista.some((p) => p.porta === porta)) {
        lista.push({ porta, estado: 'open', nome: nomeNmap(porta), produto: undefined });
      }
    }
    return { lista: lista.sort((a, b) => a.porta - b.porta), demais: 'closed' };
  }
  const h = alvo.host!;
  return {
    lista: h.servicos
      .filter((s) => s.proto === 'tcp')
      .map((s) => ({ porta: s.porta, estado: s.estado, nome: s.nome, produto: s.produto, scripts: s.scripts }))
      .sort((a, b) => a.porta - b.porta),
    demais: h.demaisPortas,
  };
}

function tabela(linhas: string[][]): string[] {
  const larg = linhas[0]!.map((_, c) => Math.max(...linhas.map((l) => (l[c] ?? '').length)));
  return linhas.map((l) =>
    l
      .map((cel, c) => (c === l.length - 1 ? cel : cel.padEnd(larg[c]! + 1)))
      .join('')
      .trimEnd(),
  );
}

export const nmap: Comando = (args, ctx) => {
  let sn = false;
  let sV = false;
  let osDet = false;
  let pn = false;
  let semDns = false;
  let soAbertas = false;
  let rapido = false;
  let portasPedidas: number[] | null = null;
  let exprScripts: string | null = null;
  let ajudaScripts: string | null = null;
  const alvosTexto: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '-sn' || a === '-sP') sn = true;
    else if (a === '-sV') sV = true;
    else if (a === '-O') osDet = true;
    else if (a === '-A') {
      sV = true;
      osDet = true;
      exprScripts = exprScripts ? `${exprScripts},default` : 'default';
    } else if (a === '-sC') exprScripts = exprScripts ? `${exprScripts},default` : 'default';
    else if (a === '--script' || a.startsWith('--script=')) {
      const v = a === '--script' ? args[++i] : a.slice('--script='.length);
      if (!v) return falha('nmap: option \'--script\' requires an argument\nSee the output of nmap -h for a summary of options.', 255);
      exprScripts = exprScripts ? `${exprScripts},${v}` : v;
    } else if (a === '--script-help' || a.startsWith('--script-help=')) {
      const v = a === '--script-help' ? args[++i] : a.slice('--script-help='.length);
      if (!v) return falha('nmap: option \'--script-help\' requires an argument\nSee the output of nmap -h for a summary of options.', 255);
      ajudaScripts = v;
    } else if (a === '-Pn' || a === '-P0') pn = true;
    else if (a === '-n') semDns = true;
    else if (a === '--open') soAbertas = true;
    else if (a === '-F') rapido = true;
    else if (a === '-p' || a.startsWith('-p')) {
      const spec = a === '-p' ? args[++i] : a.slice(2);
      const lista = spec ? lerPortas(spec) : null;
      if (!lista) return falha(`Error #487: Your port specifications are illegal.  Example of proper form: "-100,200-1024,T:3000-4000,U:60000-"\nQUITTING!`, 1);
      portasPedidas = lista;
    } else if (['-sS', '-sT', '-v', '-vv', '-R', '--reason'].includes(a) || /^-T[0-5]$/.test(a)) {
      /* aceitos e ignorados */
    } else if (a === '-h' || a === '--help') return ok(USO);
    else if (a.startsWith('-o')) return falha('(simulador: salvar resultado em arquivo não está disponível aqui.)', 1);
    else if (a.startsWith('--')) return falha(`nmap: unrecognized option '${a}'\nSee the output of nmap -h for a summary of options.`, 255);
    else if (a.startsWith('-')) return falha(`nmap: invalid option -- '${a.slice(1)}'\nSee the output of nmap -h for a summary of options.`, 255);
    else alvosTexto.push(a);
  }

  if (ajudaScripts) {
    let lista: ScriptNse[];
    try {
      lista = selecionar(ajudaScripts);
    } catch (e) {
      return falha(erroNse(e, ajudaScripts), 1);
    }
    const out = [`Starting Nmap ${VERSAO} ( https://nmap.org ) at ${dataNmap(ctx.agora())}`];
    for (const sc of lista) {
      out.push('', sc.id, `Categories: ${[...sc.categorias].sort().join(' ')}`, `https://nmap.org/nsedoc/scripts/${sc.id}.html`, `  ${sc.descricao}`);
    }
    return ok(out);
  }

  let scripts: ScriptNse[] = [];
  if (exprScripts) {
    try {
      scripts = selecionar(exprScripts);
    } catch (e) {
      return falha(erroNse(e, exprScripts), 1);
    }
    const perigosos = scripts.filter((sc) => sc.categorias.some((c) => PROIBIDAS.includes(c)));
    if (perigosos.length) {
      const cats = [...new Set(perigosos.flatMap((sc) => sc.categorias.filter((c) => PROIBIDAS.includes(c))))].sort();
      return falha(
        `(simulador: ${perigosos.map((sc) => sc.id).join(', ')} ${perigosos.length === 1 ? 'está' : 'estão'} na${cats.length === 1 ? ' categoria' : 's categorias'} ${cats.join(', ')}. ` +
          'Scripts assim podem derrubar serviços, testar senhas ou parecer ataque, e ficam fora do laboratório. ' +
          'No mundo real, só com autorização por escrito. Use --script-help para ler antes de rodar.)',
        1,
      );
    }
  }

  if (osDet && !ctx.root) return falha('TCP/IP fingerprinting (for OS scan) requires root privileges.\nQUITTING!', 1);

  const out: string[] = [`Starting Nmap ${VERSAO} ( https://nmap.org ) at ${dataNmap(ctx.agora())}`];
  if (!alvosTexto.length) {
    out.push('WARNING: No targets were specified, so 0 hosts scanned.', 'Nmap done: 0 IP addresses (0 hosts up) scanned in 0.04 seconds');
    return ok(out);
  }

  const ips: string[] = [];
  for (const t of alvosTexto) {
    const r = expandirAlvo(t, ctx);
    if ('erro' in r) out.push(r.erro);
    else ips.push(...r);
  }
  if (!ips.length) {
    out.push('WARNING: No targets were specified, so 0 hosts scanned.', 'Nmap done: 0 IP addresses (0 hosts up) scanned in 0.03 seconds');
    return falha(out, 1);
  }

  const alvos: Alvo[] = ips.map((ip) => ({ ip, host: hostPorIp(ctx.rede, ip), local: ehLocal(ctx.rede, ip) }));
  const responde = (a: Alvo) => a.local || (!!a.host && a.host.respondePing && !!rotaPara(ctx.rede, a.ip));
  const existe = (a: Alvo) => a.local || (!!a.host && !!rotaPara(ctx.rede, a.ip));
  const ativos = alvos.filter((a) => (pn ? existe(a) : responde(a)));

  const nome = (ip: string) => {
    if (semDns) return ip;
    const n = nomeReverso(ctx.rede, ip);
    return n ? `${n} (${ip})` : ip;
  };
  const latencia = (a: Alvo) => {
    if (a.local) return 'Host is up.';
    if (!a.host?.respondePing) return 'Host is up.';
    const [min, max] = a.host.latenciaMs;
    const ms = min + (max - min) * ctx.rng() * 0.5;
    return `Host is up (${(ms / 1000).toPrecision(2)}s latency).`;
  };
  const linhaMac = (a: Alvo): string | null => {
    if (!ctx.root || a.local || !a.host?.mac) return null;
    const rota = rotaPara(ctx.rede, a.ip);
    if (!rota || rota.via) return null;
    const mac = a.host.mac.toUpperCase();
    const fab = a.host.fabricante ?? OUI[a.host.mac.slice(0, 8).toLowerCase()] ?? 'Unknown';
    return `MAC Address: ${mac} (${fab})`;
  };

  let segundos = 0;
  if (sn) {
    for (const a of ativos) {
      out.push(`Nmap scan report for ${nome(a.ip)}`, latencia(a));
      const mac = linhaMac(a);
      if (mac) out.push(mac);
    }
    segundos = ips.length > 1 ? 1.9 + ctx.rng() * 0.5 : 0.1 + ctx.rng() * 0.2;
  } else {
    const nPortas = portasPedidas ? portasPedidas.length : rapido ? 100 : 1000;
    for (const a of ativos) {
      const { lista, demais } = portasDo(a, ctx);
      let visiveis: Porta[];
      let ocultas: number;
      if (portasPedidas) {
        const todas = portasPedidas.map(
          (p) => lista.find((x) => x.porta === p) ?? { porta: p, estado: demais, nome: nomeNmap(p) },
        );
        const noPadrao = todas.filter((p) => p.estado === demais);
        if (noPadrao.length > 25) {
          visiveis = todas.filter((p) => p.estado !== demais);
          ocultas = noPadrao.length;
        } else {
          visiveis = todas;
          ocultas = 0;
        }
      } else {
        visiveis = lista.filter((p) => p.estado !== demais);
        ocultas = nPortas - visiveis.length;
      }
      if (soAbertas) visiveis = visiveis.filter((p) => p.estado === 'open');

      out.push(`Nmap scan report for ${nome(a.ip)}`, latencia(a));
      const motivo = demais === 'filtered' ? 'no-response' : ctx.root ? 'reset' : 'conn-refused';
      if (!visiveis.length) {
        out.push(`All ${nPortas} scanned ports on ${nome(a.ip)} are in ignored states.`);
        out.push(`Not shown: ${nPortas} ${demais} tcp ports (${motivo})`);
      } else {
        if (ocultas > 0) out.push(`Not shown: ${ocultas} ${demais} tcp ports (${motivo})`);
        const cab = sV ? ['PORT', 'STATE', 'SERVICE', 'VERSION'] : ['PORT', 'STATE', 'SERVICE'];
        const linhas = visiveis.map((p) => {
          const servico = sV && p.estado === 'open' ? p.nome : nomeNmap(p.porta);
          const base = [`${p.porta}/tcp`, p.estado, servico];
          return sV ? [...base, p.estado === 'open' ? (p.produto ?? '') : ''] : base;
        });
        const alinhadas = tabela([cab, ...linhas]);
        out.push(alinhadas[0]!);
        visiveis.forEach((p, k) => {
          out.push(alinhadas[k + 1]!);
          if (p.estado !== 'open') return;
          for (const sc of scripts) {
            const dado = p.scripts?.find((x) => x.id === sc.id);
            if (dado) out.push(...formatarScript(sc.id, dado.saida));
          }
        });
      }
      const mac = linhaMac(a);
      if (mac) out.push(mac);
      if (sV && !a.local && a.host?.infoServico && visiveis.length) out.push(`Service Info: ${a.host.infoServico}`);
      if (osDet) {
        const so = a.local ? undefined : a.host?.so;
        if (so) {
          out.push(`Device type: ${so.tipo}`, `Running: ${so.running}`);
          if (so.cpe) out.push(`OS CPE: ${so.cpe}`);
          out.push(`OS details: ${so.detalhes}`);
        } else if (!visiveis.some((p) => p.estado === 'open')) {
          out.push('Too many fingerprints match this host to give specific OS details');
        } else {
          out.push('No exact OS matches for host (test conditions non-ideal).');
        }
        const saltos = a.local ? 0 : caminhoAte(ctx.rede, a.ip).length;
        out.push(`Network Distance: ${saltos} hop${saltos === 1 ? '' : 's'}`);
      }
      out.push('');
      const filtrado = demais === 'filtered' && !portasPedidas;
      segundos += (filtrado ? 20 : 0.15) + ctx.rng() * 0.3 + (sV ? 6 + ctx.rng() * 5 : 0) + (osDet ? 1.5 : 0) + (scripts.length ? 2 + ctx.rng() * 3 : 0);
    }
    if (out[out.length - 1] === '') out.pop();
    if (ativos.length && osDet) out.push('', 'OS detection performed. Please report any incorrect results at https://nmap.org/submit/ .');
    else if (ativos.length && sV) out.push('', 'Service detection performed. Please report any incorrect results at https://nmap.org/submit/ .');
    if (!ativos.length) segundos = 3.0 + ctx.rng() * 0.1;
  }

  if (ips.length === 1 && !ativos.length) {
    out.push('Note: Host seems down. If it is really up, but blocking our ping probes, try -Pn');
  }
  const nIps = ips.length;
  const nUp = ativos.length;
  out.push(
    `Nmap done: ${nIps} IP address${nIps === 1 ? '' : 'es'} (${nUp} host${nUp === 1 ? '' : 's'} up) scanned in ${segundos.toFixed(2)} seconds`,
  );
  return ok(out);
};

function erroNse(e: unknown, expr: string): string[] {
  const nome = e instanceof ErroNse ? e.message : expr;
  return [
    'NSE: failed to initialize the script engine:',
    `/usr/share/nmap/nse_main.lua:829: '${nome}' did not match a category, filename, or directory`,
    'QUITTING!',
    '',
    '(simulador: confira o nome do script. Exemplos: http-title, ssh-hostkey, default, "default and safe".)',
  ];
}
