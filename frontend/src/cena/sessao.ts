/**
 * Memória de sessão da abertura — deliberadamente separada da `Cinematica`.
 *
 * **Por que este arquivo existe:** o `App` precisa saber, de forma síncrona e no primeiro
 * render, se a abertura já rodou nesta sessão. Se ele importasse essa resposta de dentro
 * da `Cinematica`, o empacotador seguiria a importação e arrastaria o three.js inteiro
 * para o chunk principal — ~900 kB baixados por *todo* mundo, inclusive por quem já viu a
 * abertura e nunca mais vai montá-la nesta aba.
 *
 * Com a resposta morando aqui, o `App` pergunta de graça e só carrega a cena de verdade
 * quem de fato vai vê-la.
 */

const CHAVE = 'cronos:abertura-vista';

/** Se a sequência completa já rodou nesta sessão. */
export function aberturaJaVista(): boolean {
  try {
    return sessionStorage.getItem(CHAVE) === '1';
  } catch {
    // Navegação privada em alguns navegadores lança no acesso. Perder a memória da sessão
    // faz a abertura repetir; lançar aqui derrubaria o app inteiro. A escolha é fácil.
    return false;
  }
}

export function marcarAberturaVista(): void {
  try {
    sessionStorage.setItem(CHAVE, '1');
  } catch {
    /* ver `aberturaJaVista` */
  }
}
