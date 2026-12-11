import {
  ColorType,
  CrosshairMode,
  LineStyle,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type UTCTimestamp,
} from 'lightweight-charts';
import { useEffect, useMemo, useRef, useState } from 'react';

import { api } from '../lib/api';
import { paletaDoGrafico } from '../cena/cores';
import { preco } from '../lib/formato';
import type { Ativo, Candle, Sinal, TickMercado } from '../lib/tipos';

/**
 * Paleta do gráfico, lida do design system em vez de copiada.
 *
 * Era um objeto de hex escritos à mão, com a justificativa de que "o canvas não lê custom
 * properties" — verdade até a ponte de `cena/cores.ts` existir. Enquanto durou, um ajuste
 * no token de alta ou baixa chegava à interface inteira **menos** ao gráfico, que é onde a
 * cor de direção mais decide.
 *
 * Resolvida por chamada e não no topo do módulo: os tokens só existem depois de o CSS
 * aplicar, e um módulo avaliado antes disso leria a tabela de reserva para sempre.
 */
let paletaEmCache: ReturnType<typeof paletaDoGrafico> | null = null;

function cores(): ReturnType<typeof paletaDoGrafico> {
  // Preguiçosa e memoizada. Preguiçosa porque o `main.tsx` importa `./index.css` DEPOIS do
  // `App`, e em dev o Vite injeta o CSS por JS — um `const` no topo do módulo rodaria antes
  // de qualquer token existir e congelaria a tabela de reserva. Memoizada porque a
  // resolução mexe no DOM e o gráfico pede a paleta em vários pontos do desenho.
  paletaEmCache ??= paletaDoGrafico();
  return paletaEmCache;
}

const CANDLES = 180;

/**
 * O gráfico da operação acontecendo.
 *
 * Não é "um gráfico" — é a operação desenhada sobre o preço. Entrada, stop e alvo viram
 * linhas horizontais, e o candle andando entre elas é a informação inteira: dá para ver o
 * preço buscando o alvo ou voltando para o stop sem ler número nenhum.
 *
 * Vivia numa aba separada (`/grafico`), o que tornava impossível olhar preço e raciocínio
 * ao mesmo tempo — e esse "ao mesmo tempo" é o produto. Agora mora dentro da Sala.
 *
 * **O último candle é o em formação, e aqui isso é correto.** O motor não emite sinal dele
 * (ver `multitimeframe.somente_fechados` — em 10/08 um candle pela metade gerou uma venda e
 * uma compra no mesmo instante). Mas a tela existe para mostrar o que está acontecendo
 * agora, e o candle vivo é exatamente isso. As duas coisas convivem porque respondem
 * perguntas diferentes: uma decide, a outra observa.
 */
