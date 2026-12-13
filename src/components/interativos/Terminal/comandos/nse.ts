/**
 * Catálogo dos scripts NSE que o simulador conhece. As categorias e descrições
 * seguem o NSEDoc (https://nmap.org/nsedoc/). A saída de cada script vem dos dados
 * da rede (hosts[].servicos[].scripts).
 */
export interface ScriptNse {
  id: string;
  categorias: string[];
  descricao: string;
}

export const SCRIPTS: ScriptNse[] = [
  { id: 'banner', categorias: ['discovery', 'safe'], descricao: 'A simple banner grabber which connects to an open TCP port and prints out anything sent by the listening service within five seconds.' },
  { id: 'dns-nsid', categorias: ['default', 'discovery', 'safe'], descricao: 'Retrieves information from a DNS nameserver by requesting its nameserver ID (nsid) and asking for its id.server and version.bind values.' },
  { id: 'http-enum', categorias: ['discovery', 'intrusive', 'vuln'], descricao: 'Enumerates directories used by popular web applications and servers.' },
  { id: 'http-methods', categorias: ['default', 'safe'], descricao: 'Finds out what options are supported by an HTTP server by sending an OPTIONS request.' },
  { id: 'http-server-header', categorias: ['version'], descricao: 'Uses the HTTP Server header for missing version info.' },
  { id: 'http-slowloris', categorias: ['dos', 'intrusive'], descricao: 'Tests a web server for vulnerability to the Slowloris DoS attack by actually launching a Slowloris attack.' },
  { id: 'http-title', categorias: ['default', 'discovery', 'safe'], descricao: 'Shows the title of the default page of a web server.' },
  { id: 'rdp-ntlm-info', categorias: ['default', 'discovery', 'safe'], descricao: 'This script enumerates information from remote RDP services with CredSSP (NLA) authentication enabled.' },
  { id: 'ssh-auth-methods', categorias: ['auth', 'intrusive'], descricao: 'Returns authentication methods that a SSH server supports.' },
  { id: 'ssh-brute', categorias: ['brute', 'intrusive'], descricao: 'Performs brute-force password guessing against ssh servers.' },
  { id: 'ssh-hostkey', categorias: ['default', 'discovery', 'safe'], descricao: 'Shows SSH hostkeys.' },
  { id: 'ssl-cert', categorias: ['default', 'discovery', 'safe'], descricao: 'Retrieves a server\'s SSL certificate.' },
  { id: 'vulners', categorias: ['external', 'safe', 'vuln'], descricao: 'For each available CPE the script prints out known vulns (links to the correspondent info) and correspondent CVSS scores.' },
];

export const CATEGORIAS = [
  'auth', 'broadcast', 'brute', 'default', 'discovery', 'dos', 'exploit', 'external',
  'fuzzer', 'intrusive', 'malware', 'safe', 'version', 'vuln',
];

/** Categorias que ficam fora do laboratório (slide 02 do encontro 5). */
export const PROIBIDAS = ['brute', 'dos', 'exploit', 'external', 'fuzzer', 'intrusive', 'vuln'];

export class ErroNse extends Error {}

/**
 * Seleciona scripts por nome, categoria, curinga (http-*), "all", listas com vírgula
 * e expressões com and, or, not e parênteses.
 */
export function selecionar(expr: string): ScriptNse[] {
  const partes = dividirVirgulas(expr);
  const ids = new Set<string>();
  for (const p of partes) for (const s of avaliar(p)) ids.add(s.id);
  return SCRIPTS.filter((s) => ids.has(s.id));
}

function dividirVirgulas(expr: string): string[] {
  const out: string[] = [];
  let nivel = 0;
  let atual = '';
  for (const c of expr) {
    if (c === '(') nivel++;
    if (c === ')') nivel--;
    if (c === ',' && nivel === 0) {
      out.push(atual);
      atual = '';
    } else atual += c;
  }
  out.push(atual);
  return out.map((x) => x.trim()).filter(Boolean);
}

function avaliar(expr: string): ScriptNse[] {
  const toks = expr.replace(/\(/g, ' ( ').replace(/\)/g, ' ) ').split(/\s+/).filter(Boolean);
  let pos = 0;
  const ver = () => toks[pos];
  const prox = () => toks[pos++];

  function termo(nome: string): (s: ScriptNse) => boolean {
    const n = nome.toLowerCase().replace(/\.nse$/, '');
    if (n === 'all') return () => true;
    if (CATEGORIAS.includes(n)) return (s) => s.categorias.includes(n);
    if (n.includes('*')) {
      const re = new RegExp(`^${n.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
      if (!SCRIPTS.some((s) => re.test(s.id))) throw new ErroNse(nome);
      return (s) => re.test(s.id);
    }
    if (!SCRIPTS.some((s) => s.id === n)) throw new ErroNse(nome);
    return (s) => s.id === n;
  }
  function fator(): (s: ScriptNse) => boolean {
    const t = prox();
    if (t === undefined) throw new ErroNse(expr);
    if (t === 'not') {
      const f = fator();
      return (s) => !f(s);
    }
    if (t === '(') {
      const e = ou();
      if (prox() !== ')') throw new ErroNse(expr);
      return e;
    }
    return termo(t);
  }
  function e(): (s: ScriptNse) => boolean {
    let esq = fator();
    while (ver() === 'and') {
      prox();
      const a = esq;
      const b = fator();
      esq = (s) => a(s) && b(s);
    }
    return esq;
  }
  function ou(): (s: ScriptNse) => boolean {
    let esq = e();
    while (ver() === 'or') {
      prox();
      const a = esq;
      const b = e();
      esq = (s) => a(s) || b(s);
    }
    return esq;
  }
  const pred = ou();
  if (pos < toks.length) throw new ErroNse(expr);
  return SCRIPTS.filter(pred);
}

/** Formata a saída de um script do jeito do nmap: | nas linhas e |_ na última. */
export function formatarScript(id: string, saida: string[]): string[] {
  if (saida.length === 1) return [`|_${id}: ${saida[0]}`];
  return saida.map((l, i) => {
    if (i === 0) return `| ${id}: ${l}`.trimEnd();
    if (i === saida.length - 1) return `|_${l}`;
    return `| ${l}`;
  });
}
