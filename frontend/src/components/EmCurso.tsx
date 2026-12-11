import { preco } from '../lib/formato';
import type { Ativo, Sinal, TickMercado } from '../lib/tipos';

/**
 * O que está vivo agora: sinais aguardando acionamento e posições em curso.
 *
 * Este painel existe porque a página de alertas respondia a pergunta errada. Um feed conta
 * o que **aconteceu**; quem está com a tela aberta durante o pregão precisa saber o que
 * **está acontecendo** — quanto falta para o preço acionar aquela entrada, e onde a posição
 * aberta está entre o stop e o alvo.
 *
 * Os dados já vinham no WebSocket (`abertos` + `ticks`) e não eram usados em lugar nenhum.
 *
 * A unidade é o **R**, não o ponto. "Faltam 40 pontos" não se compara entre WIN e WDO nem
 * entre dois setups do mesmo ativo; "falta 0,3R" se compara com tudo, e é a mesma unidade
 * em que a expectância do motor é medida.
 */
export function EmCurso({
  sinais,
  ticks,
}: {
  sinais: Sinal[];
  ticks: Partial<Record<Ativo, TickMercado>>;
}) {
  const aguardando = sinais.filter((s) => s.status === 'ABERTO');
  const emPosicao = sinais.filter((s) => s.status === 'ACIONADO');

  // O guard olha o que vai ser DESENHADO, não o que chegou. O backend manda os sinais
  // "abertos" e a definição disso pode mudar; se um EXPIRADO entrar na lista, a seção
  // apareceria com cabeçalho e corpo vazio.
  if (aguardando.length === 0 && emPosicao.length === 0) return null;

  return (
    <section className="cartao px-5 py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="titulo-secao mb-0">
          Em curso agora{' '}
          <span className="text-xs font-normal text-texto-fraco">
            o que ainda pode virar trade
          </span>
        </h2>
        <span className="numerico text-xs text-texto-fraco">
          {emPosicao.length} em posição · {aguardando.length} aguardando
        </span>
      </div>

      <ul className="mt-4 space-y-2.5">
        {[...emPosicao, ...aguardando].map((s) => (
          <LinhaEmCurso key={s.id} sinal={s} tick={ticks[s.ativo]} />
        ))}
      </ul>
    </section>
  );
}

function LinhaEmCurso({ sinal: s, tick }: { sinal: Sinal; tick?: TickMercado }) {
  const alta = s.direcao === 'ALTA';
  const atual = tick?.preco ?? null;
  const emPosicao = s.status === 'ACIONADO';

  return (
    <li className="rounded-lg border border-borda px-3.5 py-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span
          className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${
            emPosicao ? 'bg-marca-fundo text-marca' : 'bg-superficie-topo text-texto-suave'
          }`}
        >
          {emPosicao ? 'EM POSIÇÃO' : 'AGUARDANDO'}
        </span>
        <span className="rotulo">{s.ativo}</span>
        <span className={`text-xs font-semibold ${alta ? 'text-alta' : 'text-baixa'}`}>
          {alta ? '▲ compra' : '▼ venda'}
        </span>
        <span className="text-sm text-texto-suave">{s.padraoNome}</span>

        <span className="numerico ml-auto text-xs text-texto-fraco">
          {atual === null ? 'sem preço ao vivo' : `agora ${preco(atual, s.ativo)}`}
        </span>
      </div>

      {atual === null ? (
        <p className="mt-2 text-xs text-texto-fraco">
          O preço ao vivo não está chegando — a régua abaixo precisa dele. Confira a idade do
          candle no topo da página.
        </p>
      ) : emPosicao ? (
        <Regua sinal={s} atual={atual} />
      ) : (
        <Distancia sinal={s} atual={atual} />
      )}
    </li>
  );
}

/**
 * Onde o preço está entre stop e alvo, numa posição já aberta.
 *
 * A entrada é marcada porque é o zero da conta: à esquerda dela a posição está perdendo,
 * à direita ganhando, e essa é a leitura que o operador faz antes de qualquer número.
 */
function Regua({ sinal: s, atual }: { sinal: Sinal; atual: number }) {
  const alta = s.direcao === 'ALTA';
  const piso = Math.min(s.stop, s.alvo);
  const teto = Math.max(s.stop, s.alvo);
  const faixa = teto - piso;
  const posicao = faixa > 0 ? ((atual - piso) / faixa) * 100 : 50;
  const marcaEntrada = faixa > 0 ? ((s.entrada - piso) / faixa) * 100 : 50;

  // Resultado aberto em R. Positivo = a favor. Não é lucro realizado, e o rótulo diz isso.
  const abertoR =
    s.riscoPontos > 0 ? ((alta ? atual - s.entrada : s.entrada - atual) / s.riscoPontos) : 0;

  return (
    <div className="mt-2.5">
      <div className="relative h-2 overflow-hidden rounded-full bg-superficie-alta">
        <div
          className={`absolute inset-y-0 ${abertoR >= 0 ? 'bg-alta/35' : 'bg-baixa/35'}`}
          style={{
            left: `${Math.min(posicao, marcaEntrada)}%`,
            width: `${Math.abs(posicao - marcaEntrada)}%`,
          }}
        />
        <span
          className="absolute inset-y-0 w-px bg-texto-fraco"
          style={{ left: `${clamp(marcaEntrada)}%` }}
          title={`entrada ${preco(s.entrada, s.ativo)}`}
        />
        <span
          className={`absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-fundo ${
            abertoR >= 0 ? 'bg-alta' : 'bg-baixa'
          }`}
          style={{ left: `${clamp(posicao)}%` }}
          title={`preço ${preco(atual, s.ativo)}`}
        />
      </div>

      <div className="numerico mt-1.5 flex flex-wrap justify-between gap-x-4 text-[11px] text-texto-fraco">
        <span className={alta ? 'text-baixa' : 'text-alta'}>
          {alta ? 'stop' : 'alvo'} {preco(piso, s.ativo)}
        </span>
        <span className={abertoR >= 0 ? 'text-alta' : 'text-baixa'}>
          {abertoR >= 0 ? '+' : ''}
          {abertoR.toFixed(2)}R aberto · não realizado
        </span>
        <span className={alta ? 'text-alta' : 'text-baixa'}>
          {alta ? 'alvo' : 'stop'} {preco(teto, s.ativo)}
        </span>
      </div>
    </div>
  );
}

/** Quanto falta, em R, para o preço acionar a entrada de um sinal ainda aguardando. */
function Distancia({ sinal: s, atual }: { sinal: Sinal; atual: number }) {
  const alta = s.direcao === 'ALTA';
  // Positivo = ainda falta andar até a entrada. Negativo = o preço já passou dela.
  const faltaPontos = alta ? s.entrada - atual : atual - s.entrada;
  const faltaR = s.riscoPontos > 0 ? faltaPontos / s.riscoPontos : 0;
  const passou = faltaPontos < 0;

  return (
    <div className="numerico mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs">
      <span className={passou ? 'text-marca' : 'text-texto-suave'}>
        {passou
          ? `preço já passou a entrada em ${Math.abs(faltaR).toFixed(2)}R`
          : `faltam ${faltaR.toFixed(2)}R para acionar`}
      </span>
      <span className="text-texto-fraco">
        entrada {preco(s.entrada, s.ativo)} · stop {preco(s.stop, s.ativo)} · alvo{' '}
        {preco(s.alvo, s.ativo)}
      </span>
      <span className="text-texto-fraco">R:R {s.rr.toFixed(2)}</span>
    </div>
  );
}

function clamp(pct: number): number {
  return Math.min(100, Math.max(0, pct));
}
