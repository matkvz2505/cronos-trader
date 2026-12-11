import { useFrame, useThree } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import { Color, InstancedMesh, MathUtils, Object3D } from 'three';

import { lerPaleta } from './paleta3d';
import { gerarSerie, type Vela, type Vies } from './serie';

/**
 * A cena da cinemática: a câmera voa **dentro** da série, não em frente a ela.
 *
 * Por que dentro: um gráfico visto de fora é a mesma imagem que o produto já mostra o dia
 * inteiro, e repeti-la em 3D não acrescentaria nada — seria a tela de sempre, com uma
 * perspectiva por cima. O que justifica o custo de um WebGL na abertura é dar uma leitura
 * que a tela plana não dá: a de estar dentro de um mercado que se estende para trás no
 * tempo e continua além do que dá para ver. Daí o nevoeiro preto, e daí o voo terminar no
 * meio do corredor, com velas ainda sumindo à frente, em vez de parar num fim de série.
 *
 * As duas fileiras laterais são paralaxe. Sem elas o voo tem profundidade mas não tem
 * **velocidade** — só a série central passando não dá ao olho referência lateral, e o
 * movimento lê como zoom em vez de deslocamento.
 */

// --- geometria do corredor ---------------------------------------------------------
// Números casados entre si e com a curva da câmera. Mexer em `ESPACO` sem mexer na
// distância percorrida muda a sensação de velocidade, não o enquadramento.
const QUANTIDADE = 260;
const ESPACO = 3.4; // distância entre velas no eixo Z
const LARGURA = 1.9; // largura do corpo
const PAVIO = 0.16; // espessura do pavio

const QUANTIDADE_FLANCO = 200;
const DISTANCIA_FLANCO = 30; // deslocamento em X das fileiras de paralaxe

const CORPOS = QUANTIDADE + QUANTIDADE_FLANCO * 2;

// --- percurso da câmera ------------------------------------------------------------
const Z_INICIAL = 50;
const Z_FINAL = -430;
const ALTURA_INICIAL = 34; // olho bem acima da série, sobrevoando
const ALTURA_FINAL = 5.2; // olho rente ao fechamento, dentro da série

interface Props {
  /**
   * 0..1, escrito pela `Cinematica` num único rAF. Ref e não estado: a 60fps um
   * `setState` por frame re-renderizaria a árvore inteira para produzir a mesma imagem.
   */
  progresso: React.RefObject<number>;
  vies: Vies;
  /**
   * Sem movimento (`prefers-reduced-motion`): a câmera assume a pose final de uma vez em
   * vez de convergir. O amortecimento existe para suavizar deslocamento contínuo — sem
   * deslocamento ele vira só um atraso, e um atraso que precisaria de dezenas de quadros
   * para terminar num modo que dura 700ms.
   */
  estatico?: boolean;
}

