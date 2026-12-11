/**
 * Preparo do ambiente de teste do front.
 *
 * O jsdom não é um navegador: ele para bem antes de WebGL, de `matchMedia` e de
 * `requestAnimationFrame` com relógio de verdade. Cada remendo aqui existe porque a
 * ausência correspondente derruba um teste com uma mensagem que não aponta para a causa —
 * `matchMedia is not a function` no meio de um teste de série de candles, por exemplo.
 */
import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

// Desmonta o que ficou entre testes. Sem isto, dois testes que renderizam o mesmo
// componente disputam o mesmo DOM e o segundo encontra dois nós onde espera um.
afterEach(() => {
  cleanup();
});

/**
 * `matchMedia` não existe no jsdom.
 *
 * O padrão devolve `matches: false` — ou seja, "não prefere movimento reduzido", que é o
 * caminho principal do produto. Um teste que precise do caminho reduzido sobrescreve.
 */
if (!window.matchMedia) {
  window.matchMedia = ((consulta: string) => ({
    matches: false,
    media: consulta,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

/**
 * O canvas do jsdom não implementa `getContext`, e ele é o que a ponte de cores usa para
 * converter OKLCH. Sem contexto a ponte cai na tabela de reserva — que é exatamente o
 * comportamento que queremos exercitar por padrão, e um teste específico injeta um
 * contexto falso para cobrir o caminho feliz.
 */
if (!HTMLCanvasElement.prototype.getContext) {
  HTMLCanvasElement.prototype.getContext = (() => null) as unknown as typeof HTMLCanvasElement.prototype.getContext;
}

// `requestAnimationFrame` existe no jsdom moderno, mas com temporização própria. Deixar
// explícito evita depender da versão instalada.
if (!globalThis.requestAnimationFrame) {
  globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number) as typeof requestAnimationFrame;
  globalThis.cancelAnimationFrame = ((id: number) => clearTimeout(id)) as typeof cancelAnimationFrame;
}

// Silencia o aviso de `act` que o React 19 emite em testes que não envolvem estado —
// ruído puro, e ele esconde falhas reais no meio da saída.
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
