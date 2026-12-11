/**
 * Ponte entre o design system (OKLCH, no `index.css`) e quem precisa de cor em JavaScript.
 *
 * **Este arquivo não importa o three, e isso é a coisa mais importante sobre ele.** O
 * `GraficoAoVivo` — que está no caminho crítico da primeira tela — precisa das cores de
 * direção. Quando a conversão para `THREE.Color` morava aqui, esse único import arrastava
 * os ~700 kB do three para o bundle principal, e o chunk que todo mundo baixa saltou de
 * 322 kB para 1.022 kB sem que nada em 3D aparecesse na tela. A parte que fala three mora
 * em `paleta3d.ts`, atrás do carregamento sob demanda.
 *
 * **Por que ler do CSS em vez de repetir os hex:** as cores de direção não são
 * decorativas. O `index.css` documenta que alta é ciano-esverdeado e baixa é
 * rosa-avermelhado — e não verde/vermelho — porque ~8% dos homens têm deficiência de visão
 * para vermelho-verde, e essa dupla continua distinguível por matiz E por luminosidade.
 * Uma segunda cópia dos valores faria um ajuste no `index.css` chegar à interface inteira
 * menos aos canvas, que é justamente onde a cor de direção mais decide.
 *
 * **Como a conversão é feita, e por que NÃO é pela serialização do canvas.**
 *
 * `getComputedStyle` devolve a custom property crua (`oklch(0.78 0.155 172)`), e nem o three
 * nem o `lightweight-charts` parseiam OKLCH. A primeira versão disto atribuía a cor a
 * `ctx.fillStyle` e lia de volta, na crença de que o canvas normalizaria para `#rrggbb`.
 *
 * **Ele não normaliza.** Para cores legadas sim; para as funções modernas o Chromium
 * devolve `oklch(...)` de volta, intacto. Medido em 02/09/2026:
 *
 *     ctx.fillStyle = 'oklch(0.78 0.155 172)'
 *     ctx.fillStyle  →  'oklch(0.78 0.155 172)'      // não virou hex
 *
 * O estrago era silencioso e total: `new THREE.Color('oklch(…)')` não entende a string,
 * deixa a cor no padrão — **branco** — e a abertura inteira saiu branca, névoa e velas,
 * sem um erro no console. Nem `tsc`, nem build, nem teste em jsdom pegam isso; só um
 * navegador de verdade com a página aberta.
 *
 * A conversão certa é **rasterizar**: pinta um pixel e lê os bytes. Aí quem converte é o
 * mesmo motor que já pintou o resto da página, e o resultado é RGB de 8 bits por definição —
 * não depende de como o navegador escolhe serializar a string de volta.
 */

/** Fallback por token. Só entra em ação se o navegador não resolver OKLCH — aí a cena
 *  perde fidelidade, mas nunca fica preta. Valores aproximados dos tokens correspondentes. */
const RESERVA: Record<string, string> = {
  '--color-alta': '#3ddbb4',
  '--color-alta-forte': '#22c39c',
  '--color-baixa': '#ff7a86',
  '--color-baixa-forte': '#f2536a',
  '--color-marca': '#e3b341',
  '--color-fundo': '#0b0d14',
  '--color-texto-suave': '#a5b0bd',
  '--color-texto-fraco': '#7a7f8c',
  '--color-borda': '#2b2f3d',
};

/**
 * Contexto novo a cada chamada, de propósito.
 *
 * Havia um cache de módulo aqui. Ele economizava quase nada — a paleta é lida umas poucas
 * dezenas de vezes na vida da aba, sempre por trás de um `useMemo` — e cobrava caro em
 * duas frentes: tornava a função impossível de testar caso a caso (o primeiro contexto
 * capturado valia para todos os testes seguintes) e amarrava o resultado ao estado do CSS
 * no instante da primeira chamada.
 */
function contexto(): CanvasRenderingContext2D | null {
  try {
    return document.createElement('canvas').getContext('2d');
  } catch {
    return null;
  }
}

/** Converte um canal 0..255 para dois dígitos hexadecimais. */
function doisDigitos(valor: number): string {
  return Math.max(0, Math.min(255, Math.round(valor))).toString(16).padStart(2, '0');
}

/** Resolve um token CSS para `#rrggbb`. Nunca lança: cor é enfeite, não pode derrubar a tela. */
export function resolverToken(token: string): string {
  const reserva = RESERVA[token] ?? '#ffffff';
  try {
    const bruto = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
    if (!bruto) return reserva;

    const ctx = contexto();
    if (!ctx) return reserva;

    // A sentinela detecta atribuição rejeitada: o canvas ignora em silêncio um valor que
    // não entende, e sem ela pintaríamos a cor anterior achando que deu certo.
    ctx.fillStyle = '#000000';
    ctx.fillStyle = bruto;
    if (ctx.fillStyle === '#000000' && bruto !== '#000000') return reserva;

    // Rasteriza e lê os bytes. É este passo — e não a leitura de `fillStyle` — que garante
    // RGB: o navegador precisa converter OKLCH para pintar o pixel, então a conversão
    // acontece por definição. Ver o cabeçalho do arquivo para o que a versão anterior fazia.
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;

    // Alfa zero significa que nada foi pintado — cor inválida que o canvas aceitou sem
    // desenhar. Devolver `#000000` aqui seria pior que a reserva: preto sobre preto some.
    if (r === undefined || g === undefined || b === undefined || !a) return reserva;

    return `#${doisDigitos(r)}${doisDigitos(g)}${doisDigitos(b)}`;
  } catch {
    return reserva;
  }
}

/**
 * Paleta do gráfico 2D (`lightweight-charts`), em string CSS.
 *
 * As três últimas continuam literais de propósito: são véus sobre o fundo (grade, borda,
 * volume), definidos por opacidade e não por matiz. Torná-las tokens criaria entradas no
 * design system que nada mais usaria.
 */
export function paletaDoGrafico() {
  return {
    alta: resolverToken('--color-alta'),
    baixa: resolverToken('--color-baixa'),
    marca: resolverToken('--color-marca'),
    texto: resolverToken('--color-texto-suave'),
    grade: 'rgba(255,255,255,0.035)',
    borda: 'rgba(255,255,255,0.09)',
    volume: 'rgba(165,176,189,0.35)',
  };
}
