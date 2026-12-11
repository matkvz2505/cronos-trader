/**
 * Mede a razão de contraste WCAG de candidatos a token, usando o navegador para converter
 * OKLCH → sRGB. Existe porque escolher lightness "no olho" já produziu um token que reprova
 * em AA — e porque a conversão OKLCH→sRGB não é linear o suficiente para estimar de cabeça.
 *
 * Uso: node scripts/medir-contraste.mjs
 */
import { chromium } from 'playwright';

const navegador = await chromium.launch();
const contexto = await navegador.newContext();
const pagina = await contexto.newPage();
await pagina.setContent('<body></body>');

const resultado = await pagina.evaluate(() => {
  const ctx = document.createElement('canvas').getContext('2d');

  /** Qualquer cor CSS → [r,g,b] 0..255, rasterizando (a serialização não normaliza OKLCH). */
  const rgb = (cor) => {
    ctx.fillStyle = '#000000';
    ctx.fillStyle = cor;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2]];
  };

  const luminancia = ([r, g, b]) => {
    const canal = (v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * canal(r) + 0.7152 * canal(g) + 0.0722 * canal(b);
  };

  const razao = (a, b) => {
    const [x, y] = [luminancia(rgb(a)), luminancia(rgb(b))].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };

  const hex = (cor) =>
    '#' + rgb(cor).map((v) => v.toString(16).padStart(2, '0')).join('');

  // As superfícies em que o texto fraco pode pousar, da mais escura à mais clara.
  const superficies = {
    fundo: 'oklch(0.145 0.014 265)',
    superficie: 'oklch(0.196 0.016 265)',
    'superficie-alta': 'oklch(0.245 0.018 265)',
    'superficie-topo': 'oklch(0.295 0.02 265)',
  };

  const candidatos = [0.585, 0.62, 0.65, 0.665, 0.68, 0.7, 0.72];

  return {
    atual: hex('oklch(0.585 0.016 265)'),
    superficies: Object.fromEntries(
      Object.entries(superficies).map(([k, v]) => [k, hex(v)]),
    ),
    tabela: candidatos.map((L) => {
      const cor = `oklch(${L} 0.016 265)`;
      return {
        L,
        hex: hex(cor),
        razoes: Object.fromEntries(
          Object.entries(superficies).map(([nome, s]) => [nome, Number(razao(cor, s).toFixed(2))]),
        ),
      };
    }),
  };
});

console.log(`\ntexto-fraco atual: ${resultado.atual}`);
console.log('superfícies:', resultado.superficies, '\n');
console.log('  L      hex        fundo  superficie  sup-alta  sup-topo   AA(4.5) na pior');
console.log('  ' + '─'.repeat(76));
for (const linha of resultado.tabela) {
  const pior = Math.min(...Object.values(linha.razoes));
  const marca = pior >= 4.5 ? '✓ passa' : '✗ reprova';
  console.log(
    `  ${String(linha.L).padEnd(6)} ${linha.hex}   ` +
      Object.values(linha.razoes).map((r) => String(r).padStart(6)).join('     ') +
      `    ${marca} (${pior.toFixed(2)})`,
  );
}

await navegador.close();
