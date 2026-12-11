import { useEffect, useMemo, useRef, useState } from 'react';

import { BarraDeEstado } from '../components/BarraDeEstado';
import { CartaoSinal } from '../components/CartaoSinal';
import { EmCurso } from '../components/EmCurso';
import { PregaoDeHoje } from '../components/PregaoDeHoje';
import { Botao } from '../components/ui';
import { api } from '../lib/api';
import { emR, horario, percentual, preco } from '../lib/formato';
import { useSinaisAoVivo } from '../lib/useSinaisAoVivo';
import type { Alerta, Ativo, DesempenhoPadrao, TipoAlerta } from '../lib/tipos';

type Qualidade = 'medido' | 'score' | 'tudo';

const CONFIG: Record<TipoAlerta, { rotulo: string; curto: string; cor: string; icone: string }> = {
  'sinal.novo': { rotulo: 'Entrada aprovada', curto: 'aprovadas', cor: 'text-marca', icone: '◆' },
  'entrada.acionada': {
    rotulo: 'Entrada acionada',
    curto: 'acionadas',
    cor: 'text-alta',
    icone: '▶',
  },
  'saida.alvo': { rotulo: 'Alvo atingido', curto: 'alvo', cor: 'text-alta', icone: '✓' },
  'saida.stop': { rotulo: 'Stop', curto: 'stop', cor: 'text-baixa', icone: '✕' },
  'sinal.expirado': {
    rotulo: 'Expirou sem acionar',
    curto: 'expiradas',
    cor: 'text-texto-fraco',
    icone: '−',
  },
};

const TIPOS = Object.keys(CONFIG) as TipoAlerta[];

/**
 * Alertas ao vivo.
 *
 * A página responde três perguntas, nessa ordem, porque é a ordem em que a dúvida aparece
 * na mesa:
 *
 * 1. **Está funcionando?** — `BarraDeEstado`: conexão, pregão, idade do candle por ativo.
 *    Sem isso, tela parada é ambígua entre "quebrou" e "mercado quieto", e o resto é lido
 *    com desconfiança.
 * 2. **O que ainda pode virar trade?** — `EmCurso`: sinais aguardando acionamento e
 *    posições abertas, com a distância do preço em R. Era o buraco desta tela: os dados
 *    (`abertos` + `ticks`) já chegavam pelo WebSocket e não apareciam em lugar nenhum.
 * 3. **O que já aconteceu?** — `PregaoDeHoje` (do banco, desde a abertura) e o feed
 *    (do WebSocket, desde que a aba abriu). Nessa ordem: quem senta às 15h veria o feed
 *    vazio e concluiria que o dia não teve entrada.
 *
 * A decisão de design que sobreviveu ao redesenho é **qual métrica filtra**. O pedido
 * natural é "só me mostre o que acerta mais de 50%", e é a pergunta errada: o Engolfo de
 * Alta acerta 47,6% com expectância positiva, porque o R:R mínimo faz os acertos serem
 * maiores que os erros. Um corte por acerto excluiria justamente o padrão com vantagem
 * medida. O corte é por **expectância**, e a explicação virou disclosure ao lado do filtro
 * em vez de um bloco fixo no topo — texto que se lê uma vez e depois é ruído para sempre
 * não está ensinando nada.
 */
