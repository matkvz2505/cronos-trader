import { InstancedMesh, Mesh } from 'three';
import { describe, expect, it } from 'vitest';

// `?raw` do Vite em vez de `node:fs`: o tsconfig deste projeto é de navegador
// (`types: ["vite/client"]`) e não conhece os módulos do Node. O `vite/client` já declara
// `*?raw`, então isto typecheck sem arrastar `@types/node` para um app de front.
import fonteCorredor from './CorredorDeCandles.tsx?raw';
import fonteCenaDoDia from './CenaDoDia.tsx?raw';

/**
 * Como o three trata `null` onde espera geometria — medido, não suposto.
 *
 * Este arquivo começou com uma hipótese minha sobre a tela preta de 02/09/2026: que
 * `args={[null!, null!, count]}` no `<instancedMesh>` derrubava o construtor, porque
 * parâmetro default do JavaScript só dispara com `undefined` e o `Mesh` faz
 * `updateMorphTargets()` lendo `geometry.morphAttributes`.
 *
 * **O teste reprovou a hipótese.** O `InstancedMesh` sobrescreve `updateMorphTargets()`
 * com um corpo vazio, então o `null` atravessa o construtor sem barulho. A causa da tela
 * preta era outra — e sem escrever isto eu teria "corrigido" o produto com uma explicação
 * inventada e seguido em frente achando que sabia.
 *
 * O que sobrou aqui vale por dois motivos: registra o comportamento real do three para
 * quem investigar isto de novo, e mantém `undefined` no código — que continua sendo o certo,
 * porque um `null` só não explode enquanto o R3F conseguir anexar a geometria filha.
 */
describe('construção de InstancedMesh com null', () => {
  it('atravessa o construtor: o InstancedMesh anula o updateMorphTargets do Mesh', () => {
    expect(() => new InstancedMesh(null as never, null as never, 4)).not.toThrow();
  });

  /** O `Mesh` comum não tem essa sorte — é de onde veio a hipótese, e nele ela procede. */
  it('no Mesh comum, null realmente derruba o construtor', () => {
    expect(() => new Mesh(null as never, null as never)).toThrow();
  });

  it('undefined aciona os defaults e é o que o código deve usar', () => {
    const malha = new InstancedMesh(undefined, undefined, 4);
    expect(malha.geometry).toBeDefined();
    expect(malha.count).toBe(4);
  });
});

/**
 * Guarda de código-fonte.
 *
 * `null!` cala o TypeScript — o `!` é literalmente uma promessa de que aquilo não é nulo —
 * então `tsc` e build passam sem reclamar. Como o compilador é cego para isto e não há
 * teste de runtime possível sem GPU, a única barreira é olhar o texto do arquivo.
 */
describe('as cenas não passam null para args', () => {
  const cenas: [string, string][] = [
    ['CorredorDeCandles.tsx', fonteCorredor],
    ['CenaDoDia.tsx', fonteCenaDoDia],
  ];

  for (const [arquivo, fonte] of cenas) {
    it(`${arquivo} usa undefined em args de instancedMesh`, () => {
      expect(fonte).not.toMatch(/args=\{\[\s*null/);
      expect(fonte).toMatch(/args=\{\[undefined, undefined,/);
    });
  }
});
