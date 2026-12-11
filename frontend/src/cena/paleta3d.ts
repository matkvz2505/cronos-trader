import { Color } from 'three';

import { resolverToken } from './cores';

/**
 * A metade da ponte de cores que fala three.js.
 *
 * **Separada de `cores.ts` por peso, não por organização.** Todo módulo que importa daqui
 * arrasta o three para o seu chunk. Enquanto `corDoToken` morava junto de `resolverToken`,
 * o `GraficoAoVivo` — que é 2D e está no caminho crítico da primeira tela — puxava os
 * ~700 kB do three só para pintar uma vela de ciano. O bundle principal saltou de 322 kB
 * para 1.022 kB sem nada em 3D aparecer na tela.
 *
 * Quem importa este arquivo tem que estar atrás de `lazy()`.
 */

export function corDoToken(token: string): Color {
  return new Color(resolverToken(token));
}

/** As cores da cena, lidas uma vez por montagem. */
export interface PaletaDaCena {
  alta: Color;
  altaForte: Color;
  baixa: Color;
  baixaForte: Color;
  marca: Color;
  fundo: Color;
  grade: Color;
}

export function lerPaleta(): PaletaDaCena {
  return {
    alta: corDoToken('--color-alta'),
    altaForte: corDoToken('--color-alta-forte'),
    baixa: corDoToken('--color-baixa'),
    baixaForte: corDoToken('--color-baixa-forte'),
    marca: corDoToken('--color-marca'),
    fundo: corDoToken('--color-fundo'),
    grade: corDoToken('--color-borda'),
  };
}