export function GraficoAoVivo({
  ativo,
  sinais,
  tick,
}: {
  ativo: Ativo;
  sinais: Sinal[];
  tick: TickMercado | undefined;
}) {
  const [candles, setCandles] = useState<Candle[]>([]);
  const [erro, setErro] = useState<string | null>(null);

  const container = useRef<HTMLDivElement>(null);
  const grafico = useRef<IChartApi | null>(null);
  const velas = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const barras = useRef<ISeriesApi<'Histogram'> | null>(null);
  const marcas = useRef<IPriceLine[]>([]);

  // Recarrega quando o candle vira. `tick.ts` é o único gatilho honesto: entre candles
  // nada mudou no histórico, e um `setInterval` só repetiria o mesmo pedido.
  useEffect(() => {
    let vivo = true;
    api
      .get<{ candles: Candle[] }>(
        api.comFiltros('/mercado/candles', { ativo, timeframe: 'M5', limite: CANDLES }),
      )
      .then((r) => vivo && (setCandles(r.candles), setErro(null)))
      .catch((e) => vivo && setErro(e instanceof Error ? e.message : 'falha ao ler candles'));
    return () => {
      vivo = false;
    };
  }, [ativo, tick?.ts]);

  useEffect(() => {
    if (!container.current) return;

    const chart = createChart(container.current, {
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: cores().texto,
        fontFamily: "'JetBrains Mono', ui-monospace, monospace",
        fontSize: 11,
      },
      grid: { vertLines: { color: cores().grade }, horzLines: { color: cores().grade } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: {
        borderColor: cores().borda,
        scaleMargins: { top: 0.08, bottom: 0.26 },
      },
      timeScale: { borderColor: cores().borda, timeVisible: true, secondsVisible: false },
      localization: { locale: 'pt-BR', priceFormatter: (v: number) => preco(v, ativo) },
      height: 420,
    });

    velas.current = chart.addCandlestickSeries({
      upColor: cores().alta,
      downColor: cores().baixa,
      borderUpColor: cores().alta,
      borderDownColor: cores().baixa,
      wickUpColor: cores().alta,
      wickDownColor: cores().baixa,
    });

    // Volume no rodapé. É o que o motor tem de fluxo — `tick_volume`, contagem de
    // negócios. **Não é agressão comprador/vendedor**: separar os dois lados exigiria
    // coletar tick a tick com flags, que é outro coletor. Mostrar como "volume" e não
    // como "força compradora" é a diferença entre informar e inventar.
    barras.current = chart.addHistogramSeries({
      color: cores().volume,
      priceFormat: { type: 'volume' },
      priceScaleId: 'volume',
    });
    chart.priceScale('volume').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });

    grafico.current = chart;

    const observador = new ResizeObserver(() => {
      if (container.current) chart.applyOptions({ width: container.current.clientWidth });
    });
    observador.observe(container.current);

    return () => {
      observador.disconnect();
      chart.remove();
      grafico.current = null;
      velas.current = null;
      barras.current = null;
      marcas.current = [];
    };
  }, [ativo]);

  const dados = useMemo(
    () =>
      candles.map((c) => ({
        time: (new Date(c.ts).getTime() / 1000) as UTCTimestamp,
        open: c.abertura,
        high: c.maxima,
        low: c.minima,
        close: c.fechamento,
        volume: c.volume,
      })),
    [candles],
  );

  useEffect(() => {
    if (!dados.length) return;
    velas.current?.setData(dados);
    barras.current?.setData(
      dados.map((d) => ({
        time: d.time,
        value: d.volume,
        color: d.close >= d.open ? 'rgba(63,214,176,0.30)' : 'rgba(242,101,122,0.30)',
      })),
    );
    grafico.current?.timeScale().fitContent();
  }, [dados]);

  // Entrada, stop e alvo de cada operação viva, desenhados sobre o preço.
  useEffect(() => {
    const serie = velas.current;
    if (!serie) return;

    for (const m of marcas.current) serie.removePriceLine(m);
    marcas.current = [];

    for (const s of sinais) {
      const compra = s.direcao === 'ALTA';
      const emPosicao = s.status === 'ACIONADO';
      const linha = (
        price: number,
        color: string,
        title: string,
        style: LineStyle,
      ): IPriceLine =>
        serie.createPriceLine({
          price,
          color,
          lineWidth: 1,
          lineStyle: style,
          axisLabelVisible: true,
          title,
        });

      marcas.current.push(
        linha(
          s.entrada,
          cores().marca,
          emPosicao ? 'entrada ✓' : 'entrada',
          emPosicao ? LineStyle.Solid : LineStyle.Dashed,
        ),
        linha(s.stop, cores().baixa, 'stop', LineStyle.Dotted),
        linha(s.alvo, cores().alta, 'alvo', LineStyle.Dotted),
      );

      // Sem uso, mas explícito: a direção já está nas posições relativas de stop e alvo,
      // e repetir "compra"/"venda" numa linha do eixo só polui.
      void compra;
    }
  }, [sinais]);

  return (
    <section className="cartao p-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-borda px-5 py-3">
        <h2 className="titulo-secao mb-0">
          Gráfico ao vivo
          <span className="text-xs font-normal text-texto-fraco">
            5 minutos · a operação desenhada sobre o preço
          </span>
        </h2>
        <Legenda sinais={sinais} />
      </div>

      {erro ? (
        <p className="px-5 py-10 text-center text-sm text-texto-fraco">{erro}</p>
      ) : (
        <div ref={container} className="w-full" />
      )}

      {candles.length > 0 && (
        <p className="border-t border-borda px-5 py-2.5 text-[11px] text-texto-fraco">
          O último candle está <strong>em formação</strong> — ele muda até fechar. O motor
          não emite sinal dele de propósito: em 10/08 um candle pela metade parecia Estrela
          Cadente e fechou como Marubozu de Alta, e o motor chegou a vender e comprar o
          mesmo instante.
        </p>
      )}
    </section>
  );
}

function Legenda({ sinais }: { sinais: Sinal[] }) {
  if (sinais.length === 0) {
    return <span className="text-xs text-texto-fraco">nenhuma operação viva</span>;
  }
  const emPosicao = sinais.filter((s) => s.status === 'ACIONADO').length;
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-texto-fraco">
      <Item cor={cores().marca} texto="entrada" />
      <Item cor={cores().baixa} texto="stop" />
      <Item cor={cores().alta} texto="alvo" />
      <span className="text-texto-suave">
        {emPosicao > 0 ? `${emPosicao} em posição` : `${sinais.length} aguardando`}
      </span>
    </span>
  );
}

function Item({ cor, texto }: { cor: string; texto: string }) {
  return (
    <span className="flex items-center gap-1">
      <span className="h-0.5 w-3 rounded-full" style={{ backgroundColor: cor }} />
      {texto}
    </span>
  );
}
