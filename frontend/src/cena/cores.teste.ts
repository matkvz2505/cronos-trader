import { afterEach, describe, expect, it, vi } from 'vitest';

import { paletaDoGrafico, resolverToken } from './cores';

/**
 * O contrato da ponte de cores: **sempre `#rrggbb`, nunca a string original.**
 *
 * Em 02/09/2026 esta função devolvia `oklch(0.145 0.014 265)` e a abertura 3D inteira saiu
 * branca — névoa, velas, tudo — sem um único erro no console. `new THREE.Color('oklch(…)')`
 * não entende a string, deixa a cor no padrão (branco) e segue em frente.
 *
 * A crença errada era que `ctx.fillStyle` normaliza qualquer cor para hex. Ele normaliza as
 * legadas; para as funções modernas o Chromium devolve `oklch(...)` intacto. `tsc`, build e
 * testes em jsdom passavam todos — jsdom não tem canvas, então caía na tabela de reserva,
 * que é hex, e o teste "passava" pelo motivo errado.
 *
 * Por isso o dublê abaixo **imita o Chromium de propósito**: o setter de `fillStyle` guarda
 * a string como veio. Se alguém voltar a ler `fillStyle` em vez de rasterizar, estes testes
 * quebram na hora, sem precisar de GPU.
 */

/** Contexto 2D falso que reproduz o comportamento real do Chromium com OKLCH. */
function contextoFalso(pixel: [number, number, number, number] = [23, 25, 33, 255]) {
  let estilo = '#000000';
  return {
    get fillStyle() {
      return estilo;
    },
    set fillStyle(valor: string) {
      // O ponto da armadilha: nada de conversão para hex. Guarda como chegou.
      estilo = valor;
    },
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    getImageData: () => ({ data: Uint8ClampedArray.from(pixel) }),
  };
}

function instalarCanvas(ctx: unknown) {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    ctx as unknown as CanvasRenderingContext2D,
  );
}

function instalarToken(valor: string) {
  vi.spyOn(window, 'getComputedStyle').mockReturnValue({
    getPropertyValue: () => valor,
  } as unknown as CSSStyleDeclaration);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('resolverToken', () => {
  it('devolve hex mesmo quando o canvas ecoa OKLCH de volta — o bug da tela branca', () => {
    instalarToken('oklch(14.5% .014 265)');
    instalarCanvas(contextoFalso([23, 25, 33, 255]));

    const cor = resolverToken('--color-fundo');

    expect(cor).toBe('#171921');
    expect(cor).not.toMatch(/oklch/);
  });

  it('nunca devolve algo que o THREE.Color não parseia', () => {
    instalarToken('oklch(78% .155 172)');
    instalarCanvas(contextoFalso([61, 219, 180, 255]));

    for (const token of ['--color-alta', '--color-baixa', '--color-marca']) {
      expect(resolverToken(token)).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('cai na reserva quando o pixel sai transparente (cor aceita mas não pintada)', () => {
    instalarToken('oklch(78% .155 172)');
    instalarCanvas(contextoFalso([0, 0, 0, 0]));

    // Devolver #000000 aqui seria pior que a reserva: preto sobre preto some da cena.
    expect(resolverToken('--color-alta')).toBe('#3ddbb4');
  });

  it('cai na reserva quando o token não existe no CSS', () => {
    instalarToken('');
    instalarCanvas(contextoFalso());

    expect(resolverToken('--color-fundo')).toBe('#0b0d14');
  });

  it('cai na reserva quando não há contexto 2d', () => {
    instalarToken('oklch(78% .155 172)');
    instalarCanvas(null);

    expect(resolverToken('--color-baixa')).toBe('#ff7a86');
  });

  it('não lança quando o navegador nega tudo', () => {
    vi.spyOn(window, 'getComputedStyle').mockImplementation(() => {
      throw new Error('sem CSSOM');
    });

    expect(() => resolverToken('--color-fundo')).not.toThrow();
    expect(resolverToken('--color-fundo')).toBe('#0b0d14');
  });
});

describe('paletaDoGrafico', () => {
  it('entrega as cores de direção em hex para o lightweight-charts', () => {
    instalarToken('oklch(70% .19 12)');
    instalarCanvas(contextoFalso([242, 101, 122, 255]));

    const paleta = paletaDoGrafico();

    expect(paleta.alta).toMatch(/^#[0-9a-f]{6}$/);
    expect(paleta.baixa).toMatch(/^#[0-9a-f]{6}$/);
    expect(paleta.marca).toMatch(/^#[0-9a-f]{6}$/);
    // Os véus continuam literais: são opacidade sobre o fundo, não matiz do design system.
    expect(paleta.grade).toMatch(/^rgba\(/);
  });
});
