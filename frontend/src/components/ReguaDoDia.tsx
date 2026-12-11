import { useEffect, useState } from 'react';

import { api } from '../lib/api';
import { preco } from '../lib/formato';
import { useSinaisAoVivo } from '../lib/useSinaisAoVivo';
import type { Ativo, Regua, NivelDoDia } from '../lib/tipos';

/**
 * A régua do dia — os preços que o pregão inteiro está olhando.
 *
 * Máxima de ontem, VWAP, POC, número redondo: não são indicadores, são **pontos de
 * Schelling**. Funcionam porque muita gente os enxerga ao mesmo tempo e coloca ordem
 * neles. Um sinal que nasce a 2 pontos da máxima de ontem tem um obstáculo à frente que
 * a geometria do candle não mostra, e até agora a tela não dizia isso.
 *
 * O layout é uma régua vertical de verdade: o preço atual no meio, o que está à frente
 * acima, o que ficou para trás abaixo. A ordem espacial é a ordem dos preços — ler a
 * distância não deveria exigir aritmética.
 *
 * Todo preço aqui sai **arredondado ao tick do contrato**. Um nível fora do tick não
 * existe no book: a corretora rejeita ou arredonda para o lado que quiser, e a tela teria
 * mostrado um número inexequível como se fosse operável.
 */
export function ReguaDoDia({ ativo }: { ativo: Ativo }) {
  const [regua, setRegua] = useState<Regua | null>(null);
  const { ticks } = useSinaisAoVivo();
  const gatilho = ticks[ativo]?.ts ?? '';

  useEffect(() => {
    let vivo = true;
    api
      .get<Regua>(api.comFiltros('/mercado/regua', { ativo }))
      .then((r) => vivo && setRegua(r))
      .catch(() => {
        // A régua é acréscimo: a Sala funciona inteira sem ela.
      });
    return () => {
      vivo = false;
    };
  }, [ativo, gatilho]);

  if (!regua) return null;

  return (
    <section className="cartao px-5 py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="titulo-secao mb-0">
          Régua do dia{' '}
          <span className="text-xs font-normal text-texto-fraco">
            o que o pregão inteiro está olhando
          </span>
        </h2>
        <div className="flex items-center gap-2">
          {regua.gapAberto && (
            <span className="rounded bg-marca-fundo px-2 py-0.5 text-[11px] font-semibold text-marca">
              gap aberto
            </span>
          )}
          {regua.janelaPtax && (
            <span
              className="rounded bg-aviso/15 px-2 py-0.5 text-[11px] font-semibold text-aviso"
              title="O Banco Central consulta dealers às 10h, 11h, 12h e 13h — 10 minutos cada. Há interesse de grandes participantes em defender preço."
            >
              janela de PTAX
            </span>
          )}
        </div>
      </div>

      <div className="mt-4 space-y-0.5">
        {[...regua.acima].reverse().map((n) => (
          <Linha key={`a-${n.preco}`} n={n} ativo={ativo} lado="acima" />
        ))}

        <div className="my-1.5 flex items-center gap-3 rounded-lg border border-marca/40 bg-marca-fundo/25 px-3 py-2">
          <span className="rotulo text-marca">agora</span>
          <span className="numerico text-lg font-semibold text-marca">
            {preco(regua.precoAtual, ativo)}
          </span>
          {regua.maisProximo && (
            <span className="numerico ml-auto text-[11px] text-texto-fraco">
              mais perto: {regua.maisProximo.rotulo}
            </span>
          )}
        </div>

        {regua.abaixo.map((n) => (
          <Linha key={`b-${n.preco}`} n={n} ativo={ativo} lado="abaixo" />
        ))}
      </div>

      <p className="mt-4 border-t border-borda pt-3 text-[11px] leading-relaxed text-texto-fraco">
        Níveis de referência, <strong>não sinais</strong>. O motor ainda não pontua
        proximidade de nível — adicionar bônus por isso sem walk-forward repetiria o erro
        do peso de janela, que a medição reprovou duas vezes.
      </p>
    </section>
  );
}

function Linha({ n, ativo, lado }: { n: NivelDoDia; ativo: Ativo; lado: 'acima' | 'abaixo' }) {
  const forte = n.rotulo.includes('ontem') || n.rotulo.startsWith('POC') || n.rotulo === 'VWAP';

  return (
    <div
      className={`flex items-baseline gap-3 rounded px-3 py-1 ${
        forte ? 'bg-superficie-alta/50' : ''
      }`}
    >
      <span className={`numerico text-sm ${forte ? 'text-texto' : 'text-texto-suave'}`}>
        {preco(n.preco, ativo)}
      </span>
      <span className={`text-xs ${forte ? 'text-texto-suave' : 'text-texto-fraco'}`}>
        {n.rotulo}
      </span>
      <span
        className={`numerico ml-auto text-[11px] ${
          lado === 'acima' ? 'text-alta/70' : 'text-baixa/70'
        }`}
      >
        {n.distancia > 0 ? '+' : ''}
        {n.distancia.toFixed(ativo === 'WDO' ? 1 : 0)}
      </span>
    </div>
  );
}
