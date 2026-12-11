/**
 * Abre o produto num Chromium de verdade e conta o que viu.
 *
 * **Por que este script existe.** Em 02/09/2026 o site ficou preto e eu tentei descobrir a
 * causa lendo o código. Errei o diagnóstico, "corrigi" o que não era o problema, e só
 * descobri porque um teste reprovou a minha hipótese. A lição não é sobre aquele bug: é que
 * `tsc` limpo, build verde e testes passando não dizem **nada** sobre uma cena WebGL — ela
 * só existe num navegador com GPU.
 *
 * Isto fecha esse buraco. Ele carrega a página, coleta os erros de console, os pedidos que
 * falharam e as exceções não capturadas, mede se sobrou pixel na tela, e tira um retrato.
 *
 * Uso:
 *   node scripts/olhar.mjs [url] [--rota /mercado] [--esperar 6000]
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const argumentos = process.argv.slice(2);
const url = argumentos.find((a) => a.startsWith('http')) ?? 'http://localhost:5180';
const opcao = (nome, padrao) => {
  const i = argumentos.indexOf(`--${nome}`);
  return i >= 0 && argumentos[i + 1] ? argumentos[i + 1] : padrao;
};

const rota = opcao('rota', '/');
const espera = Number(opcao('esperar', '6000'));
const destino = 'retratos';

mkdirSync(destino, { recursive: true });

const navegador = await chromium.launch({
  // SwiftShader: sem isto o Chromium headless não tem WebGL e a cena 3D falharia por um
  // motivo que não existe na máquina do usuário — trocaríamos um diagnóstico falso por outro.
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

const pagina = await navegador.newPage({ viewport: { width: 1440, height: 900 } });

const erros = [];
const avisos = [];
const falhasDeRede = [];

pagina.on('console', (m) => {
  const texto = `${m.text()}`;
  if (m.type() === 'error') erros.push(texto);
  else if (m.type() === 'warning') avisos.push(texto);
});
pagina.on('pageerror', (e) => erros.push(`EXCEÇÃO NÃO CAPTURADA: ${e.message}\n${e.stack ?? ''}`));
pagina.on('requestfailed', (r) =>
  falhasDeRede.push(`${r.method()} ${r.url()} — ${r.failure()?.errorText ?? 'falhou'}`),
);

const alvo = `${url}${rota}`;
console.log(`\n→ abrindo ${alvo}\n`);

try {
  await pagina.goto(alvo, { waitUntil: 'networkidle', timeout: 30_000 });
} catch (e) {
  console.log(`falha ao carregar: ${e.message}`);
}

// Tempo para a abertura rodar inteira (3,2s) e a árvore se acomodar.
await pagina.waitForTimeout(espera);

/** O que efetivamente ficou na tela. `innerText` do body é o teste mais honesto de "tem algo aí". */
const diagnostico = await pagina.evaluate(() => {
  const raiz = document.getElementById('root');
  const texto = (document.body.innerText || '').trim();
  const abertura = document.querySelector('.abertura');
  const telas = document.querySelectorAll('canvas');

  return {
    rootExiste: Boolean(raiz),
    rootVazio: !raiz || raiz.childElementCount === 0,
    caracteresVisiveis: texto.length,
    amostraDeTexto: texto.slice(0, 400),
    aberturaPresente: Boolean(abertura),
    aberturaSaindo: abertura?.classList.contains('abertura-saindo') ?? null,
    aberturaOpacidade: abertura ? getComputedStyle(abertura).opacity : null,
    canvas: telas.length,
    webgl: (() => {
      try {
        const c = document.createElement('canvas');
        return Boolean(c.getContext('webgl2') || c.getContext('webgl'));
      } catch {
        return false;
      }
    })(),
  };
});

const nome = rota.replace(/\W+/g, '_').replace(/^_+|_+$/g, '') || 'raiz';
const retrato = `${destino}/${nome}-${espera}ms.png`;
await pagina.screenshot({ path: retrato, fullPage: false });

console.log('=== O QUE ESTÁ NA TELA ===');
console.log(`  #root existe .......... ${diagnostico.rootExiste}`);
console.log(`  #root VAZIO ........... ${diagnostico.rootVazio}   ${diagnostico.rootVazio ? '← árvore caiu' : ''}`);
console.log(`  texto visível ......... ${diagnostico.caracteresVisiveis} caracteres`);
console.log(`  canvas na página ...... ${diagnostico.canvas}`);
console.log(`  WebGL disponível ...... ${diagnostico.webgl}`);
console.log(`  capa da abertura ...... presente=${diagnostico.aberturaPresente} saindo=${diagnostico.aberturaSaindo} opacidade=${diagnostico.aberturaOpacidade}`);
console.log(`  retrato ............... ${retrato}`);

if (diagnostico.amostraDeTexto) {
  console.log('\n=== TEXTO LIDO ===');
  console.log(diagnostico.amostraDeTexto.split('\n').map((l) => `  ${l}`).join('\n'));
}

if (erros.length) {
  console.log(`\n=== ERROS DE CONSOLE (${erros.length}) ===`);
  for (const e of erros.slice(0, 12)) console.log(`  • ${e.split('\n').slice(0, 6).join('\n    ')}`);
}

if (falhasDeRede.length) {
  console.log(`\n=== PEDIDOS QUE FALHARAM (${falhasDeRede.length}) ===`);
  for (const f of falhasDeRede.slice(0, 12)) console.log(`  • ${f}`);
}

if (!erros.length && !falhasDeRede.length) console.log('\nSem erros de console nem falhas de rede.');

await navegador.close();

// Código de saída diz se a tela ficou utilizável — para poder virar porta de CI.
process.exit(diagnostico.rootVazio || diagnostico.caracteresVisiveis === 0 ? 1 : 0);
