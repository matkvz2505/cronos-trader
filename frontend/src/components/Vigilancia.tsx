import { useEffect, useMemo, useState } from 'react';

import { api } from '../lib/api';
import { preco } from '../lib/formato';
import { useSinaisAoVivo } from '../lib/useSinaisAoVivo';
import type { Ativo, Varredura, CandidatoEntrada } from '../lib/tipos';

const ESTAGIOS: Record<string, { rotulo: string; cor: string; borda: string }> = {
  aprovado: { rotulo: 'virou entrada', cor: 'text-alta', borda: 'border-alta/45' },
  rr: { rotulo: 'R:R insuficiente', cor: 'text-aviso', borda: 'border-aviso/30' },
  mtf: { rotulo: 'contra o tempo maior', cor: 'text-aviso', borda: 'border-aviso/30' },
  score: { rotulo: 'confluência insuficiente', cor: 'text-texto-fraco', borda: 'border-borda' },
  vetado: { rotulo: 'vetado', cor: 'text-baixa', borda: 'border-baixa/30' },
};

const TEMPOS = ['5min', '15min', '30min', '60min'] as const;

/**
 * O funil visível — todo setup recente, em todos os tempos, e onde cada um morreu.
 *
 * É a tela que faltava. Em 13/08 o WDO teve 50 setups avaliados e 2 aprovados; a interface
 * mostrava os 2, e o operador olhava um dia de 24 pontos de range concluindo que o motor
 * estava cego. Ele não estava — recusou 48 por medição, vários por três centésimos de
 * score. **Recusa invisível é indistinguível de cegueira.**
 *
 * A ordenação é por `faltouScore`, não por score absoluto: o que interessa não é o setup
 * com a maior nota, é o que chegou mais perto de virar entrada sem virar.
 *
 * **Não é uma lista de entradas alternativas.** Um setup que morreu no corte foi medido e
 * recusado; apresentá-lo como oportunidade perdida convidaria o operador a operar
 * justamente o que a medição reprova. Por isso a coluna se chama "faltou" e o estágio diz
 * em qual camada morreu — a recusa foi uma decisão, não um descuido.
 */
// `PainelVigilancia` e não `Vigilancia`: o tipo `Vigilancia` já existe em `tipos.ts` e
// descreve UM padrão recusado dentro do raciocínio de um candle. Este componente mostra o
// funil inteiro, em todos os tempos. São conceitos diferentes, e dois conceitos com um
// nome só é exatamente o defeito que o ADX e a expectância bruta/líquida já custaram aqui.
export function PainelVigilancia({ ativo }: { ativo: Ativo }) {
  const [dados, setDados] = useState<Varredura | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [tempo, setTempo] = useState<string | 'todos'>('todos');
  const [soPerto, setSoPerto] = useState(false);
  const { ticks } = useSinaisAoVivo();

  // Varre quatro timeframes — é caro. Só na virada do candle, que é quando pode mudar.
  const gatilho = ticks[ativo]?.ts ?? '';

  useEffect(() => {
    let vivo = true;
    api
      .get<Varredura>(api.comFiltros('/mercado/vigilancia', { ativo }))
      .then((r) => vivo && (setDados(r), setErro(null)))
      .catch((e) => vivo && setErro(e instanceof Error ? e.message : 'motor não respondeu'));
    return () => {
      vivo = false;
    };
  }, [ativo, gatilho]);

  const lista = useMemo(() => {
    const todos = dados?.candidatos ?? [];
    return todos.filter(
      (c) =>
        (tempo === 'todos' || c.timeframe === tempo) &&
        (!soPerto || c.estagio === 'aprovado' || (c.faltouScore > 0 && c.faltouScore <= 0.05)),
    );
  }, [dados, tempo, soPerto]);

  if (erro) {
    return (
      <section className="cartao px-5 py-4">
        <h2 className="titulo-secao mb-1">Vigilância</h2>
        <p className="text-sm text-texto-fraco">{erro}</p>
      </section>
    );
  }

  if (!dados) {
    return (
      <section className="cartao px-5 py-4">
        <h2 className="titulo-secao mb-1">Vigilância</h2>
        <p className="text-sm text-texto-fraco">varrendo os quatro tempos gráficos…</p>
      </section>
    );
  }

  const porTempo = new Map<string, number>();
  for (const c of dados.candidatos) porTempo.set(c.timeframe, (porTempo.get(c.timeframe) ?? 0) + 1);

  return (
    <section className="cartao px-5 py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="titulo-secao mb-0">
          Vigilância{' '}
          <span className="text-xs font-normal text-texto-fraco">
            todo setup que apareceu, em todos os tempos, e onde cada um morreu
          </span>
        </h2>
        <span className="numerico text-xs text-texto-fraco">{dados.momento}</span>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Numero rotulo="avaliados" valor={String(dados.total)} />
        <Numero
          rotulo="viraram entrada"
          valor={String(dados.aprovados)}
          tom={dados.aprovados > 0 ? 'alta' : undefined}
        />
        <Numero
          rotulo="no fio"
          valor={String(dados.noFio)}
          nota="recusados por ≤ 0,05 de score"
          tom={dados.noFio > 0 ? 'aviso' : undefined}
        />
        <Numero
          rotulo="recusados"
          valor={String(dados.total - dados.aprovados)}
          nota="medidos e reprovados"
        />
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-borda pt-3">
        <div className="flex gap-0.5 rounded-lg border border-borda bg-fundo/60 p-0.5">
          <BotaoTempo id="todos" ativo={tempo} aoClicar={setTempo} n={dados.total}>
            todos
          </BotaoTempo>
          {TEMPOS.map((t) => (
            <BotaoTempo key={t} id={t} ativo={tempo} aoClicar={setTempo} n={porTempo.get(t) ?? 0}>
              {t}
            </BotaoTempo>
          ))}
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-sm text-texto-suave">
          <input
            type="checkbox"
            checked={soPerto}
            onChange={(e) => setSoPerto(e.target.checked)}
            className="accent-marca"
          />
          só o que chegou perto
        </label>

        <span className="numerico ml-auto text-xs text-texto-fraco">
          {lista.length} de {dados.total}
        </span>
      </div>

      {lista.length === 0 ? (
        <p className="mt-6 text-center text-sm text-texto-fraco">
          Nenhum setup nesse recorte. Solte um filtro acima.
        </p>
      ) : (
        <ol className="mt-3 space-y-1.5">
          {lista.map((c, i) => (
            <Linha key={`${c.timeframe}-${c.ts}-${c.padraoId}-${i}`} c={c} />
          ))}
        </ol>
      )}

      <p className="mt-4 border-t border-borda pt-3 text-[11px] leading-relaxed text-texto-fraco">
        <strong>Isto não é uma lista de entradas alternativas.</strong> Um setup que morreu
        no corte foi medido e recusado pelo motor — não é oportunidade perdida. A coluna diz
        <em> quanto faltou</em> e <em>em qual camada</em> justamente para deixar claro que a
        recusa foi uma decisão.
      </p>
    </section>
  );
}

