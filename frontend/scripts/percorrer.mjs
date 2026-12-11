/**
 * Entra no produto e percorre todas as telas, num Chromium de verdade.
 *
 * O `olhar.mjs` cobre a porta de entrada. Este cobre o que está atrás dela — que é o
 * produto inteiro. Sem ele, "os testes passam" continua não dizendo nada sobre a tela que
 * o operador realmente usa: jsdom não desenha, não roda WebGL e não executa
 * `lightweight-charts`.
 *
 * Relata, por rota: erros de console, exceções não capturadas, pedidos de rede que
 * falharam, quantidade de texto renderizado e um retrato. Sai com código 1 se qualquer
 * rota terminar vazia ou com exceção — assim vira porta de CI sem virar outro script.
 *
 * Uso: node scripts/percorrer.mjs [url]
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:5180';
const CREDENCIAL = { email: 'matheus2aroldo@gmail.com', senha: 'Trader@2026!' };

const ROTAS = [
  { caminho: '/', nome: 'operacao', espera: 'Alertas de entrada' },
  { caminho: '/mercado', nome: 'mercado', espera: 'A forma do dia' },
  { caminho: '/motor', nome: 'motor', espera: null },
];

mkdirSync('retratos', { recursive: true });

const navegador = await chromium.launch({
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const contexto = await navegador.newContext({ viewport: { width: 1600, height: 1000 } });
const pagina = await contexto.newPage();

/** Coletado por rota. Limpo a cada troca para o relatório não misturar as telas. */
let erros = [];
let falhasDeRede = [];

pagina.on('console', (m) => {
  if (m.type() === 'error') erros.push(m.text());
});
pagina.on('pageerror', (e) => erros.push(`EXCEÇÃO: ${e.message}`));
pagina.on('requestfailed', (r) =>
  falhasDeRede.push(`${r.method()} ${r.url()} — ${r.failure()?.errorText ?? 'falhou'}`),
);

console.log(`\n→ entrando em ${base}\n`);

await pagina.goto(`${base}/entrar`, { waitUntil: 'networkidle', timeout: 30_000 });

// A abertura cobre a tela por ~3,2s. Um clique pula, e é o que qualquer pessoa faria.
await pagina.mouse.click(800, 500);
await pagina.waitForTimeout(900);

await pagina.getByLabel(/e-mail/i).fill(CREDENCIAL.email);
await pagina.getByLabel(/senha/i).fill(CREDENCIAL.senha);
await pagina.getByRole('button', { name: /^entrar$/i }).click();

try {
  await pagina.waitForURL((u) => !u.pathname.includes('entrar'), { timeout: 20_000 });
  console.log('  login OK\n');
} catch {
  console.log('  LOGIN FALHOU — o resto do relatório não vale muito\n');
}

let houveFalha = false;

for (const rota of ROTAS) {
  erros = [];
  falhasDeRede = [];

  await pagina.goto(`${base}${rota.caminho}`, { waitUntil: 'networkidle', timeout: 30_000 });

  if (rota.espera) {
    try {
      await pagina.getByText(rota.espera, { exact: false }).first().waitFor({ timeout: 15_000 });
    } catch {
      erros.push(`não encontrou o texto esperado: "${rota.espera}"`);
    }
  }

  // Folga para o gráfico desenhar e a cena 3D montar.
  await pagina.waitForTimeout(3500);

  const medida = await pagina.evaluate(() => {
    const raiz = document.getElementById('root');
    return {
      vazio: !raiz || raiz.childElementCount === 0,
      caracteres: (document.body.innerText || '').trim().length,
      canvas: document.querySelectorAll('canvas').length,
      cartoes: document.querySelectorAll('.cartao').length,
    };
  });

  const retrato = `retratos/${rota.nome}.png`;
  await pagina.screenshot({ path: retrato, fullPage: true });

  const ruim = medida.vazio || medida.caracteres < 50 || erros.length > 0;
  if (ruim) houveFalha = true;

  console.log(`${ruim ? '✗' : '✓'} ${rota.caminho}`);
  console.log(`    texto=${medida.caracteres}  canvas=${medida.canvas}  cartões=${medida.cartoes}  → ${retrato}`);
  for (const e of erros.slice(0, 6)) console.log(`    ERRO: ${e.split('\n')[0]}`);
  for (const f of falhasDeRede.slice(0, 6)) console.log(`    REDE: ${f}`);
}

await navegador.close();
console.log('');
process.exit(houveFalha ? 1 : 0);