export function CorredorDeCandles({ progresso, vies, estatico = false }: Props) {
  const corpos = useRef<InstancedMesh>(null);
  const pavios = useRef<InstancedMesh>(null);
  const camera = useThree((estado) => estado.camera);

  const paleta = useMemo(() => lerPaleta(), []);

  const serie = useMemo(
    () => gerarSerie({ quantidade: QUANTIDADE, vies, semente: 20260902 }),
    [vies],
  );

  // As laterais usam sementes diferentes de propósito: com a mesma semente o olho percebe
  // a repetição como padrão e a ilusão de profundidade quebra na hora.
  // Tupla e não `Vela[][]`: o projeto roda com `noUncheckedIndexedAccess`, e indexar um
  // array daria `Vela[] | undefined` em `flancos[0]`. São exatamente duas fileiras, e o
  // tipo dizer isso é melhor que espalhar `!` pelo corpo do componente.
  const flancos = useMemo(
    (): [Vela[], Vela[]] => [
      gerarSerie({ quantidade: QUANTIDADE_FLANCO, vies, semente: 771103 }),
      gerarSerie({ quantidade: QUANTIDADE_FLANCO, vies, semente: 480917 }),
    ],
    [vies],
  );

  /** Fechamentos da série central por índice — a câmera segue esta linha em Y. */
  const trilha = useMemo(() => serie.map((vela) => vela.fechamento), [serie]);

  /**
   * Monta as matrizes uma única vez.
   *
   * Nada aqui se move: o corredor é estático e quem viaja é a câmera. Escrever as matrizes
   * por frame seria o caminho óbvio e custaria ~1500 recomposições por quadro para produzir
   * exatamente a mesma imagem.
   */
  useLayoutEffect(() => {
    const malhaCorpos = corpos.current;
    const malhaPavios = pavios.current;
    if (!malhaCorpos || !malhaPavios) return;

    const molde = new Object3D();
    const tinta = new Color();

    let n = 0;

    const posicionar = (velas: Vela[], deslocamentoX: number, escala: number, brilho: number) => {
      for (const vela of velas) {
        // Piso na altura do corpo: um doji de altura zero some, e um buraco na fileira lê
        // como falha de renderização, não como mercado indeciso.
        const alturaCorpo = Math.max(Math.abs(vela.fechamento - vela.abertura), 0.22);
        const centro = (vela.abertura + vela.fechamento) / 2;

        molde.position.set(deslocamentoX, centro, -vela.indice * ESPACO);
        molde.scale.set(LARGURA * escala, alturaCorpo, LARGURA * escala);
        molde.updateMatrix();
        malhaCorpos.setMatrixAt(n, molde.matrix);

        tinta.copy(vela.alta ? paleta.alta : paleta.baixa).multiplyScalar(brilho);
        malhaCorpos.setColorAt(n, tinta);

        n += 1;
      }
    };

    posicionar(serie, 0, 1, 1);
    posicionar(flancos[0], -DISTANCIA_FLANCO, 0.72, 0.34);
    posicionar(flancos[1], DISTANCIA_FLANCO, 0.72, 0.34);

    malhaCorpos.count = n;
    malhaCorpos.instanceMatrix.needsUpdate = true;
    if (malhaCorpos.instanceColor) malhaCorpos.instanceColor.needsUpdate = true;

    // Pavios só na série central. Nas laterais eles somem no nevoeiro antes de serem
    // percebidos e custariam 400 instâncias para não mudar um pixel.
    serie.forEach((vela, i) => {
      const altura = Math.max(vela.maxima - vela.minima, 0.3);
      molde.position.set(0, (vela.maxima + vela.minima) / 2, -vela.indice * ESPACO);
      molde.scale.set(PAVIO, altura, PAVIO);
      molde.updateMatrix();
      malhaPavios.setMatrixAt(i, molde.matrix);

      tinta.copy(vela.alta ? paleta.altaForte : paleta.baixaForte);
      malhaPavios.setColorAt(i, tinta);
    });

    malhaPavios.instanceMatrix.needsUpdate = true;
    if (malhaPavios.instanceColor) malhaPavios.instanceColor.needsUpdate = true;
  }, [serie, flancos, paleta]);

  useFrame(() => {
    const p = MathUtils.clamp(progresso.current ?? 0, 0, 1);

    // Aceleração e frenagem. `easeInOutCubic` sozinho parte rápido demais para leitura
    // cinematográfica; o expoente 1.35 segura o início mais um instante, que é o tempo que
    // o olho leva para entender o que está vendo antes de a coisa começar a correr.
    const andamento = p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2;
    const curva = andamento ** 1.35;

    const z = MathUtils.lerp(Z_INICIAL, Z_FINAL, curva);
    camera.position.z = z;

    // Segue o preço em Y, interpolando entre velas para não trepidar a cada uma.
    const posicaoNaSerie = MathUtils.clamp(-z / ESPACO, 0, trilha.length - 1);
    const base = Math.floor(posicaoNaSerie);
    const alturaSerie = MathUtils.lerp(
      trilha[base] ?? 0,
      trilha[Math.min(base + 1, trilha.length - 1)] ?? 0,
      posicaoNaSerie - base,
    );

    // O olho desce ao longo do voo: começa sobrevoando a série e termina dentro dela. É a
    // diferença entre "vendo um gráfico" e "estando no mercado". O `lerp` de 0.12 é
    // amortecimento — sem ele a câmera copia cada oscilação do preço e o voo treme.
    const alturaAlvo = alturaSerie + MathUtils.lerp(ALTURA_INICIAL, ALTURA_FINAL, curva);
    const amortecimento = estatico ? 1 : 0.12;
    camera.position.y = MathUtils.lerp(camera.position.y, alturaAlvo, amortecimento);

    // Deriva lateral lenta. Sem ela o voo é um trilho e lê como render, não como câmera.
    camera.position.x = Math.sin(curva * Math.PI * 1.15) * 7.5;

    // Punch de FOV: abre na arrancada e fecha na frenagem. A sensação de velocidade vem
    // tanto daqui quanto do deslocamento — é o truque do dolly zoom, em dose pequena.
    const cam = camera as typeof camera & { fov?: number; updateProjectionMatrix(): void };
    if (typeof cam.fov === 'number') {
      cam.fov = MathUtils.lerp(cam.fov, 58 + Math.sin(curva * Math.PI) * 26, estatico ? 1 : 0.1);
      cam.updateProjectionMatrix();
    }

    camera.lookAt(0, alturaSerie + 1.5, z - 60);
    // Leve inclinação de asa acompanhando a deriva. Cinema, não simulador: 2 graus bastam.
    camera.rotation.z = Math.sin(curva * Math.PI * 1.15) * 0.035;
  });

  return (
    <>
      <fog attach="fog" args={[paleta.fundo.getHex(), 30, 300]} />

      {/* Grade sob a série. Ecoa o wireframe da referência e, mais útil que isso, dá ao
          olho um plano fixo contra o qual medir a velocidade do voo. */}
      <gridHelper
        args={[900, 90, paleta.grade.getHex(), paleta.grade.getHex()]}
        position={[0, -26, -420]}
      />

      <instancedMesh ref={corpos} args={[undefined, undefined, CORPOS]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>

      <instancedMesh ref={pavios} args={[undefined, undefined, QUANTIDADE]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
    </>
  );
}
