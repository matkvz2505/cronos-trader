import { Canvas } from '@react-three/fiber';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { resolverToken } from './cores';
import { CorredorDeCandles } from './CorredorDeCandles';
import { marcarAberturaVista } from './sessao';
import type { Vies } from './serie';

/**
 * A abertura do produto: um voo pela série, e então a tela.
 *
 * Quatro decisões governam este componente, e todas as quatro existem porque uma abertura
 * cinematográfica é encantadora na primeira vez e hostil na vigésima:
 *
 * 1. **Ela cobre espera que já existia.** O app já parava em "verificando sessão…" enquanto
 *    o token era revalidado. O filme roda ali. Não custa um milissegundo a mais do que o
 *    produto já custava — e é isso que separa uma abertura de um pedágio.
 *
 * 2. **Uma vez por sessão, não por navegação.** Quem abre isto às 10h15 num dia volátil
 *    precisa ver se há sinal, não um filme. Primeira entrada da sessão: sequência inteira.
 *    Depois: nada. A marca fica em `sessionStorage`, então fechar a aba devolve a abertura
 *    — o que é o comportamento certo, porque aí é uma sessão nova de verdade.
 *
 * 3. **Sempre pulável, e o atalho é visível.** Clique, tecla ou toque. Uma abertura que
 *    prende o usuário deixa de ser cortesia.
 *
 * 4. **`prefers-reduced-motion` recebe a arte sem o movimento.** Não é um caso de
 *    desligar tudo: quem marca essa preferência costuma ter enjoo com deslocamento de
 *    câmera, não aversão a imagem. Então a cena monta parada, num quadro escolhido, e sai
 *    numa dissolvência curta. O `index.css` já tratava movimento assim; isto segue a
 *    mesma linha em vez de inventar outra.
 */

const DURACAO_MS = 3200;
const DURACAO_REDUZIDA_MS = 700;

/** Quadro em que a composição fica mais bonita parada — usado no modo sem movimento. */
const QUADRO_PARADO = 0.82;

interface Props {
  /** Chamado quando a sequência termina (ou é pulada). */
  aoConcluir: () => void;
  /**
   * Direção do corredor. `neutro` é o padrão; ligar isto ao viés real do mercado é o que
   * transforma a abertura de enfeite em instrumento — ver `README` da pasta.
   */
  vies?: Vies;
  /** Texto de status por baixo da marca. Serve para dizer o que está sendo esperado. */
  legenda?: string;
}

/**
 * WebGL pode simplesmente não existir: GPU antiga, driver na lista de bloqueio, área de
 * trabalho remota, `--disable-gpu`. Sem esta checagem o `<Canvas>` monta, falha por dentro
 * e deixa um retângulo preto no lugar da aplicação — o pior modo de falha possível, porque
 * parece que o produto quebrou.
 */
function suportaWebGL(): boolean {
  try {
    const tela = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (tela.getContext('webgl2') || tela.getContext('webgl')),
    );
  } catch {
    return false;
  }
}

