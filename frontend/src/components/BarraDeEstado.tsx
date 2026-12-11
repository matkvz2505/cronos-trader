import { preco, variacaoPercentual } from '../lib/formato';
import { idadeDe, useRelogio } from '../lib/useRelogio';
import type { Ativo, TickMercado } from '../lib/tipos';

const ATIVOS: Ativo[] = ['WIN', 'WDO'];

/** Acima disso a leitura deixa de ser "ao vivo" — três candles de 5 minutos. */
const MINUTOS_PARA_DADO_VELHO = 15;

const PREGAO_ABRE = 9;
const PREGAO_FECHA = 18;

/**
 * A primeira linha da tela: o mercado está aberto, os dados estão chegando, por ativo.
 *
 * Existe porque a pergunta que o operador faz diante de uma tela parada não é "quais foram
 * os alertas" — é **"está quebrado ou é o mercado que está quieto?"**. Sem responder isso,
 * qualquer painel abaixo é lido com desconfiança.
 *
 * Quando falta dado, a causa é uma de duas e a tela diz qual: **pregão fechado** ou
 * **terminal MT5 não aberto**. Nunca instrua a rodar comando de coleta — o coletor é uma
 * tarefa agendada do Windows que sobe sozinha às 08h55 e coleta das 9h às 18h. Uma tela
 * que manda rodar `.\cronos.ps1 coletor` ensina um procedimento que não existe mais e que,
 * executado, cria um segundo coletor concorrendo com o agendado.
 *
 * A idade do candle é calculada **aqui**, com relógio próprio, e não lida de
 * `tick.idadeMinutos`. O campo do servidor é correto no instante em que foi enviado e
 * congela depois: se o WebSocket cair, ele fica parado em "2 min" para sempre — a tela
 * passaria a mentir sobre frescor exatamente na situação em que o número existe para
 * denunciar. Idade que corre sozinha denuncia; número congelado engana.
 */
export function BarraDeEstado({
  estado,
  ticks,
  ativoSelecionado,
  aoSelecionar,
}: {
  estado: 'conectando' | 'conectado' | 'desconectado';
  ticks: Partial<Record<Ativo, TickMercado>>;
  ativoSelecionado: Ativo | 'todos';
  aoSelecionar: (ativo: Ativo | 'todos') => void;
}) {
  // Um tick a cada 15s: a idade é exibida em minutos, e um relógio de 1s só gastaria
  // render para mudar nada na tela.
  const agora = useRelogio(15_000);
  const diaUtil = agora.getDay() >= 1 && agora.getDay() <= 5;
  const pregaoAberto =
    diaUtil && agora.getHours() >= PREGAO_ABRE && agora.getHours() < PREGAO_FECHA;

  return (
    <div className="cartao flex flex-wrap items-stretch gap-x-6 gap-y-3 px-4 py-3">
      <div className="flex items-center gap-2">
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            estado === 'conectado'
              ? 'bg-alta'
              : estado === 'conectando'
                ? 'animate-pulse bg-aviso'
                : 'bg-baixa'
          }`}
        />
        <div>
          <p className="rotulo">servidor</p>
          <p className="text-sm">{estado === 'conectado' ? 'recebendo' : estado}</p>
        </div>
      </div>

      <div className="border-l border-borda pl-6">
        <p className="rotulo">pregão</p>
        <p className={`text-sm ${pregaoAberto ? 'text-alta' : 'text-texto-suave'}`}>
          {pregaoAberto ? 'aberto' : 'fechado'}
        </p>
        <p className="text-[11px] text-texto-fraco">
          {pregaoAberto ? `até ${PREGAO_FECHA}h` : diaUtil ? `abre ${PREGAO_ABRE}h` : 'fim de semana'}
        </p>
      </div>

      {/* Cada ativo é também o filtro do feed abaixo: clicar isola, clicar de novo solta. */}
      {ATIVOS.map((ativo) => (
        <button
          key={ativo}
          onClick={() => aoSelecionar(ativoSelecionado === ativo ? 'todos' : ativo)}
          className={`-my-1 rounded-lg border px-3 py-1 text-left transition-colors ${
            ativoSelecionado === ativo
              ? 'border-marca/50 bg-marca-fundo/40'
              : 'border-transparent hover:border-borda'
          }`}
          title={
            ativoSelecionado === ativo
              ? 'clique para ver os dois ativos'
              : `ver só ${ativo} no feed abaixo`
          }
        >
          <PainelAtivo ativo={ativo} tick={ticks[ativo]} pregaoAberto={pregaoAberto} agora={agora} />
        </button>
      ))}
    </div>
  );
}

function PainelAtivo({
  ativo,
  tick,
  pregaoAberto,
  agora,
}: {
  ativo: Ativo;
  tick?: TickMercado;
  pregaoAberto: boolean;
  agora: Date;
}) {
  const variacao = tick?.variacaoDia ?? null;

  // `tick.ts` é relógio de parede do pregão rotulado como UTC — `idadeDe` sabe disso
  // quando recebe uma string. Ver a nota de fuso em `useRelogio.ts`.
  const minutos =
    tick?.ts == null
      ? null
      : Math.max(
          0,
          (agora.getTime() - agora.getTimezoneOffset() * 60_000 - new Date(tick.ts).getTime()) /
            60_000,
        );
  const velho = minutos === null || minutos > MINUTOS_PARA_DADO_VELHO;

  return (
    <>
      <p className="rotulo">{ativo}</p>
      <p className="numerico text-sm">
        {tick?.preco == null ? (
          <span className="text-texto-fraco">sem dado</span>
        ) : (
          <>
            {preco(tick.preco, ativo)}
            {/* `variacaoPercentual` no lugar de `percentual(variacao / 100)`: o `/100`
                compensava uma escala errada sem dizer isso em lugar nenhum, e a tela de
                Mercado copiou a linha sem ele — publicando 4,8% onde o mercado andou
                0,05%. A escala agora está no nome da função. */}
            {variacao !== null && (
              <span className={`ml-1.5 ${variacao >= 0 ? 'text-alta' : 'text-baixa'}`}>
                {variacaoPercentual(variacao, 2)}
              </span>
            )}
          </>
        )}
      </p>
      <p className={`text-[11px] ${velho ? 'text-aviso' : 'text-texto-fraco'}`}>
        {tick?.ts == null
          ? 'nenhum candle no banco'
          : velho
            ? pregaoAberto
              ? `candle ${idadeDe(tick.ts, agora)} — o MetaTrader 5 precisa estar aberto`
              : `candle ${idadeDe(tick.ts, agora)} — pregão fechado`
            : `candle ${idadeDe(tick.ts, agora)}`}
      </p>
    </>
  );
}
