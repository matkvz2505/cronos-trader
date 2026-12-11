import { useEffect, useMemo, useState } from 'react';

import { api } from '../lib/api';
import { emR, preco, ROTULO_TIMEFRAME } from '../lib/formato';
import type { Ativo, CandidatoEntrada, DesempenhoPadrao, Varredura } from '../lib/tipos';
import { useSinaisAoVivo } from '../lib/useSinaisAoVivo';

/**
 * Alertas de possíveis entradas, ordenados pelo que **foi medido** — não pelo que o
 * ebook promete.
 *
 * Esta é a tela do produto. Tudo o mais é apoio.
 *
 * ## As três regras que governam o que aparece aqui
 *
 * **1. Medição é sempre por ativo** (regra 6 do `CLAUDE.md`). O mapa de desempenho é
 * chaveado por padrão *dentro do ativo selecionado*, porque `/sinais/desempenho` sem
 * `?ativo=` soma WIN e WDO no mesmo balde. São mercados diferentes: um padrão que paga no
 * dólar e destrói no índice sai com média morna e passa no filtro nos dois. Esse defeito
 * já esteve no ar, colado num alerta de WDO como se fosse a medição em WDO.
 *
 * **2. Amostra insuficiente não vira número.** Quando `suficiente` é falso, o cartão diz
 * "amostra insuficiente" e mostra o `n`. Não arredonda, não estima, não empresta o prior
 * do ebook. Score é nota de ranqueamento; a estimativa honesta de acerto só existe depois
 * de medida, e apresentar uma coisa como a outra é o erro que a regra 6 existe para
 * impedir.
 *
 * **3. Expectância que decide é a LÍQUIDA.** `expectanciaLiquidaR` desconta o atrito.
 * A bruta aparece só como referência de comparação com os estudos, e sempre rotulada —
 * duas escalas sob um rótulo só é o defeito que o produto já teve com o ADX (regra 7).
 *
 * ## Por que o corte em poucos itens
 *
 * O painel antigo listava toda a varredura, dezenas de linhas, e enterrava as duas ou três
 * que importavam. Quem opera precisa saber *o que fazer agora*; o resto da varredura é
 * auditoria, e auditoria não disputa espaço com decisão. As recusas continuam contadas ao
 * pé do painel, então a informação não sumiu — ela deixou de competir.
 */

const MAXIMO_VISIVEL = 4;

/** Recusado a menos disto de score é "no fio" — perto o bastante para o olho acompanhar. */
const MARGEM_NO_FIO = 0.05;

interface Props {
  ativo: Ativo;
}

