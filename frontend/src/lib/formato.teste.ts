import { describe, expect, it } from 'vitest';

import { idadeLegivel, percentual, variacaoPercentual } from './formato';
import { motivoDeDadoVelho, pregaoEstaAberto } from './pregao';

/**
 * As duas funções de porcentagem existem **porque as escalas são diferentes**, e confundi-las
 * publicou "4,8%" onde o mercado tinha andado 0,05% — um erro de cem vezes numa tela de
 * decisão financeira, com toda a cara de número legítimo.
 */
describe('escalas de porcentagem', () => {
  it('percentual recebe fração', () => {
    expect(percentual(0.42)).toBe('42.0%');
    expect(percentual(0.0005, 2)).toBe('0.05%');
  });

  it('variacaoPercentual recebe pontos percentuais e não multiplica', () => {
    expect(variacaoPercentual(0.05)).toBe('+0.05%');
    expect(variacaoPercentual(-0.18)).toBe('-0.18%');
  });

  /** A trava literal do defeito de 02/09/2026. */
  it('0,05 de variação nunca vira 5% nem 4,8%', () => {
    const saida = variacaoPercentual(0.05);
    expect(saida).not.toContain('5.00%');
    expect(saida).not.toContain('4.8');
    expect(saida).toBe('+0.05%');
  });

  it('sinal explícito na variação, porque +0,05% lê diferente de 0,05%', () => {
    expect(variacaoPercentual(1.2)).toMatch(/^\+/);
    expect(variacaoPercentual(0)).toBe('+0.00%');
  });

  it('nulo vira travessão nas duas', () => {
    expect(percentual(null)).toBe('—');
    expect(variacaoPercentual(undefined)).toBe('—');
  });
});

/**
 * "467 horas" é correto e inútil. A barra de estado já dizia "há 19d" enquanto o aviso ao
 * lado dizia "467 horas" — dois textos para o mesmo fato, na mesma tela.
 */
describe('idadeLegivel', () => {
  it('usa minutos abaixo de uma hora', () => {
    expect(idadeLegivel(12)).toBe('12 minutos');
    expect(idadeLegivel(59)).toBe('59 minutos');
  });

  it('usa horas até dois dias', () => {
    expect(idadeLegivel(60)).toBe('1 horas');
    expect(idadeLegivel(300)).toBe('5 horas');
  });

  it('vira dias quando passa de 48 horas — o caso dos 467', () => {
    expect(idadeLegivel(467 * 60)).toBe('19 dias');
    expect(idadeLegivel(1440)).toBe('24 horas');
    expect(idadeLegivel(3 * 1440)).toBe('3 dias');
  });
});

/**
 * O aviso de dado velho afirmava "com o pregão aberto…" sempre, inclusive de madrugada num
 * domingo, ao lado de uma barra de estado dizendo "fechado". Duas afirmações contraditórias
 * na mesma tela destroem a confiança no resto dela.
 */
describe('pregão', () => {
  const em = (iso: string) => new Date(iso);

  it('aberto em dia útil dentro do horário', () => {
    expect(pregaoEstaAberto(em('2026-09-02T10:30:00'))).toBe(true);
    expect(pregaoEstaAberto(em('2026-09-02T09:00:00'))).toBe(true);
    expect(pregaoEstaAberto(em('2026-09-02T17:59:00'))).toBe(true);
  });

  it('fechado antes de abrir, depois de fechar e no fim de semana', () => {
    expect(pregaoEstaAberto(em('2026-09-02T08:59:00'))).toBe(false);
    expect(pregaoEstaAberto(em('2026-09-02T18:00:00'))).toBe(false);
    expect(pregaoEstaAberto(em('2026-09-02T02:15:00'))).toBe(false);
    expect(pregaoEstaAberto(em('2026-09-05T11:00:00'))).toBe(false); // sábado
    expect(pregaoEstaAberto(em('2026-09-06T11:00:00'))).toBe(false); // domingo
  });

  it('o motivo do dado velho acompanha o estado do pregão', () => {
    expect(motivoDeDadoVelho(em('2026-09-02T10:30:00'))).toMatch(/MetaTrader 5 está fechado/);
    expect(motivoDeDadoVelho(em('2026-09-02T02:15:00'))).toMatch(/pregão está fechado/);
  });

  /** Nenhuma tela pode mandar o operador rodar comando: o coletor é tarefa agendada. */
  it('nunca instrui a rodar comando de coleta', () => {
    for (const hora of ['2026-09-02T10:30:00', '2026-09-02T02:15:00']) {
      expect(motivoDeDadoVelho(em(hora))).not.toMatch(/cronos\.ps1|coletor\b.*rod/i);
    }
  });
});
