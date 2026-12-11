/**
 * Sonda o que a ponte de cores REALMENTE devolve dentro do navegador.
 *
 * Existe porque eu já errei um diagnóstico hoje raciocinando sobre o código em vez de medir.
 * Aqui não há hipótese: lê o token cru, roda a mesma conversão de canvas que `cores.ts` faz,
 * e mostra os dois lado a lado.
 */
import { chromium } from 'playwright';

const url = process.argv[2] ?? 'http://localhost:5180';

const navegador = await chromium.launch({
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const pagina = await navegador.newPage({ viewport: { width: 1440, height: 900 } });
await pagina.goto(url, { waitUntil: 'networkidle', timeout: 30_000 });

const leitura = await pagina.evaluate(() => {
  const tokens = [
    '--color-fundo',
    '--color-alta',
    '--color-alta-forte',
    '--color-baixa',
    '--color-baixa-forte',
    '--color-marca',
    '--color-borda',
  ];

  const ctx = document.createElement('canvas').getContext('2d');

  return {
    suportaOklchNoCanvas: (() => {
      if (!ctx) return 'sem contexto 2d';
      ctx.fillStyle = '#000000';
      ctx.fillStyle = 'oklch(0.78 0.155 172)';
      return ctx.fillStyle;
    })(),
    tokens: tokens.map((t) => {
      const bruto = getComputedStyle(document.documentElement).getPropertyValue(t).trim();
      let resolvido = 'sem canvas';
      if (ctx) {
        ctx.fillStyle = '#000000';
        ctx.fillStyle = bruto;
        resolvido = String(ctx.fillStyle);
      }
      return { token: t, bruto: bruto || '(VAZIO)', resolvido };
    }),
  };
});

console.log(`\ncanvas 2d aceita oklch? → ${leitura.suportaOklchNoCanvas}\n`);
console.log('token                     bruto do CSS                      resolvido');
console.log('─'.repeat(92));
for (const t of leitura.tokens) {
  console.log(`${t.token.padEnd(24)}  ${t.bruto.padEnd(32)}  ${t.resolvido}`);
}

await navegador.close();