function Linha({ c }: { c: CandidatoEntrada }) {
  const cfg = ESTAGIOS[c.estagio] ?? ESTAGIOS.score!;
  const alta = c.direcao === 'alta';
  const aprovado = c.estagio === 'aprovado';

  return (
    <li className={`rounded-lg border ${cfg.borda} px-3 py-2 ${aprovado ? 'bg-alta-fundo/15' : ''}`}>
      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <span className="numerico text-xs text-texto-fraco">{c.hora}</span>
        <span className="rounded bg-superficie-alta px-1.5 py-0.5 text-[10px] text-texto-suave">
          {c.timeframe}
        </span>
        <span className="text-sm text-texto">{c.padrao}</span>
        {c.direcao !== 'neutra' && (
          <span className={`text-[11px] font-semibold ${alta ? 'text-alta' : 'text-baixa'}`}>
            {alta ? '▲ compra' : '▼ venda'}
          </span>
        )}

        <span className={`ml-auto text-[11px] font-semibold ${cfg.cor}`}>{cfg.rotulo}</span>
      </div>

      <div className="numerico mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[11px] text-texto-fraco">
        <BarraScore score={c.score} corte={c.corte} />
        <span>
          score {c.score.toFixed(2)} · corte {c.corte.toFixed(2)}
        </span>
        {!aprovado && c.faltouScore > 0 && (
          <span className={c.faltouScore <= 0.05 ? 'text-aviso' : ''}>
            faltou {c.faltouScore.toFixed(2)}
          </span>
        )}
        {aprovado && c.entrada !== null && (
          <span className="text-alta">
            entrada {preco(c.entrada, c.ativo as Ativo)} · stop{' '}
            {preco(c.stop ?? 0, c.ativo as Ativo)} · alvo {preco(c.alvo ?? 0, c.ativo as Ativo)}
            {c.rr !== null && ` · R:R ${c.rr.toFixed(2)}`}
          </span>
        )}
        <span className="text-texto-fraco/80">tend. {c.tendencia}</span>
      </div>

      {!aprovado && <p className="mt-0.5 text-[11px] text-texto-fraco">{c.faltou}</p>}
    </li>
  );
}

/** O score contra o corte, desenhado. A linha vertical é o corte — não é decoração: ela
 * é o que transforma "0,42" num número legível sem consultar outro lugar da tela. */
function BarraScore({ score, corte }: { score: number; corte: number }) {
  const pct = Math.min(100, Math.max(0, score * 100));
  const marca = Math.min(100, Math.max(0, corte * 100));
  const passou = score >= corte;

  return (
    <span className="relative inline-block h-1.5 w-20 overflow-hidden rounded-full bg-superficie-alta align-middle">
      <span
        className={`absolute inset-y-0 left-0 ${passou ? 'bg-alta' : 'bg-neutro'}`}
        style={{ width: `${pct}%` }}
      />
      <span className="absolute inset-y-0 w-px bg-texto-suave" style={{ left: `${marca}%` }} />
    </span>
  );
}

function BotaoTempo({
  id,
  ativo,
  aoClicar,
  n,
  children,
}: {
  id: string;
  ativo: string;
  aoClicar: (v: string) => void;
  n: number;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={() => aoClicar(id)}
      className={`rounded-md px-2.5 py-1 text-xs transition-colors ${
        ativo === id ? 'bg-superficie-topo text-texto' : 'text-texto-suave hover:text-texto'
      }`}
    >
      {children}
      <span className="numerico ml-1 text-texto-fraco">{n}</span>
    </button>
  );
}

function Numero({
  rotulo,
  valor,
  nota,
  tom,
}: {
  rotulo: string;
  valor: string;
  nota?: string;
  tom?: 'alta' | 'aviso';
}) {
  return (
    <div>
      <p className="rotulo">{rotulo}</p>
      <p
        className={`numerico text-lg font-semibold ${
          tom === 'alta' ? 'text-alta' : tom === 'aviso' ? 'text-aviso' : ''
        }`}
      >
        {valor}
      </p>
      {nota && <p className="text-[11px] text-texto-fraco">{nota}</p>}
    </div>
  );
}
