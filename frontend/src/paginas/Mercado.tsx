import { lazy, Suspense, useEffect, useState } from 'react';

import { Alerta } from '../components/ui';
import { api } from '../lib/api';
import { horario, percentual, preco, variacaoPercentual } from '../lib/formato';
import type { Ativo, Candle, Pregao, TickMercado } from '../lib/tipos';
import { idadeDe, useRelogio } from '../lib/useRelogio';
import { useSinaisAoVivo } from '../lib/useSinaisAoVivo';
import { useVisivel } from '../lib/useVisivel';

/**
 * Mercado — o estado dos dois contratos e o fechamento do pregão.
 *
 * **O escopo aqui é fechado, e isso é deliberado.** A referência que inspirou esta tela
 * mostrava índices mundiais (S&P, DAX, Nikkei, ouro, petróleo). Este produto não tem essa
 * fonte: o coletor lê MetaTrader 5 numa corretora B3 e `instrumentos.resolver()` levanta
 * `ValueError` em qualquer coisa que não seja WIN ou WDO. Preencher a tela com índices
 * sem série por trás seria inventar dado de mercado num produto de decisão financeira —
 * o defeito mais caro que este código poderia ter.
 *
 * Então esta tela mostra o que existe, com profundidade, em vez de mostrar o mundo com
 * números falsos: os dois contratos que o motor opera, lado a lado, com a forma do dia em
 * três dimensões e o placar do pregão.
 */

/**
 * A cena 3D é carregada sob demanda pelo mesmo motivo da abertura: o three.js pesa ~900 kB
 * e não pode entrar no bundle que carrega antes da primeira tela. O Vite compartilha o
 * chunk entre esta cena e a `Cinematica`, então quem já viu a abertura não baixa de novo.
 */
const CenaDoDia = lazy(() =>
  import('../cena/CenaDoDia').then((modulo) => ({ default: modulo.CenaDoDia })),
);

const ATIVOS: Ativo[] = ['WDO', 'WIN'];
const NOME: Record<Ativo, string> = { WIN: 'Mini-índice', WDO: 'Mini-dólar' };

export function Mercado() {
  const [selecionado, setSelecionado] = useState<Ativo>('WDO');
  const { ticks } = useSinaisAoVivo();

  return (
    <div className="space-y-5">
      {/* Ver a nota em `Operacao.tsx`: título para leitor de tela e buscador, sem gastar
          altura de tela repetindo o que os cartões abaixo já dizem. */}
      <h1 className="sr-only">Mercado — WIN e WDO agora, a forma do dia e o fechamento do pregão</h1>

      <div className="grid gap-4 sm:grid-cols-2">
        {ATIVOS.map((ativo) => (
          <CartaoContrato
            key={ativo}
            ativo={ativo}
            tick={ticks[ativo]}
            selecionado={selecionado === ativo}
            aoSelecionar={() => setSelecionado(ativo)}
          />
        ))}
      </div>

      <FormaDoDia ativo={selecionado} gatilho={ticks[selecionado]?.ts ?? ''} />

      <PlacarDoPregao ativo={selecionado} />
    </div>
  );
}

/* ------------------------------------------------------------------ */

function CartaoContrato({
  ativo,
  tick,
  selecionado,
  aoSelecionar,
}: {
  ativo: Ativo;
  tick: TickMercado | undefined;
  selecionado: boolean;
  aoSelecionar: () => void;
}) {
  const agora = useRelogio();
  const variacao = tick?.variacaoDia ?? null;
  const subindo = (variacao ?? 0) >= 0;

  return (
    <button
      type="button"
      onClick={aoSelecionar}
      aria-pressed={selecionado}
      className={`cartao w-full px-5 py-4 text-left transition-colors ${
        selecionado ? 'cartao-destaque' : 'hover:border-borda-forte'
      }`}
    >
      <div className="flex items-baseline justify-between">
        <div>
          <p className="text-sm font-semibold text-texto">{ativo}</p>
          <p className="rotulo">{NOME[ativo]}</p>
        </div>
        {/* Idade e não horário: idade corre sozinha e denuncia dado velho, horário fica
            igual e engana. É a regra que o `useRelogio` documenta. */}
        <p className="rotulo">{tick?.ts ? idadeDe(tick.ts, agora) : 'sem dado'}</p>
      </div>

      <p className="numerico mt-3 text-2xl text-texto">{preco(tick?.preco, ativo)}</p>

      {variacao !== null ? (
        <p className={`numerico text-sm ${subindo ? 'text-alta' : 'text-baixa'}`}>
          {subindo ? '▲' : '▼'} {variacaoPercentual(variacao)} no dia
          <span className="text-texto-fraco"> · abertura {preco(tick?.aberturaDia, ativo)}</span>
        </p>
      ) : (
        <p className="text-sm text-texto-fraco">variação do dia indisponível</p>
      )}
    </button>
  );
}

/**
 * A forma do dia em 3D.
 *
 * O canvas só desenha quando está de fato sendo visto — `useVisivel` cobre tanto rolagem
 * quanto aba em segundo plano. Num terminal que fica aberto nove horas isso é a diferença
 * entre o ventilador ligado o dia todo ou não.
 */
