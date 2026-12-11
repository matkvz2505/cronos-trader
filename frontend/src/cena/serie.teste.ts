import { describe, expect, it } from 'vitest';

import { gerarSerie, type Vela } from './serie';

/**
 * A série da abertura não é dado de mercado, mas tem contrato — e cada item aqui existe
 * porque quebrá-lo produz um defeito visível na tela, não uma abstração.
 */

function deslocamentoLiquido(velas: Vela[]): number {
  const primeira = velas[0];
  const ultima = velas[velas.length - 1];
  if (!primeira || !ultima) throw new Error('série vazia');
  return ultima.fechamento - primeira.abertura;
}

describe('gerarSerie', () => {
  it('respeita a quantidade pedida', () => {
    expect(gerarSerie({ quantidade: 120 })).toHaveLength(120);
    expect(gerarSerie({ quantidade: 1 })).toHaveLength(1);
  });

  it('é determinística: mesma semente, mesma série', () => {
    const a = gerarSerie({ quantidade: 80, semente: 42 });
    const b = gerarSerie({ quantidade: 80, semente: 42 });
    expect(a).toEqual(b);
  });

  it('sementes diferentes produzem séries diferentes', () => {
    const a = gerarSerie({ quantidade: 80, semente: 42 });
    const b = gerarSerie({ quantidade: 80, semente: 43 });
    expect(a).not.toEqual(b);
  });

  /**
   * A câmera é escrita em números fixos (`ALTURA_INICIAL`, `Z_FINAL`…) e só pode ser
   * assim porque a série sempre ocupa a mesma caixa. Se a normalização quebrar, o
   * enquadramento quebra junto — e o sintoma na tela é a série sair do quadro, não um
   * erro.
   */
  it('normaliza a altura para a caixa que a câmera espera', () => {
    for (const semente of [1, 7, 20260902, 999999]) {
      const velas = gerarSerie({ quantidade: 260, semente });
      const maxima = Math.max(...velas.map((v) => v.maxima));
      const minima = Math.min(...velas.map((v) => v.minima));

      expect(maxima - minima).toBeCloseTo(26, 5);
      // Centrada em zero: a câmera aponta para a altura da série, não para um offset.
      expect(Math.abs((maxima + minima) / 2)).toBeLessThan(1e-9);
    }
  });

  it('mantém pavios fora do corpo', () => {
    const velas = gerarSerie({ quantidade: 400, semente: 7 });
    for (const vela of velas) {
      const topo = Math.max(vela.abertura, vela.fechamento);
      const base = Math.min(vela.abertura, vela.fechamento);
      expect(vela.maxima).toBeGreaterThanOrEqual(topo - 1e-9);
      expect(vela.minima).toBeLessThanOrEqual(base + 1e-9);
    }
  });

  it('marca a direção de acordo com abertura e fechamento', () => {
    const velas = gerarSerie({ quantidade: 300, semente: 11 });
    for (const vela of velas) {
      expect(vela.alta).toBe(vela.fechamento >= vela.abertura);
    }
    // Uma série neutra não pode sair toda de uma cor só — seria sinal de que a direção
    // não está sendo calculada e sim herdada.
    const altas = velas.filter((v) => v.alta).length;
    expect(altas).toBeGreaterThan(velas.length * 0.3);
    expect(altas).toBeLessThan(velas.length * 0.7);
  });

  it('indexa em sequência a partir de zero', () => {
    const velas = gerarSerie({ quantidade: 50, semente: 3 });
    expect(velas.map((v) => v.indice)).toEqual([...Array(50).keys()]);
  });

  /**
   * **O teste que mede se o recurso existe de verdade.**
   *
   * `vies` só se justifica se um corredor de touro for visivelmente diferente de um de
   * urso. Como cada série é um sorteio, medir uma só não diz nada — a comparação é entre
   * as MÉDIAS de muitas sementes. Se este teste falhar, o parâmetro está sendo engolido
   * pelo ruído e a promessa de "voar por um mercado de alta" é falsa na tela.
   */
  it('o viés domina o ruído ao longo da série', () => {
    const sementes = Array.from({ length: 60 }, (_, i) => i * 1013 + 17);

    const media = (vies: 'touro' | 'urso' | 'neutro') =>
      sementes.reduce(
        (soma, semente) =>
          soma + deslocamentoLiquido(gerarSerie({ quantidade: 260, semente, vies })),
        0,
      ) / sementes.length;

    const touro = media('touro');
    const urso = media('urso');
    const neutro = media('neutro');

    expect(touro).toBeGreaterThan(0);
    expect(urso).toBeLessThan(0);
    expect(touro).toBeGreaterThan(neutro);
    expect(neutro).toBeGreaterThan(urso);

    // Separação com folga: não basta o sinal estar certo na média, a diferença precisa
    // ser grande o suficiente para o olho ver numa única passada.
    expect(touro - urso).toBeGreaterThan(12);
  });

  /**
   * Um corredor de touro precisa parecer de touro na maioria das vezes, não na média de
   * sessenta. Este é o teste que fala pelo usuário: ele vê UMA série.
   */
  it('acerta a direção na maioria das sementes individuais', () => {
    const sementes = Array.from({ length: 60 }, (_, i) => i * 7919 + 5);

    const acertos = sementes.filter(
      (semente) => deslocamentoLiquido(gerarSerie({ quantidade: 260, semente, vies: 'touro' })) > 0,
    ).length;

    expect(acertos / sementes.length).toBeGreaterThan(0.75);
  });
});
