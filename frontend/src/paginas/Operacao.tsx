import { useSearchParams } from 'react-router-dom';

import { AlertasDeEntrada } from '../components/AlertasDeEntrada';
import { BarraDeEstado } from '../components/BarraDeEstado';
import { EmCurso } from '../components/EmCurso';
import { GraficoAoVivo } from '../components/GraficoAoVivo';
import { Alerta } from '../components/ui';
import { idadeLegivel } from '../lib/formato';
import { motivoDeDadoVelho } from '../lib/pregao';
import type { Ativo } from '../lib/tipos';
import { useSinaisAoVivo } from '../lib/useSinaisAoVivo';

/**
 * A tela de operação. **Quatro blocos, e nenhum a mais.**
 *
 * A versão anterior (`Sala`) empilhava nove painéis — veredito, gráfico, em curso, régua,
 * vigilância, acompanhamento, leitura da IA, contas, níveis, estrutura e o extrato do dia.
 * Cada um se justificava sozinho, e é assim que uma tela morre: ninguém adiciona um painel
 * inútil, adiciona-se o décimo painel útil. O resultado era o gráfico ao vivo na posição
 * dois de nove, e a decisão do operador enterrada sob material de auditoria.
 *
 * O que sobrou responde a uma pergunta só — *o que eu faço agora?*:
 *
 * 1. **Onde o preço está** — a barra de estado, uma linha.
 * 2. **O que o preço está fazendo** — o gráfico ao vivo, dominante.
 * 3. **Onde pode entrar** — os alertas, ordenados pelo que foi medido.
 * 4. **O que já está correndo** — as posições vivas.
 *
 * O material de auditoria não foi apagado: régua, contas por timeframe, estrutura e
 * narrativa da IA continuam existindo como componentes e voltam quando houver uma tela que
 * responda a pergunta *deles* — que é "por que eu deveria acreditar nisto?", e essa
 * pergunta não se faz com o pregão correndo.
 */
export function Operacao() {
  // O ativo é query e não rota: sempre foi um parâmetro da mesma tela. `/sala/win` e
  // `/sala/wdo` como destinos separados gastavam dois itens de menu e recarregavam a
  // página inteira para trocar de mercado.
  const [busca, setBusca] = useSearchParams();
  const ativo = (busca.get('ativo')?.toUpperCase() === 'WIN' ? 'WIN' : 'WDO') as Ativo;

  const { abertos, ticks, estado } = useSinaisAoVivo();
  const sinaisDoAtivo = abertos.filter((s) => s.ativo === ativo);
  const tick = ticks[ativo];

  /**
   * Aviso de dado velho, derivado do tick em vez de uma chamada própria.
   *
   * A `Sala` pedia `/mercado/raciocinio` só para ler `dadosFrescos`. A idade do candle já
   * chega no tick pelo WebSocket, e é a mesma informação — uma requisição a menos por
   * virada de candle, com a mesma proteção.
   *
   * A proteção não é opcional: sem ela a tela apresenta o mercado de três horas atrás com
   * a mesma cara do mercado de agora.
   */
  const idade = tick?.idadeMinutos ?? null;
  const dadoVelho = idade !== null && idade > 10;

  return (
    <div className="space-y-5">
      {/*
        `h1` invisível e não ausente. A auditoria de acessibilidade apontou que a tela não
        tinha nenhum — o leitor de tela abre num documento sem título e o buscador não sabe
        do que a página trata. Um título visível seria ruído: a barra de estado logo abaixo
        já diz o ativo e o estado, e repetir isso em corpo 24 gastaria a altura mais cara da
        tela. `sr-only` resolve os dois lados sem custar um pixel.
      */}
      <h1 className="sr-only">Operação — gráfico ao vivo e alertas de entrada, {ativo}</h1>

      <BarraDeEstado
        estado={estado}
        ticks={ticks}
        ativoSelecionado={ativo}
        aoSelecionar={(novo) => setBusca({ ativo: novo === 'todos' ? 'WDO' : novo }, { replace: true })}
      />

      {dadoVelho && (
        <Alerta tom="aviso">
          {/*
            O motivo é calculado, não afirmado. A primeira versão dizia "com o pregão aberto…"
            sempre — inclusive às duas da manhã de um domingo, ao lado de uma barra de estado
            que dizia "fechado". Duas afirmações contraditórias na mesma tela destroem a
            confiança no resto dela, mesmo quando o resto está certo.
          */}
          <strong>Esta tela não é o mercado agora.</strong> O candle mais recente tem{' '}
          {idadeLegivel(idade)}. Tudo abaixo descreve aquele instante, não este.{' '}
          {motivoDeDadoVelho(new Date())}
        </Alerta>
      )}

      <GraficoAoVivo ativo={ativo} sinais={sinaisDoAtivo} tick={tick} />

      <AlertasDeEntrada ativo={ativo} />

      <EmCurso sinais={sinaisDoAtivo} ticks={ticks} />
    </div>
  );
}