export function Alertas() {
  const { alertas, abertos, ticks, estado, limparAlertas } = useSinaisAoVivo();
  const [qualidade, setQualidade] = useState<Qualidade>('medido');
  const [ativo, setAtivo] = useState<Ativo | 'todos'>('todos');
  const [tiposOcultos, setTiposOcultos] = useState<Set<TipoAlerta>>(new Set());
  const [desempenho, setDesempenho] = useState<MedidoNoAtivo[]>([]);
  const [som, setSom] = useState(false);
  const [explicando, setExplicando] = useState(false);
  const contagemAnterior = useRef(0);

  /*
    Uma chamada POR ATIVO, e não uma só.
    `/sinais/desempenho` sem `?ativo` agrega WIN e WDO no mesmo balde — e a tela exibia
    esse número colado num alerta de WDO como se fosse o desempenho do padrão em WDO.
    São mercados diferentes: um padrão que paga no dólar e destrói no índice sai com média
    morna e passa no filtro nos dois. É a mesma falha que já custou caro em `nuvem_negra`,
    onde um prior de livro apareceu na tela escrito "confiabilidade em WDO: 70%".
    O parâmetro sempre existiu no backend; ninguém o usava.
  */
  useEffect(() => {
    Promise.all(
      (['WIN', 'WDO'] as Ativo[]).map((a) =>
        api
          .get<DesempenhoPadrao[]>(api.comFiltros('/sinais/desempenho', { ativo: a }))
          .then((linhas) => linhas.map((d) => ({ ...d, ativo: a })))
          .catch(() => [] as (DesempenhoPadrao & { ativo: Ativo })[]),
      ),
    ).then((partes) => setDesempenho(partes.flat()));
  }, []);

  // Chaveado por ativo+padrão: é a granularidade em que a medição é verdadeira.
  const porPadrao = useMemo(
    () => new Map(desempenho.map((d) => [`${d.ativo}:${d.padraoId}`, d])),
    [desempenho],
  );

  const doAtivo = useMemo(
    () => alertas.filter((a) => ativo === 'todos' || a.sinal.ativo === ativo),
    [alertas, ativo],
  );

  const filtrados = useMemo(
    () =>
      doAtivo.filter(
        (a) => !tiposOcultos.has(a.tipo) && passaNoFiltro(a, qualidade, porPadrao),
      ),
    [doAtivo, tiposOcultos, qualidade, porPadrao],
  );

  // Quantos alertas cada tipo tem no ativo selecionado — o número vai no próprio botão,
  // para que desligar um filtro seja uma decisão informada em vez de tentativa e erro.
  const contagemPorTipo = useMemo(() => {
    const mapa = new Map<TipoAlerta, number>();
    for (const a of doAtivo) mapa.set(a.tipo, (mapa.get(a.tipo) ?? 0) + 1);
    return mapa;
  }, [doAtivo]);

  const abertosDoAtivo = useMemo(
    () => abertos.filter((s) => ativo === 'todos' || s.ativo === ativo),
    [abertos, ativo],
  );

  // Bipe curto via WebAudio: um alerta que só aparece na tela não serve para quem está
  // olhando o book da corretora. Sem arquivo de áudio — a CSP e o tamanho não valem.
  useEffect(() => {
    if (!som || filtrados.length <= contagemAnterior.current) {
      contagemAnterior.current = filtrados.length;
      return;
    }
    contagemAnterior.current = filtrados.length;
    try {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const ganho = ctx.createGain();
      osc.connect(ganho);
      ganho.connect(ctx.destination);
      osc.frequency.value = 880;
      ganho.gain.setValueAtTime(0.12, ctx.currentTime);
      ganho.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
      osc.start();
      osc.stop(ctx.currentTime + 0.25);
    } catch {
      // Navegador pode bloquear áudio sem interação. Silêncio é aceitável.
    }
  }, [filtrados.length, som]);

  const escondidos = doAtivo.length - filtrados.length;

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Alertas ao vivo</h1>
        <p className="mt-0.5 text-sm text-texto-suave">
          Entradas aprovadas, acionamentos e saídas — empurrados pelo servidor, sem recarregar.
        </p>
      </header>

      <BarraDeEstado
        estado={estado}
        ticks={ticks}
        ativoSelecionado={ativo}
        aoSelecionar={setAtivo}
      />

      <EmCurso sinais={abertosDoAtivo} ticks={ticks} />

      {/*
        Vem ANTES do feed de propósito. O feed só tem o que aconteceu desde que a aba
        abriu; quem senta na mesa às 15h veria uma tela vazia e concluiria que o dia não
        teve entrada. O extrato do banco responde primeiro.
      */}
      <PregaoDeHoje />

      <section>
        <h2 className="titulo-secao">
          Feed
          <span className="ml-2 text-xs font-normal text-texto-fraco">
            desde que esta aba abriu
          </span>
        </h2>

        <div className="cartao space-y-3 px-4 py-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="flex gap-0.5 rounded-lg border border-borda bg-fundo/60 p-0.5">
              {(
                [
                  ['medido', 'Só o que mede bem'],
                  ['score', 'Score alto'],
                  ['tudo', 'Tudo'],
                ] as const
              ).map(([id, titulo]) => (
                <button
                  key={id}
                  onClick={() => setQualidade(id)}
                  className={`rounded-md px-3 py-1.5 text-sm transition-colors ${
                    qualidade === id
                      ? 'bg-superficie-topo text-texto'
                      : 'text-texto-suave hover:text-texto'
                  }`}
                >
                  {titulo}
                </button>
              ))}
            </div>

            <button
              onClick={() => setExplicando((v) => !v)}
              className="text-xs text-texto-fraco underline decoration-dotted underline-offset-4 hover:text-texto-suave"
            >
              por que não é "acerto acima de 50%"?
            </button>

            <label className="ml-auto flex cursor-pointer items-center gap-2 text-sm text-texto-suave">
              <input
                type="checkbox"
                checked={som}
                onChange={(e) => setSom(e.target.checked)}
                className="accent-marca"
              />
              bipe ao chegar
            </label>

            {alertas.length > 0 && (
              <Botao variante="neutro" onClick={limparAlertas}>
                Limpar
              </Botao>
            )}
          </div>

          {explicando && (
            <p className="rounded-lg border border-borda bg-superficie-alta/60 px-3.5 py-3 text-[13px] leading-relaxed text-texto-suave">
              Taxa de acerto sozinha não diz se a operação ganha dinheiro. O Engolfo de Alta
              acerta <strong>47,6%</strong> e tem expectância <strong>positiva</strong>{' '}
              (+0,18R), porque o R:R mínimo de 1,5 faz os acertos serem maiores que os erros.
              Um filtro de "acerto &gt; 50%" excluiria o único padrão com vantagem medida.
              Aqui o corte é por <strong>expectância medida e líquida de custo</strong>, e o
              acerto aparece do lado para conferência. Padrão sem operação encerrada não tem
              expectância — e não passa no corte, porque o prior do ebook não é evidência.
              <br />
              <strong>Líquida importa.</strong> O atrito (corretagem, emolumento e deslize)
              depende só da distância do stop, e no WDO o stop mediano de 9 pontos custa
              0,138R por operação — mais do que a vantagem bruta que o motor mede. Um
              padrão pode ter R positivo e ainda assim não pagar a própria operação.
            </p>
          )}

          {/* Filtro por tipo de evento. Números no botão: desligar é decisão informada. */}
          <div className="flex flex-wrap gap-1.5 border-t border-borda pt-3">
            {TIPOS.map((tipo) => {
              const oculto = tiposOcultos.has(tipo);
              const n = contagemPorTipo.get(tipo) ?? 0;
              return (
                <button
                  key={tipo}
                  onClick={() =>
                    setTiposOcultos((antigos) => {
                      const novos = new Set(antigos);
                      if (oculto) novos.delete(tipo);
                      else novos.add(tipo);
                      return novos;
                    })
                  }
                  className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
                    oculto
                      ? 'border-borda text-texto-fraco line-through opacity-60'
                      : 'border-borda-forte text-texto-suave hover:text-texto'
                  }`}
                >
                  <span className={oculto ? '' : CONFIG[tipo].cor}>{CONFIG[tipo].icone}</span>{' '}
                  {CONFIG[tipo].curto}
                  <span className="numerico ml-1.5 text-texto-fraco">{n}</span>
                </button>
              );
            })}

            <span className="numerico ml-auto self-center text-xs text-texto-fraco">
              {filtrados.length} de {alertas.length}
              {ativo !== 'todos' && ` · só ${ativo}`}
            </span>
          </div>
        </div>

        {filtrados.length === 0 ? (
          <div className="cartao mt-3 px-6 py-12 text-center">
            <p className="text-sm font-medium text-texto-suave">
              {alertas.length === 0
                ? 'Nenhum alerta desde que esta aba abriu'
                : `${escondidos} alerta(s) escondido(s) pelos filtros`}
            </p>
            <p className="mx-auto mt-1.5 max-w-lg text-xs leading-relaxed text-texto-fraco">
              {alertas.length === 0
                ? 'O servidor empurra assim que um sinal nasce, aciona ou fecha. Deixe a aba aberta durante o pregão — a coleta já roda sozinha.'
                : 'Eles existem. Solte um filtro acima para vê-los.'}
            </p>
          </div>
        ) : (
          <>
            <ul className="mt-3 space-y-2">
              {filtrados.map((a) => (
                <LinhaAlerta
                  key={`${a.id}-${a.tipo}-${a.em}`}
                  alerta={a}
                  medido={porPadrao.get(chave(a))}
                />
              ))}
            </ul>
            {escondidos > 0 && (
              <p className="mt-2.5 text-center text-xs text-texto-fraco">
                {escondidos} alerta(s) escondido(s) pelos filtros — eles existem.
              </p>
            )}
          </>
        )}
      </section>
    </div>
  );
}

function passaNoFiltro(
  a: Alerta,
  qualidade: Qualidade,
  porPadrao: Map<string, MedidoNoAtivo>,
): boolean {
  if (qualidade === 'tudo') return true;
  if (qualidade === 'score') return a.sinal.score >= 0.7;

  // 'medido': exige evidência de vantagem, não promessa. Sem operação encerrada DESTE
  // padrão NESTE ativo não há o que medir — e o alerta não passa. O prior do ebook, que
  // é o que preencheria o vazio, não é evidência.
  const d = porPadrao.get(chave(a));
  return Boolean(d && d.ocorrencias > 0 && d.expectanciaLiquidaR > 0);
}

/** Medição sempre carrega o ativo junto: `taxa em WDO` e `taxa em WIN` são outra coisa. */
type MedidoNoAtivo = DesempenhoPadrao & { ativo: Ativo };

function chave(a: Alerta): string {
  return `${a.sinal.ativo}:${a.sinal.padraoId}`;
}

function LinhaAlerta({ alerta, medido }: { alerta: Alerta; medido?: MedidoNoAtivo }) {
  const [aberto, setAberto] = useState(false);
  const cfg = CONFIG[alerta.tipo];
  const s = alerta.sinal;

  return (
    <li className="cartao surge overflow-hidden">
      <button
        onClick={() => setAberto((v) => !v)}
        className="flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 text-left"
      >
        <span className={`text-base font-bold ${cfg.cor}`}>{cfg.icone}</span>
        <span className={`text-sm font-semibold ${cfg.cor}`}>{cfg.rotulo}</span>

        <span className="text-sm text-texto-suave">
          {s.ativo} · {s.padraoNome}
        </span>
        <span
          className={`text-xs font-bold ${s.direcao === 'ALTA' ? 'text-alta' : 'text-baixa'}`}
        >
          {s.direcao === 'ALTA' ? '▲ compra' : '▼ venda'}
        </span>

        <span className="numerico text-xs text-texto-fraco">
          {preco(s.entrada, s.ativo)} → {preco(s.alvo, s.ativo)} · R:R {s.rr.toFixed(2)}
        </span>

        {/*
          O que este padrão MEDIU neste ativo — ou o aviso de que não mediu nada. A segunda
          metade não é detalhe: `Sinal.confiabilidade` carrega o prior do ebook, e exibi-lo
          como taxa faria a tela afirmar "70% de acerto" sobre zero operações.
        */}
        {medido && medido.ocorrencias > 0 ? (
          <span className="numerico text-xs" title={`${medido.ocorrencias} operações encerradas`}>
            <span className={medido.expectanciaLiquidaR >= 0 ? 'text-alta' : 'text-baixa'}>
              {emR(medido.expectanciaLiquidaR)}
            </span>
            <span
              className="ml-1.5 text-texto-fraco"
              title={`líquido de custo — o atrito levou ${emR(medido.custoR)} por operação`}
            >
              líq · acerto {percentual(medido.taxaAcerto, 0)} · n={medido.ocorrencias} em{' '}
              {s.ativo}
            </span>
            {!medido.suficiente && <span className="ml-1 text-aviso">n baixo</span>}
          </span>
        ) : (
          <span className="text-xs text-texto-fraco" title="Nenhuma operação encerrada deste padrão neste ativo">
            sem medição neste ativo
          </span>
        )}

        <span className="numerico ml-auto text-xs text-texto-fraco">
          {horario(alerta.em)}
          <span className="ml-2 text-texto-fraco/70">{aberto ? '▲' : '▼'}</span>
        </span>
      </button>

      {aberto && (
        <div className="border-t border-borda p-3">
          <CartaoSinal sinal={s} compacto />
        </div>
      )}
    </li>
  );
}
