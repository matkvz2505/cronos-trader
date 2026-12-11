import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { CandidatoEntrada, DesempenhoPadrao, Varredura } from '../lib/tipos';

/**
 * Os testes do painel de alertas — a tela que decide o que o operador vê.
 *
 * O que está sendo protegido aqui não é layout, é **honestidade numérica**. Cada caso
 * abaixo corresponde a uma regra do `CLAUDE.md` que já custou um defeito real:
 *
 * - regra 6: medição é por ativo, e amostra insuficiente não vira número;
 * - "melhores estudos" tem que significar ordenação por expectância medida, não por score.
 *
 * O `api` é dublê porque o alvo do teste é a junção entre varredura e medição — subir um
 * servidor para exercitar isso testaria o servidor, não a junção.
 */

const buscar = vi.fn();

vi.mock('../lib/api', () => ({
  api: {
    get: (url: string) => buscar(url),
    comFiltros: (base: string, filtros: Record<string, unknown>) => {
      const p = new URLSearchParams();
      for (const [k, v] of Object.entries(filtros)) {
        if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
      }
      const q = p.toString();
      return q ? `${base}?${q}` : base;
    },
  },
}));

vi.mock('../lib/useSinaisAoVivo', () => ({
  useSinaisAoVivo: () => ({ abertos: [], ticks: {}, estado: 'conectado' as const }),
}));

const { AlertasDeEntrada } = await import('./AlertasDeEntrada');

function candidato(parcial: Partial<CandidatoEntrada> & { padraoId: string }): CandidatoEntrada {
  return {
    ativo: 'WDO',
    timeframe: 'M5',
    ts: '2026-09-02T10:00:00',
    hora: '10:00',
    padrao: parcial.padraoId,
    direcao: 'alta',
    forca: 0.8,
    score: 0.7,
    corte: 0.6,
    faltouScore: -0.1,
    estagio: 'aprovado',
    motivo: '',
    faltou: '',
    tendencia: 'alta',
    janelaPregao: 'manha',
    entrada: 5500,
    stop: 5490,
    alvo: 5520,
    rr: 2,
    ...parcial,
  };
}

function medicao(parcial: Partial<DesempenhoPadrao> & { padraoId: string }): DesempenhoPadrao {
  return {
    nome: parcial.padraoId,
    ocorrencias: 100,
    acertos: 55,
    taxaAcerto: 0.55,
    expectanciaLiquidaR: 0.2,
    expectanciaBrutaR: 0.34,
    custoR: 0.14,
    suficiente: true,
    ...parcial,
  };
}

function responder(varredura: Partial<Varredura>, desempenho: DesempenhoPadrao[]) {
  buscar.mockImplementation((url: string) => {
    if (url.startsWith('/mercado/vigilancia')) {
      return Promise.resolve({
        ativo: 'WDO',
        momento: '10:05',
        total: 0,
        porEstagio: {},
        aprovados: 0,
        noFio: 0,
        candidatos: [],
        ...varredura,
      } satisfies Varredura);
    }
    if (url.startsWith('/sinais/desempenho')) return Promise.resolve(desempenho);
    return Promise.reject(new Error(`url inesperada: ${url}`));
  });
}

beforeEach(() => {
  buscar.mockReset();
});

