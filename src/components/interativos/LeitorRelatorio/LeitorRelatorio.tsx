import { useId, useMemo, useRef, useState } from 'react';
import type { Achado, Relatorio } from '@/schemas';
import { faixa, lerVetor, SIGNIFICADO, type Vetor } from '@/lib/cvss';
import PainelMissoes from '../comum/PainelMissoes';
import '../comum/comum.css';
import './LeitorRelatorio.css';

interface Props {
  relatorio: Relatorio;
  idAtividade: string;
}

const ORDEM_FAIXAS = ['Critical', 'High', 'Medium', 'Low', 'Log'] as const;

/**
 * Relatório de scanner de vulnerabilidades no estilo do OpenVAS: tabela ordenada por severidade,
 * filtro de QoD (padrão 70%), filtro por host e detalhe de cada achado com o vetor CVSS traduzido.
 */
export default function LeitorRelatorio({ relatorio, idAtividade }: Props) {
  const id = useId();
  const [mostrarBaixoQod, setMostrarBaixoQod] = useState(false);
  const [host, setHost] = useState('');
  const [aberto, setAberto] = useState<string | null>(null);
  const detalheRef = useRef<HTMLHeadingElement>(null);

  const hosts = useMemo(() => [...new Set(relatorio.achados.map((a) => a.host))], [relatorio]);
  const ordenados = useMemo(
    () => [...relatorio.achados].sort((a, b) => b.severidade - a.severidade || b.qod - a.qod),
    [relatorio],
  );
  const visiveis = ordenados.filter((a) => (mostrarBaixoQod || a.qod >= relatorio.qodMinimo) && (!host || a.host === host));
  const escondidos = ordenados.filter((a) => a.qod < relatorio.qodMinimo && (!host || a.host === host)).length;
  const contagem = ORDEM_FAIXAS.map((f) => [f, visiveis.filter((a) => faixa(a.severidade) === f).length] as const);
  const selecionado = visiveis.find((a) => a.id === aberto) ?? null;

  function abrir(a: Achado) {
    setAberto(a.id);
    requestAnimationFrame(() => detalheRef.current?.focus());
  }

  return (
    <div className="relatorio">
      <dl className="rel-cab">
        <div>
          <dt>Ferramenta</dt>
          <dd>{relatorio.ferramenta}</dd>
        </div>
        <div>
          <dt>Data</dt>
          <dd>{relatorio.data}</dd>
        </div>
        <div>
          <dt>Alvos</dt>
          <dd>{relatorio.alvos.join(', ')}</dd>
        </div>
      </dl>

      <div className="rel-filtros">
        <label className="rel-check">
          <input type="checkbox" checked={mostrarBaixoQod} onChange={(e) => setMostrarBaixoQod(e.target.checked)} />
          Mostrar achados com QoD abaixo de {relatorio.qodMinimo}%
        </label>
        <label className="rel-host" htmlFor={`${id}-host`}>
          Host
          <select id={`${id}-host`} className="campo" value={host} onChange={(e) => setHost(e.target.value)}>
            <option value="">Todos</option>
            {hosts.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </select>
        </label>
      </div>

      <p className="rel-resumo" aria-live="polite">
        {visiveis.length} {visiveis.length === 1 ? 'achado' : 'achados'}:{' '}
        {contagem
          .filter(([, n]) => n > 0)
          .map(([f, n]) => `${n} ${f}`)
          .join(', ')}
        .
        {!mostrarBaixoQod && escondidos > 0 && (
          <> {escondidos === 1 ? '1 achado escondido' : `${escondidos} achados escondidos`} pelo filtro de QoD.</>
        )}
      </p>

      <div className="rel-tabela-wrap" tabIndex={0} role="region" aria-label="Tabela de achados">
        <table className="rel-tabela">
          <thead>
            <tr>
              <th scope="col">Severidade</th>
              <th scope="col">QoD</th>
              <th scope="col">Host</th>
              <th scope="col">Porta</th>
              <th scope="col">Achado</th>
            </tr>
          </thead>
          <tbody>
            {visiveis.map((a) => (
              <tr key={a.id} className={a.id === aberto ? 'rel-linha-aberta' : undefined}>
                <td>
                  <Selo nota={a.severidade} />
                </td>
                <td className="rel-num">{a.qod}%</td>
                <td>
                  {a.host}
                  <span className="rel-ip">{a.ip}</span>
                </td>
                <td className="rel-mono">{a.porta}</td>
                <td>
                  <button type="button" className="rel-abrir" aria-expanded={a.id === aberto} aria-controls={`${id}-det`} onClick={() => abrir(a)}>
                    {a.titulo}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section id={`${id}-det`} className="rel-detalhe" aria-label="Detalhe do achado">
        {selecionado ? (
          <Detalhe achado={selecionado} tituloRef={detalheRef} onFechar={() => setAberto(null)} />
        ) : (
          <p className="rel-vazio">Clique num achado da tabela para ver o detalhe.</p>
        )}
      </section>

      {relatorio.missoes.length > 0 && <PainelMissoes missoes={relatorio.missoes} idAtividade={idAtividade} />}
    </div>
  );
}

function Selo({ nota }: { nota: number }) {
  const f = faixa(nota);
  return (
    <span className={`rel-selo rel-selo-${f.toLowerCase()}`}>
      <strong>{nota.toFixed(1)}</strong> {f}
    </span>
  );
}

function Detalhe({ achado: a, tituloRef, onFechar }: { achado: Achado; tituloRef: React.RefObject<HTMLHeadingElement | null>; onFechar: () => void }) {
  const vetor = a.vetor ? lerVetor(a.vetor) : null;
  return (
    <>
      <div className="rel-det-topo">
        <h3 ref={tituloRef} tabIndex={-1}>
          {a.titulo}
        </h3>
        <button type="button" className="btn btn-sutil btn-pequeno" onClick={onFechar}>
          Fechar
        </button>
      </div>
      <dl className="rel-campos">
        <div>
          <dt>Host</dt>
          <dd>
            {a.ip} ({a.host}), porta <span className="rel-mono">{a.porta}</span>
          </dd>
        </div>
        <div>
          <dt>CVE</dt>
          <dd className={a.cve.length ? 'rel-mono' : undefined}>{a.cve.length ? a.cve.join(', ') : 'nenhuma (problema de configuração)'}</dd>
        </div>
        <div>
          <dt>Severidade</dt>
          <dd>
            <Selo nota={a.severidade} />
          </dd>
        </div>
        <div>
          <dt>QoD</dt>
          <dd>
            {a.qod}%{a.tipoQod && <span className="rel-mono"> ({a.tipoQod})</span>}
          </dd>
        </div>
      </dl>
      <h4>Resumo</h4>
      <p>{a.resumo}</p>
      <h4>Como foi detectado</h4>
      <p>{a.deteccao}</p>
      {vetor && <TabelaVetor texto={a.vetor!} vetor={vetor} />}
      <h4>Solução</h4>
      <p>{a.solucao}</p>
      {a.observacao && (
        <div className="rel-obs">
          <h4>Observação do professor</h4>
          <p>{a.observacao}</p>
        </div>
      )}
    </>
  );
}

function TabelaVetor({ texto, vetor }: { texto: string; vetor: Vetor }) {
  return (
    <>
      <h4>Vetor CVSS</h4>
      <p className="rel-mono rel-vetor">{texto}</p>
      <table className="rel-tabela rel-tabela-vetor">
        <tbody>
          {(Object.keys(SIGNIFICADO) as (keyof Vetor)[]).map((k) => (
            <tr key={k}>
              <th scope="row" className="rel-mono">
                {k}:{vetor[k]}
              </th>
              <td>{SIGNIFICADO[k].nome}</td>
              <td>{SIGNIFICADO[k].valores[vetor[k]]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
