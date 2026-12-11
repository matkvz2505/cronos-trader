/**
 * O horário do pregão, num lugar só.
 *
 * Estava embutido na `BarraDeEstado`, e a tela de Operação precisou da mesma resposta para
 * decidir o texto do aviso de dado velho. Sem esta extração ela teria uma segunda cópia das
 * constantes — e duas definições de "o mercado está aberto" divergem na primeira vez que
 * alguém ajustar uma delas.
 *
 * O relógio é o de parede de São Paulo, e isso é premissa do produto inteiro: os containers
 * sobem com `TZ: America/Sao_Paulo` e o `ts` do candle é relógio de pregão, não instante
 * absoluto. Ver a seção de fuso no `CLAUDE.md`.
 */

const ABRE = 9;
const FECHA = 18;

export function pregaoEstaAberto(agora: Date): boolean {
  const diaUtil = agora.getDay() >= 1 && agora.getDay() <= 5;
  return diaUtil && agora.getHours() >= ABRE && agora.getHours() < FECHA;
}

/**
 * Por que a tela está sem dado fresco — a pergunta que o operador realmente faz.
 *
 * São exatamente duas causas possíveis, e a tela precisa dizer qual. **Nunca** instrua a
 * rodar comando de coleta: o coletor é tarefa agendada do Windows que sobe sozinha às
 * 08h55, e um segundo processo manual concorreria com ela.
 */
export function motivoDeDadoVelho(agora: Date): string {
  return pregaoEstaAberto(agora)
    ? 'Com o pregão aberto, isto quase sempre significa que o MetaTrader 5 está fechado — abra o terminal e a coleta religa sozinha em até um minuto.'
    : 'O pregão está fechado. A coleta reinicia sozinha às 9h em dia útil.';
}