function prefereMenosMovimento(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function Cinematica({ aoConcluir, vies = 'neutro', legenda }: Props) {
  const progresso = useRef(0);
  const capa = useRef<HTMLDivElement>(null);
  const [saindo, setSaindo] = useState(false);

  // Lidos uma vez: mudar no meio da sequência só produziria um salto visual.
  const semMovimento = useMemo(prefereMenosMovimento, []);
  const temWebGL = useMemo(suportaWebGL, []);
  const duracao = semMovimento ? DURACAO_REDUZIDA_MS : DURACAO_MS;

  /**
   * Trava de uma via. É `ref` e não estado porque precisa valer **dentro do mesmo tick**:
   * o fim da linha do tempo e um clique podem cair no mesmo quadro, e um `setSaindo`
   * ainda não aplicado não barraria o segundo. Gravar a sessão dentro do updater de
   * estado seria pior ainda — o StrictMode chama updaters duas vezes de propósito, e
   * efeito colateral ali dentro é justamente o que ele existe para expor.
   */
  const encerrou = useRef(false);

  const encerrar = useCallback(() => {
    if (encerrou.current) return;
    encerrou.current = true;
    marcarAberturaVista();
    setSaindo(true);
  }, []);

  // Sem WebGL a abertura não acontece — o app entra direto. Efeito e não retorno
  // antecipado porque `aoConcluir` precisa sair de dentro do ciclo de vida do React.
  useEffect(() => {
    if (temWebGL) return;
    marcarAberturaVista();
    aoConcluir();
  }, [temWebGL, aoConcluir]);

  /** A linha do tempo. Um único rAF governa tudo, e ele escreve numa ref. */
  useEffect(() => {
    if (!temWebGL) return;

    let quadro = 0;
    let inicio = 0;

    const passo = (agora: number) => {
      if (!inicio) inicio = agora;
      const decorrido = agora - inicio;

      progresso.current = semMovimento
        ? QUADRO_PARADO
        : Math.min(decorrido / DURACAO_MS, 1);

      if (decorrido >= duracao) {
        encerrar();
        return;
      }
      quadro = requestAnimationFrame(passo);
    };

    quadro = requestAnimationFrame(passo);
    return () => cancelAnimationFrame(quadro);
  }, [temWebGL, semMovimento, duracao, encerrar]);

  /** Pular: qualquer clique, toque ou tecla. */
  useEffect(() => {
    if (!temWebGL) return;
    const pular = () => encerrar();
    window.addEventListener('keydown', pular);
    window.addEventListener('pointerdown', pular);
    return () => {
      window.removeEventListener('keydown', pular);
      window.removeEventListener('pointerdown', pular);
    };
  }, [temWebGL, encerrar]);

  /**
   * A dissolvência final é do CSS, e o `transitionend` é quem avisa o app.
   * Um `setTimeout` casado "na mão" com a duração da transição sai de sincronia no dia em
   * que alguém ajustar o CSS — e o sintoma seria um piscar entre o fim do filme e a tela.
   */
  useEffect(() => {
    if (!saindo) return;
    const elemento = capa.current;
    if (!elemento) {
      aoConcluir();
      return;
    }
    const fim = (evento: TransitionEvent) => {
      // `evento.target === elemento` não é zelo: `transitionend` BORBULHA. A saída em dois
      // tempos anima também o canvas, a marca e o "pular" — todas em `opacity`, todas
      // 260ms antes da capa. Sem esta checagem o primeiro filho a terminar encerraria a
      // abertura e revelaria o app com a cena ainda na tela, que é exatamente o defeito
      // que a saída em dois tempos existe para corrigir.
      if (evento.target === elemento && evento.propertyName === 'opacity') aoConcluir();
    };
    elemento.addEventListener('transitionend', fim);

    // Rede de segurança: se a transição não disparar (aba em segundo plano congela o
    // compositor), o app não pode ficar preso atrás de uma capa invisível.
    const resgate = window.setTimeout(aoConcluir, 900);
    return () => {
      elemento.removeEventListener('transitionend', fim);
      window.clearTimeout(resgate);
    };
  }, [saindo, aoConcluir]);

  if (!temWebGL) return null;

  return (
    <div
      ref={capa}
      className={`abertura ${saindo ? 'abertura-saindo' : ''}`}
      role="presentation"
      aria-hidden="true"
    >
      <Canvas
        camera={{ position: [0, 40, 50], fov: 58, near: 0.1, far: 700 }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        // Teto de 2 no DPR: num monitor 4K o custo por pixel triplica sem ganho visível
        // numa cena que é sobretudo cor chapada sobre preto.
        dpr={[1, 2]}
      >
        <color attach="background" args={[resolverToken('--color-fundo')]} />
        <CorredorDeCandles progresso={progresso} vies={vies} estatico={semMovimento} />
      </Canvas>

      <div className="abertura-marca">
        <p className="abertura-nome">
          Cronos <span className="text-marca">Trader</span>
        </p>
        <span className="abertura-risco" />
        <p className="abertura-legenda">{legenda ?? 'padrões de candlestick · WIN e WDO'}</p>
      </div>

      {!semMovimento && <p className="abertura-pular">clique para pular</p>}
    </div>
  );
}
