import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import { Color, InstancedMesh, MathUtils, Object3D } from 'three';

import type { Candle } from '../lib/tipos';
import { resolverToken } from './cores';
import { lerPaleta } from './paleta3d';

/**
 * A sessão do dia em três dimensões, sobre candles **reais**.
 *
 * **O que este objeto faz que o gráfico 2D não faz — e o que ele não deve tentar fazer.**
 * Ele mostra a *forma* do dia: onde o mercado passou o tempo, onde acelerou, onde as
 * pernas foram longas. Girando devagar, o relevo aparece de um jeito que uma projeção
 * plana esconde.
 *
 * O que ele **não** faz é dar valor. Ler preço numa perspectiva é impreciso por
 * construção, e a regra 7 do `CLAUDE.md` é explícita: número exibido tem que estar numa
 * escala que fecha na mão. Por isso os números vivem no painel ao lado, em 2D e tabulares,
 * e esta cena é contexto — nunca a fonte de uma leitura.
 *
 * Se algum dia alguém precisar "ler o preço" daqui, a resposta certa é levar o número para
 * o painel, não colocar eixo na cena.
 */

const LARGURA_CANDLE = 0.62;
const ESPACO = 1.0;
const PAVIO = 0.09;
const ALTURA_ALVO = 14;

interface PropsCena {
  candles: Candle[];
  ativo: string;
}

function Fita({ candles }: { candles: Candle[] }) {
  const corpos = useRef<InstancedMesh>(null);
  const pavios = useRef<InstancedMesh>(null);
  const camera = useThree((estado) => estado.camera);
  const paleta = useMemo(() => lerPaleta(), []);

  /**
   * Normaliza a série real para a caixa que a câmera enxerga.
   *
   * Sem isto a cena dependeria da escala do ativo — WIN anda em dezenas de milhares de
   * pontos e WDO em milhares, e a mesma câmera mostraria um deles como uma linha reta e o
   * outro como um paredão. A forma do dia é o que importa aqui, não a magnitude.
   */
  const dados = useMemo(() => {
    if (candles.length === 0) return null;

    let menor = Infinity;
    let maior = -Infinity;
    for (const c of candles) {
      if (c.minima < menor) menor = c.minima;
      if (c.maxima > maior) maior = c.maxima;
    }

    const centro = (maior + menor) / 2;
    // Piso no alcance: num dia de range apertado a divisão explodiria a escala e a fita
    // viraria um muro. `1e-6` também protege contra uma série de candles idênticos.
    const escala = ALTURA_ALVO / Math.max(maior - menor, 1e-6);
    const meio = ((candles.length - 1) * ESPACO) / 2;

    return candles.map((c, i) => ({
      x: i * ESPACO - meio,
      corpoCentro: ((c.abertura + c.fechamento) / 2 - centro) * escala,
      corpoAltura: Math.max(Math.abs(c.fechamento - c.abertura) * escala, 0.06),
      pavioCentro: ((c.maxima + c.minima) / 2 - centro) * escala,
      pavioAltura: Math.max((c.maxima - c.minima) * escala, 0.08),
      alta: c.fechamento >= c.abertura,
    }));
  }, [candles]);

  useLayoutEffect(() => {
    const malhaCorpos = corpos.current;
    const malhaPavios = pavios.current;
    if (!malhaCorpos || !malhaPavios || !dados) return;

    const molde = new Object3D();
    const tinta = new Color();

    dados.forEach((d, i) => {
      molde.position.set(d.x, d.corpoCentro, 0);
      molde.scale.set(LARGURA_CANDLE, d.corpoAltura, LARGURA_CANDLE);
      molde.updateMatrix();
      malhaCorpos.setMatrixAt(i, molde.matrix);
      malhaCorpos.setColorAt(i, tinta.copy(d.alta ? paleta.alta : paleta.baixa));

      molde.position.set(d.x, d.pavioCentro, 0);
      molde.scale.set(PAVIO, d.pavioAltura, PAVIO);
      molde.updateMatrix();
      malhaPavios.setMatrixAt(i, molde.matrix);
      malhaPavios.setColorAt(i, tinta.copy(d.alta ? paleta.altaForte : paleta.baixaForte));
    });

    malhaCorpos.count = dados.length;
    malhaPavios.count = dados.length;
    malhaCorpos.instanceMatrix.needsUpdate = true;
    malhaPavios.instanceMatrix.needsUpdate = true;
    if (malhaCorpos.instanceColor) malhaCorpos.instanceColor.needsUpdate = true;
    if (malhaPavios.instanceColor) malhaPavios.instanceColor.needsUpdate = true;
  }, [dados, paleta]);

  useFrame((estado) => {
    // Órbita lenta e de amplitude pequena: um giro completo enjoaria e, pior, esconderia
    // metade da fita atrás dela mesma. 22 graus para cada lado mostram o relevo e mantêm
    // a leitura da esquerda para a direita, que é como se lê um gráfico.
    const t = estado.clock.elapsedTime;
    const angulo = Math.sin(t * 0.16) * MathUtils.degToRad(22);
    const raio = 26;

    camera.position.set(Math.sin(angulo) * raio, 5.5 + Math.sin(t * 0.11) * 1.4, Math.cos(angulo) * raio);
    camera.lookAt(0, 0, 0);
  });

  if (!dados) return null;

  return (
    <>
      <fog attach="fog" args={[paleta.fundo.getHex(), 24, 62]} />
      <instancedMesh ref={corpos} args={[undefined, undefined, dados.length]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={pavios} args={[undefined, undefined, dados.length]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
    </>
  );
}

/**
 * `pausado` vem de fora (`useVisivel`) em vez de ser medido aqui: quem sabe se a cena está
 * na tela é o contêiner que a posiciona, e duplicar essa medição dentro de cada canvas
 * daria dois observadores para responder a mesma pergunta.
 */
export function CenaDoDia({ candles, ativo, pausado = false }: PropsCena & { pausado?: boolean }) {
  if (candles.length === 0) {
    return (
      <div className="flex h-full items-center justify-center">
        <p className="rotulo">sem candles de {ativo} para desenhar</p>
      </div>
    );
  }

  return (
    <Canvas
      camera={{ position: [0, 6, 26], fov: 42, near: 0.1, far: 120 }}
      gl={{ antialias: true, powerPreference: 'low-power' }}
      dpr={[1, 1.75]}
      // `demand` quando pausado: o R3F para de agendar quadros e o custo cai a zero, sem
      // desmontar a cena — remontar custaria recriar contexto WebGL a cada rolagem.
      frameloop={pausado ? 'demand' : 'always'}
    >
      <color attach="background" args={[resolverToken('--color-fundo')]} />
      <Fita candles={candles} />
    </Canvas>
  );
}