function FormaDoDia({ ativo, gatilho }: { ativo: Ativo; gatilho: string }) {
  const [candles, setCandles] = useState<Candle[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [caixa, visivel] = useVisivel<HTMLDivElement>();

  useEffect(() => {
    let vivo = true;
    api
      // O endpoint devolve `{ candles: [...] }`, não o array na raiz. Tipar como array
      // compila — `r` vira `Candle[]` para o TypeScript — e quebra em silêncio no
      // navegador, com a cena recebendo um objeto e desenhando zero velas.
      .get<{ candles: Candle[] }>(
        api.comFiltros('/mercado/candles', { ativo, timeframe: 'M5', limite: 120 }),
      )
      .then((r) => {
        if (!vivo) return;
        setCandles(r.candles ?? []);
        setErro(null);
      })
      .catch((e) => vivo && setErro(e instanceof Error ? e.message : 'sem candles'));
    return () => {
      vivo = false;
    };
  }, [ativo, gatilho]);

  const primeiro = candles[0];
  const ultimo = candles[candles.length - 1];

  return (
    <section>
      <h2 className="titulo-secao">
        A forma do dia
        <span className="rotulo normal-case tracking-normal">
          {ativo} · últimos {candles.length} candles de 5min
          {primeiro && ultimo ? ` · ${horario(primeiro.ts)} → ${horario(ultimo.ts)}` : ''}
        </span>
      </h2>

      <div ref={caixa} className="cartao h-[340px] overflow-hidden p-0">
        {erro ? (
          <div className="flex h-full items-center justify-center">
            <p className="text-sm text-texto-fraco">{erro}</p>
          </div>
        ) : (
          <Suspense fallback={<div className="h-full bg-fundo" />}>
            <CenaDoDia candles={candles} ativo={ativo} pausado={!visivel} />
          </Suspense>
        )}
      </div>

      {/*
        A cena é contexto, não fonte de leitura. Dizer isso na tela é mais barato que
        alguém tentar ler preço numa perspectiva e errar — a regra 7 do CLAUDE.md existe
        justamente porque número fora de escala é defeito mesmo com o motor certo.
      */}
      <p className="mt-2 text-xs text-texto-fraco">
        Relevo da sessão, para ver onde o mercado acelerou e onde ficou parado. Não dá para ler
        preço numa perspectiva — os valores estão acima e no gráfico da tela de operação.
      </p>
    </section>
  );
}

/* ------------------------------------------------------------------ */

function PlacarDoPregao({ ativo }: { ativo: Ativo }) {
  const [pregao, setPregao] = useState<Pregao | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    api
      .get<Pregao>(api.comFiltros('/mercado/pregao', { ativo }))
      .then((r) => {
        if (!vivo) return;
        setPregao(r);
        setErro(null);
      })
      .catch((e) => vivo && setErro(e instanceof Error ? e.message : 'sem placar'));
    return () => {
      vivo = false;
    };
  }, [ativo]);

  if (erro) return <Alerta tom="aviso">{erro}</Alerta>;
  if (!pregao) return null;

  const { placar } = pregao;

  return (
    <section>
      <h2 className="titulo-secao">
        {pregao.aberto ? 'Pregão em curso' : 'Fechamento do pregão'}
        <span className="rotulo normal-case tracking-normal">
          {ativo} · {pregao.dia}
          {pregao.aberto ? ' · parcial, o dia ainda não fechou' : ''}
        </span>
      </h2>

      <div className="cartao grid grid-cols-2 gap-x-6 gap-y-4 px-5 py-4 sm:grid-cols-4">
        <Numero rotulo="emitidos" valor={String(placar.emitidos)} />
        <Numero rotulo="acionados" valor={String(placar.acionados)} />
        <Numero rotulo="no alvo" valor={String(placar.alvo)} tom="alta" />
        <Numero rotulo="no stop" valor={String(placar.stop)} tom="baixa" />
        <Numero
          rotulo="taxa de acerto"
          valor={placar.encerrados > 0 ? percentual(placar.taxaAcerto) : '—'}
          nota={placar.encerrados > 0 ? `${placar.encerrados} encerrados` : 'nada encerrado'}
        />
        <Numero rotulo="resultado" valor={`${placar.resultadoR.toFixed(2)}R`} />
        <Numero rotulo="abertos" valor={String(placar.abertos)} />
        <Numero rotulo="expirados" valor={String(placar.expirados)} />
      </div>

      {placar.encerrados > 0 && placar.encerrados < 30 && (
        <p className="mt-2 text-xs text-texto-fraco">
          {placar.encerrados} operações encerradas. Um dia não é amostra: abaixo de 30 a taxa acima
          descreve o que aconteceu, não o que tende a acontecer.
        </p>
      )}
    </section>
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
  tom?: 'alta' | 'baixa';
}) {
  const cor = tom === 'alta' ? 'text-alta' : tom === 'baixa' ? 'text-baixa' : 'text-texto';
  return (
    <div>
      <p className="rotulo">{rotulo}</p>
      <p className={`numerico text-lg ${cor}`}>{valor}</p>
      {nota && <p className="text-xs text-texto-fraco">{nota}</p>}
    </div>
  );
}
