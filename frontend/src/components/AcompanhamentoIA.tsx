import { useEffect, useState } from 'react';

import { api } from '../lib/api';
import { horario } from '../lib/formato';
import { useSinaisAoVivo } from '../lib/useSinaisAoVivo';
import type { Acompanhamento, Ativo } from '../lib/tipos';

const MARCOS: Record<string, { rotulo: string; icone: string; cor: string }> = {
  nasceu: { rotulo: 'sinal emitido', icone: '◆', cor: 'text-marca' },
  acionou: { rotulo: 'entrada acionada', icone: '▶', cor: 'text-alta' },
  meio_caminho: { rotulo: 'no meio do caminho', icone: '◐', cor: 'text-texto-suave' },
  desfecho: { rotulo: 'operação encerrada', icone: '■', cor: 'text-texto-fraco' },
};

/**
 * O que a IA observou nas operações, marco a marco.
 *
 * **Quatro comentários por operação, não um por candle.** A escolha é de custo e de
 * legibilidade: comentar a cada 5 minutos custaria ~25 mil tokens por leitura e mais de
 * cem chamadas por trade, e entre dois candles quietos o modelo não tem o que dizer de
 * novo — texto que sempre aparece deixa de carregar informação.
 *
 * O painel some quando não há nada. Uma seção vazia com "aguardando comentários" ocuparia
 * espaço permanente para comunicar ausência, que é o estado normal.
 */
export function AcompanhamentoIA({ ativo }: { ativo: Ativo }) {
  const [itens, setItens] = useState<Acompanhamento[]>([]);
  const { ticks } = useSinaisAoVivo();

  // Recarrega na virada do candle: é quando o motor roda os marcos. Entre candles nada
  // aqui muda, e um `setInterval` só repetiria o mesmo pedido.
  const gatilho = ticks[ativo]?.ts ?? '';

  useEffect(() => {
    let vivo = true;
    api
      .get<Acompanhamento[]>(api.comFiltros('/sinais/acompanhamentos', { ativo }))
      .then((r) => vivo && setItens(r))
      .catch(() => {
        // A camada de IA degrada em silêncio: a Sala funciona inteira sem este painel.
      });
    return () => {
      vivo = false;
    };
  }, [ativo, gatilho]);

  if (itens.length === 0) return null;

  return (
    <section className="cartao px-5 py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="titulo-secao mb-0">
          A IA acompanhando{' '}
          <span className="text-xs font-normal text-texto-fraco">
            quatro marcos por operação — emissão, acionamento, meio do caminho, desfecho
          </span>
        </h2>
        <span className="numerico text-xs text-texto-fraco">
          {itens.reduce((s, i) => s + i.tokens, 0).toLocaleString('pt-BR')} tokens hoje
        </span>
      </div>

      <ol className="mt-4 space-y-2.5">
        {itens.map((a) => (
          <Comentario key={a.id} item={a} />
        ))}
      </ol>

      <p className="mt-4 border-t border-borda pt-3 text-[11px] leading-relaxed text-texto-fraco">
        A IA <strong>observa e explica</strong>; ela não decide entrada, stop nem alvo, e
        não sugere sair ou mover stop — nada disso passou por backtest, e sugerir é o mesmo
        que decidir. O volume citado é <strong>contagem de negócios</strong>, sem separar
        compra de venda: distinguir agressão exigiria coletar tick a tick.
      </p>
    </section>
  );
}

function Comentario({ item }: { item: Acompanhamento }) {
  const cfg = MARCOS[item.marco] ?? {
    rotulo: item.marco,
    icone: '·',
    cor: 'text-texto-fraco',
  };
  const favor = item.progressoR >= 0;

  return (
    <li className="rounded-lg border border-borda px-3.5 py-3">
      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <span className={`text-sm font-bold ${cfg.cor}`}>{cfg.icone}</span>
        <span className={`text-xs font-semibold ${cfg.cor}`}>{cfg.rotulo}</span>
        <span className="text-xs text-texto-suave">
          {item.ativo} · {item.padraoNome}
        </span>
        <span
          className={`text-[11px] font-semibold ${item.direcao === 'ALTA' ? 'text-alta' : 'text-baixa'}`}
        >
          {item.direcao === 'ALTA' ? '▲ compra' : '▼ venda'}
        </span>

        <span className="numerico ml-auto flex items-center gap-2.5 text-[11px] text-texto-fraco">
          <span className={favor ? 'text-alta' : 'text-baixa'} title="progresso até o alvo">
            {favor ? '+' : ''}
            {item.progressoR.toFixed(2)}R
          </span>
          <span title="volume do candle contra a média — contagem de negócios, sem lado">
            vol {item.volumeRelativo.toFixed(1)}×
          </span>
          <span>{horario(item.criadoEm)}</span>
        </span>
      </div>

      <p className="mt-1.5 text-[13px] leading-relaxed text-texto">{item.leitura}</p>
      {item.atencao && (
        <p className="mt-1 text-xs leading-relaxed text-aviso">{item.atencao}</p>
      )}
    </li>
  );
}