export function AlertasDeEntrada({ ativo }: Props) {
  const [varredura, setVarredura] = useState<Varredura | null>(null);
  const [medicoes, setMedicoes] = useState<Map<string, DesempenhoPadrao>>(new Map());
  const [erro, setErro] = useState<string | null>(null);

  const { ticks } = useSinaisAoVivo();
  // A varredura passa por quatro timeframes e é cara. Só na virada do candle, que é a
  // única hora em que a resposta pode mudar.
  const gatilho = ticks[ativo]?.ts ?? '';

  useEffect(() => {
    let vivo = true;

    api
      .get<Varredura>(api.comFiltros('/mercado/vigilancia', { ativo }))
      .then((r) => {
        if (!vivo) return;
        setVarredura(r);
        setErro(null);
      })
      .catch((e) => vivo && setErro(e instanceof Error ? e.message : 'o motor não respondeu'));

    return () => {
      vivo = false;
    };
  }, [ativo, gatilho]);

  /**
   * A medição muda devagar (ela é resultado de backtest acumulado), então não segue o
   * gatilho do candle — só o ativo. Recarregá-la a cada virada seria pedir a mesma
   * resposta ao banco a cada cinco minutos.
   */
  useEffect(() => {
    let vivo = true;

    api
      .get<DesempenhoPadrao[]>(api.comFiltros('/sinais/desempenho', { ativo }))
      .then((linhas) => {
        if (!vivo) return;
        setMedicoes(new Map(linhas.map((l) => [l.padraoId, l])));
      })
      // Falha aqui não pode derrubar os alertas: sem medição os cartões saem marcados como
      // "sem medição", que é uma resposta pior porém honesta — e melhor que tela vazia.
      .catch(() => vivo && setMedicoes(new Map()));

    return () => {
      vivo = false;
    };
  }, [ativo]);

  const { destaques, noFio, recusados } = useMemo(() => {
    const todos = varredura?.candidatos ?? [];

    const aprovados = todos.filter((c) => c.estagio === 'aprovado');
    const perto = todos.filter(
      (c) => c.estagio !== 'aprovado' && c.faltouScore > 0 && c.faltouScore <= MARGEM_NO_FIO,
    );

    /**
     * Ordena pelo que foi medido, e só desempata pelo score.
     *
     * "Baseado nos melhores estudos" tem que significar alguma coisa no código, e é aqui:
     * um padrão com expectância líquida medida e positiva sobe na frente de um com score
     * bruto maior porém nunca medido. Sem amostra suficiente a expectância entra como −∞
     * para o desempate — não como zero, que o colocaria à frente dos padrões medidos e
     * comprovadamente ruins.
     */
    const peso = (c: CandidatoEntrada) => {
      const m = medicoes.get(c.padraoId);
      return m?.suficiente ? m.expectanciaLiquidaR : Number.NEGATIVE_INFINITY;
    };

    const ordenar = (lista: CandidatoEntrada[]) =>
      [...lista].sort((a, b) => peso(b) - peso(a) || b.score - a.score);

    return {
      destaques: ordenar(aprovados).slice(0, MAXIMO_VISIVEL),
      noFio: ordenar(perto).slice(0, MAXIMO_VISIVEL),
      recusados: todos.length - aprovados.length - perto.length,
    };
  }, [varredura, medicoes]);

  if (erro) {
    return (
      <section className="cartao px-5 py-4">
        <h2 className="titulo-secao mb-1">Alertas de entrada</h2>
        <p className="text-sm text-texto-fraco">{erro}</p>
      </section>
    );
  }

  if (!varredura) {
    return (
      <section className="cartao px-5 py-4">
        <h2 className="titulo-secao mb-1">Alertas de entrada</h2>
        <p className="text-sm text-texto-fraco">varrendo os quatro tempos gráficos…</p>
      </section>
    );
  }

  const vazio = destaques.length === 0 && noFio.length === 0;

  return (
    <section className="space-y-3">
      <h2 className="titulo-secao">
        Alertas de entrada
        <span className="rotulo normal-case tracking-normal">
          ordenados por expectância líquida medida em {ativo}
        </span>
      </h2>

      {vazio && (
        <div className="cartao px-5 py-6 text-center">
          <p className="text-sm text-texto-suave">Nenhuma entrada agora.</p>
          <p className="mt-1 text-xs text-texto-fraco">
            O motor varreu {varredura.total} formações nos quatro tempos e recusou todas. Isso é o
            comportamento normal: a recusa é o produto tanto quanto a aprovação.
          </p>
        </div>
      )}

      {destaques.map((c) => (
        <CartaoAlerta
          key={`${c.padraoId}-${c.timeframe}-${c.ts}`}
          candidato={c}
          medicao={medicoes.get(c.padraoId)}
          ativo={ativo}
          aprovado
        />
      ))}

      {noFio.length > 0 && (
        <>
          <p className="rotulo pt-1">no fio — recusados por menos de 0,05 de score</p>
          {noFio.map((c) => (
            <CartaoAlerta
              key={`${c.padraoId}-${c.timeframe}-${c.ts}`}
              candidato={c}
              medicao={medicoes.get(c.padraoId)}
              ativo={ativo}
              aprovado={false}
            />
          ))}
        </>
      )}

      {recusados > 0 && (
        <p className="text-xs text-texto-fraco">
          {/* O plural sai do radical, não da palavra inteira: concatenar "ões" em "formação"
              produzia "formaçãoões", que foi ao ar. */}
          Mais {recusados} formaç{recusados > 1 ? 'ões' : 'ão'} recusada
          {recusados > 1 ? 's' : ''} com folga, em {varredura.momento}.
        </p>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */

function CartaoAlerta({
  candidato,
  medicao,
  ativo,
  aprovado,
}: {
  candidato: CandidatoEntrada;
  medicao: DesempenhoPadrao | undefined;
  ativo: Ativo;
  aprovado: boolean;
}) {
  const alta = candidato.direcao === 'alta';

  return (
    <article
      className={`cartao surge px-5 py-4 ${aprovado ? 'cartao-destaque' : 'opacity-90'}`}
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        {/* Direção sempre escrita, nunca só colorida — o design system é explícito em que
            ~8% dos homens não distinguem a dupla por matiz.

            Classe literal e não interpolada: o Tailwind v4 monta o CSS lendo o código
            estaticamente, e `text-${tom}` produziria uma string que ele nunca vê — o
            elemento sairia sem cor nenhuma, e o defeito só apareceria em produção. */}
        <span className={`text-sm font-semibold ${alta ? 'text-alta' : 'text-baixa'}`}>
          {alta ? '▲ COMPRA' : '▼ VENDA'}
        </span>
        <span className="text-sm text-texto">{candidato.padrao}</span>
        <span className="rotulo">{ROTULO_TIMEFRAME[candidato.timeframe] ?? candidato.timeframe}</span>
        <span className="rotulo ml-auto">{candidato.hora}</span>
      </div>

      {/*
        Os níveis só aparecem quando existem. O motor não calcula entrada, stop e alvo de
        uma formação que morreu antes da camada de risco — então num alerta "no fio" os
        quatro campos vinham vazios, quatro travessões lado a lado, com cara de tela
        quebrada. Espaço gasto para comunicar ausência é pior que ausência.
      */}
      {temNiveis(candidato) && (
        <>
          <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
            <Campo rotulo="entrada" valor={preco(candidato.entrada, ativo)} />
            <Campo rotulo="stop" valor={preco(candidato.stop, ativo)} />
            <Campo rotulo="alvo" valor={preco(candidato.alvo, ativo)} />
            <Campo
              rotulo="R:R"
              valor={candidato.rr === null ? '—' : `${candidato.rr.toFixed(2)}:1`}
            />
          </div>
          <div className="divisor my-3" />
        </>
      )}

      {!temNiveis(candidato) && <div className="divisor my-3" />}

      <Medicao medicao={medicao} ativo={ativo} />

      {!aprovado && (
        <p className="mt-2 text-xs text-aviso">
          Não virou entrada: {candidato.motivo}. Faltou {candidato.faltouScore.toFixed(3)} de score.
        </p>
      )}
    </article>
  );
}

/**
 * O bloco que diferencia este produto de um alerta de indicador qualquer: ele diz de onde
 * veio a confiança, **ou admite que não tem**.
 */
function Medicao({ medicao, ativo }: { medicao: DesempenhoPadrao | undefined; ativo: Ativo }) {
  if (!medicao) {
    return (
      <p className="text-xs text-texto-fraco">
        <span className="rotulo">medição em {ativo}</span> — este padrão ainda não foi medido neste
        ativo. O score acima é nota de ranqueamento, não probabilidade.
      </p>
    );
  }

  if (!medicao.suficiente) {
    return (
      <p className="text-xs text-texto-fraco">
        <span className="rotulo">medição em {ativo}</span> — amostra insuficiente:{' '}
        <span className="numerico">{medicao.ocorrencias}</span> ocorrência
        {medicao.ocorrencias === 1 ? '' : 's'}. Abaixo de 30 nenhuma taxa daqui é confiável, então
        não exibimos uma.
      </p>
    );
  }

  const positiva = medicao.expectanciaLiquidaR > 0;

  return (
    <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-xs">
      <span className="rotulo">medição em {ativo}</span>
      <span className="text-texto-suave">
        acerto{' '}
        <span className="numerico text-texto">{(medicao.taxaAcerto * 100).toFixed(0)}%</span>{' '}
        <span className="text-texto-fraco">
          (n=<span className="numerico">{medicao.ocorrencias}</span>)
        </span>
      </span>
      <span className="text-texto-suave">
        expectância líquida{' '}
        <span className={`numerico ${positiva ? 'text-alta' : 'text-baixa'}`}>
          {emR(medicao.expectanciaLiquidaR)}
        </span>
      </span>
      <span className="text-texto-fraco">
        bruta <span className="numerico">{emR(medicao.expectanciaBrutaR)}</span> · atrito{' '}
        <span className="numerico">{emR(medicao.custoR)}</span>
      </span>
    </div>
  );
}

/** Se a formação chegou à camada de risco. Sem isso não há entrada, stop nem alvo. */
function temNiveis(candidato: CandidatoEntrada): boolean {
  return candidato.entrada !== null || candidato.stop !== null || candidato.alvo !== null;
}

function Campo({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div>
      <p className="rotulo">{rotulo}</p>
      <p className="numerico text-sm text-texto">{valor}</p>
    </div>
  );
}
