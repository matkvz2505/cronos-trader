import { useEffect, useRef, useState } from 'react';

/**
 * Se um elemento está de fato sendo visto: na viewport **e** com a aba em primeiro plano.
 *
 * **Por que isto existe:** este produto fica aberto o pregão inteiro, nove horas por dia,
 * quase sempre numa aba entre outras. Um canvas WebGL que renderiza a 60fps sem parar
 * gasta GPU e bateria durante todo esse tempo para desenhar uma cena que ninguém está
 * olhando — e num notebook isso é a diferença entre o ventilador ligado o dia todo ou não.
 *
 * As duas condições são necessárias e nenhuma sozinha basta: o `IntersectionObserver` não
 * sabe que a aba foi para segundo plano (o elemento continua "na viewport" de uma página
 * que ninguém vê), e o `visibilitychange` não sabe que o usuário rolou a página para longe
 * do canvas.
 */
export function useVisivel<T extends Element>(): [React.RefObject<T | null>, boolean] {
  const alvo = useRef<T>(null);
  const [naTela, setNaTela] = useState(false);
  const [abaAtiva, setAbaAtiva] = useState(() => !document.hidden);

  useEffect(() => {
    const elemento = alvo.current;
    if (!elemento) return;

    // Sem `IntersectionObserver` (navegador antigo, jsdom nos testes) a resposta honesta é
    // "assuma visível": desligar a animação por falta de uma API de medição seria trocar
    // um defeito de consumo por um defeito de produto.
    if (typeof IntersectionObserver === 'undefined') {
      setNaTela(true);
      return;
    }

    const observador = new IntersectionObserver(
      (entradas) => {
        const entrada = entradas[0];
        if (entrada) setNaTela(entrada.isIntersecting);
      },
      // Margem generosa: começa a desenhar um pouco antes de entrar no quadro, para que a
      // cena já esteja composta quando o olho chegar nela em vez de aparecer parada e só
      // então começar a se mover.
      { rootMargin: '200px' },
    );

    observador.observe(elemento);
    return () => observador.disconnect();
  }, []);

  useEffect(() => {
    const aoTrocar = () => setAbaAtiva(!document.hidden);
    document.addEventListener('visibilitychange', aoTrocar);
    return () => document.removeEventListener('visibilitychange', aoTrocar);
  }, []);

  return [alvo, naTela && abaAtiva];
}