describe('AlertasDeEntrada', () => {
  /**
   * Regra 6, o defeito que já esteve no ar: a medição agregada de WIN+WDO apareceu colada
   * num alerta de WDO como se fosse a medição em WDO. O parâmetro `?ativo=` sempre
   * existiu; ninguém o usava.
   */
  it('pede a medição filtrada pelo ativo da tela', async () => {
    responder({ candidatos: [] }, []);
    render(<AlertasDeEntrada ativo="WIN" />);

    await waitFor(() => {
      const urls = buscar.mock.calls.map((c) => c[0] as string);
      expect(urls).toContainEqual(expect.stringContaining('/sinais/desempenho?ativo=WIN'));
      expect(urls).toContainEqual(expect.stringContaining('/mercado/vigilancia?ativo=WIN'));
    });
  });

  /**
   * "Baseado nos melhores estudos" precisa significar algo no código. Um padrão medido e
   * lucrativo tem que vencer um com score bruto maior porém nunca medido — senão a frase é
   * decoração.
   */
  it('ordena por expectância líquida medida, não por score', async () => {
    responder(
      {
        total: 2,
        candidatos: [
          candidato({ padraoId: 'scoreAlto', padrao: 'Score Alto', score: 0.95 }),
          candidato({ padraoId: 'medidoBom', padrao: 'Medido Bom', score: 0.62 }),
        ],
      },
      [medicao({ padraoId: 'medidoBom', expectanciaLiquidaR: 0.42 })],
    );

    render(<AlertasDeEntrada ativo="WDO" />);

    const cartoes = await screen.findAllByRole('article');
    expect(cartoes[0]).toHaveTextContent('Medido Bom');
    expect(cartoes[1]).toHaveTextContent('Score Alto');
  });

  /**
   * Amostra pequena não pode virar porcentagem. Exibir "60% de acerto" sobre 5 ocorrências
   * é apresentar ruído como evidência — exatamente o que a regra 6 proíbe.
   */
  it('não exibe taxa quando a amostra é insuficiente', async () => {
    responder(
      { total: 1, candidatos: [candidato({ padraoId: 'raro', padrao: 'Padrão Raro' })] },
      [
        medicao({
          padraoId: 'raro',
          ocorrencias: 5,
          acertos: 3,
          taxaAcerto: 0.6,
          suficiente: false,
        }),
      ],
    );

    render(<AlertasDeEntrada ativo="WDO" />);

    expect(await screen.findByText(/amostra insuficiente/i)).toBeInTheDocument();
    expect(screen.queryByText(/60%/)).not.toBeInTheDocument();
  });

  it('admite quando o padrão nunca foi medido no ativo', async () => {
    responder(
      { total: 1, candidatos: [candidato({ padraoId: 'novo', padrao: 'Padrão Novo' })] },
      [],
    );

    render(<AlertasDeEntrada ativo="WDO" />);

    expect(await screen.findByText(/ainda não foi medido neste ativo/i)).toBeInTheDocument();
  });

  /**
   * Nenhuma entrada é o estado mais comum do dia — 99,1% das detecções são recusadas. A
   * tela precisa dizer isso como comportamento normal, não como falha.
   */
  it('explica o vazio como comportamento esperado', async () => {
    responder({ total: 37, candidatos: [] }, []);

    render(<AlertasDeEntrada ativo="WDO" />);

    expect(await screen.findByText(/nenhuma entrada agora/i)).toBeInTheDocument();
    expect(screen.getByText(/recusou todas/i)).toBeInTheDocument();
  });

  /** Recusados por pouco aparecem, mas separados e com o motivo — nunca misturados. */
  it('separa os recusados no fio e mostra o que faltou', async () => {
    responder(
      {
        total: 2,
        candidatos: [
          candidato({
            padraoId: 'quaseLa',
            padrao: 'Quase Lá',
            estagio: 'score',
            faltouScore: 0.02,
            motivo: 'confluência insuficiente',
          }),
        ],
      },
      [],
    );

    render(<AlertasDeEntrada ativo="WDO" />);

    expect(await screen.findByText(/no fio/i)).toBeInTheDocument();
    expect(screen.getByText(/confluência insuficiente/i)).toBeInTheDocument();
    expect(screen.getByText(/0\.020 de score/i)).toBeInTheDocument();
  });

  it('sobrevive à medição fora do ar sem derrubar os alertas', async () => {
    buscar.mockImplementation((url: string) => {
      if (url.startsWith('/mercado/vigilancia')) {
        return Promise.resolve({
          ativo: 'WDO',
          momento: '10:05',
          total: 1,
          porEstagio: {},
          aprovados: 1,
          noFio: 0,
          candidatos: [candidato({ padraoId: 'x', padrao: 'Padrão X' })],
        } satisfies Varredura);
      }
      return Promise.reject(new Error('banco fora'));
    });

    render(<AlertasDeEntrada ativo="WDO" />);

    // O alerta continua na tela; só a medição fica marcada como ausente.
    expect(await screen.findByText('Padrão X')).toBeInTheDocument();
    expect(screen.getByText(/ainda não foi medido neste ativo/i)).toBeInTheDocument();
  });
});
