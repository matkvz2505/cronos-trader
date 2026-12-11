/**
 * Auditoria de QA do produto, como pede `06-qualidade/01-qa-testes-antes-entrega.md`.
 *
 * **"Funciona no meu navegador" não é critério de aceite.** Este script entra no produto e
 * verifica, em três breakpoints e três motores de navegador:
 *
 *  - acessibilidade WCAG 2 AA (axe-core), por rota e por largura;
 *  - transbordo horizontal — o sintoma clássico de layout quebrado no mobile;
 *  - alvos de toque abaixo de 44x44px, que a fase 04 define como piso;
 *  - hierarquia de headings (um único h1, sem salto de nível);
 *  - imagens sem alternativa textual;
 *  - foco visível em elemento interativo, navegando por teclado;
 *  - texto cortado por contêiner com altura fixa.
 *
 * Saída: lista de achados com severidade — bloqueante / importante / cosmético — e código
 * de saída 1 se houver bloqueante, para poder virar porta de CI.
 *
 * Uso: node scripts/auditar.mjs [--navegador chromium|firefox|webkit] [--url ...]
 */
import { chromium, firefox, webkit } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { mkdirSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const opcao = (nome, padrao) => {
  const i = args.indexOf(`--${nome}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : padrao;
};

const base = opcao('url', 'http://localhost:5180');
const qualNavegador = opcao('navegador', 'chromium');
const MOTORES = { chromium, firefox, webkit };

const CREDENCIAL = { email: 'matheus2aroldo@gmail.com', senha: 'Trader@2026!' };

/** Os três breakpoints que a fase 04 define. */
const TELAS = [
  { nome: 'mobile', largura: 390, altura: 844 },
  { nome: 'tablet', largura: 820, altura: 1180 },
  { nome: 'desktop', largura: 1440, altura: 900 },
];

const ROTAS = ['/', '/mercado', '/motor'];

/**
 * Achados conhecidos que NÃO são defeito nosso e não têm correção legítima.
 *
 * Entrar aqui exige duas coisas: a causa estar fora do nosso código e a "correção" ser
 * pior que o achado. Uma lista de exceções que cresce por conveniência transforma a
 * auditoria em teatro — cada item precisa do motivo escrito.
 */
const EXCECOES = [
  {
    // O `lightweight-charts` injeta o logo de atribuição (35x19). A licença da versão
    // gratuita EXIGE que ele fique visível e clicável; escondê-lo ou reestilizá-lo para
    // 44x44 violaria os termos da biblioteca.
    combina: (a) => a.o_que.includes('alvo de toque') && a.o_que.includes('35x19'),
    motivo: 'logo de atribuição do TradingView — exigência de licença do lightweight-charts',
  },
];

const achados = [];
const aceitos = [];

const anotar = (severidade, onde, o_que) => {
  const excecao = EXCECOES.find((e) => e.combina({ o_que }));
  if (excecao) {
    aceitos.push({ onde, o_que, motivo: excecao.motivo });
    return;
  }
  achados.push({ severidade, onde, o_que });
};

mkdirSync('retratos/auditoria', { recursive: true });

const motor = MOTORES[qualNavegador];
if (!motor) throw new Error(`navegador desconhecido: ${qualNavegador}`);

const navegador = await motor.launch({
  args: qualNavegador === 'chromium'
    ? ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
    : [],
});

console.log(`\n═══ AUDITORIA — ${qualNavegador} ═══\n`);

for (const tela of TELAS) {
  const contexto = await navegador.newContext({
    viewport: { width: tela.largura, height: tela.altura },
    // `hasTouch` no mobile: muda o que o navegador reporta e exercita o caminho de toque.
    hasTouch: tela.nome === 'mobile',
    isMobile: tela.nome === 'mobile' && qualNavegador === 'chromium',
  });
  const pagina = await contexto.newPage();

  const errosDeConsole = [];
  pagina.on('pageerror', (e) => errosDeConsole.push(e.message));
  pagina.on('console', (m) => m.type() === 'error' && errosDeConsole.push(m.text()));

  // --- entrar ---
  await pagina.goto(`${base}/entrar`, { waitUntil: 'networkidle', timeout: 40_000 });
  await pagina.mouse.click(tela.largura / 2, tela.altura / 2); // pula a abertura
  await pagina.waitForTimeout(1000);

  try {
    await pagina.getByLabel(/e-mail/i).fill(CREDENCIAL.email);
    await pagina.getByLabel(/senha/i).fill(CREDENCIAL.senha);
    await pagina.getByRole('button', { name: /^entrar$/i }).click();
    await pagina.waitForURL((u) => !u.pathname.includes('entrar'), { timeout: 25_000 });
  } catch (e) {
    anotar('bloqueante', `${tela.nome}/login`, `não consegui entrar: ${e.message.split('\n')[0]}`);
    await contexto.close();
    continue;
  }

  for (const rota of ROTAS) {
    const onde = `${tela.nome}${rota}`;
    errosDeConsole.length = 0;

    await pagina.goto(`${base}${rota}`, { waitUntil: 'networkidle', timeout: 40_000 });
    await pagina.waitForTimeout(2800); // gráfico e cena 3D

    // ---------- 1. acessibilidade WCAG AA ----------
    try {
      const resultado = await new AxeBuilder({ page: pagina })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();

      for (const v of resultado.violations) {
        // `critical`/`serious` do axe viram bloqueante: são os que impedem uso, não os que
        // incomodam.
        const sev =
          v.impact === 'critical' || v.impact === 'serious' ? 'bloqueante' : 'importante';
        anotar(sev, onde, `a11y ${v.id} (${v.impact}, ${v.nodes.length}x): ${v.help}`);
      }
    } catch (e) {
      anotar('importante', onde, `axe não rodou: ${e.message.split('\n')[0]}`);
    }

    // ---------- 2. transbordo horizontal ----------
    const transbordo = await pagina.evaluate(() => {
      const doc = document.documentElement;
      const excesso = doc.scrollWidth - doc.clientWidth;
      if (excesso <= 1) return null;

      // Aponta o culpado em vez de só dizer que existe.
      const culpados = [];
      for (const el of document.querySelectorAll('body *')) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.right > doc.clientWidth + 1) {
          culpados.push(
            `${el.tagName.toLowerCase()}.${String(el.className || '').split(' ').filter(Boolean).slice(0, 2).join('.')} (até ${Math.round(r.right)}px)`,
          );
        }
        if (culpados.length >= 3) break;
      }
      return { excesso, culpados };
    });
    if (transbordo) {
      anotar(
        'bloqueante',
        onde,
        `rolagem horizontal de ${transbordo.excesso}px — ${transbordo.culpados.join(' · ') || 'culpado não identificado'}`,
      );
    }

    // ---------- 3. alvos de toque (só mobile) ----------
    if (tela.nome === 'mobile') {
      const pequenos = await pagina.evaluate(() => {
        const MIN = 44;
        const fora = [];
        for (const el of document.querySelectorAll('a, button, input, select, [role="button"]')) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue; // invisível não conta
          if (r.width < MIN || r.height < MIN) {
            fora.push(
              `${el.tagName.toLowerCase()}"${(el.textContent || '').trim().slice(0, 22)}" ${Math.round(r.width)}x${Math.round(r.height)}`,
            );
          }
        }
        return fora.slice(0, 8);
      });
      for (const p of pequenos) anotar('importante', onde, `alvo de toque < 44x44: ${p}`);
    }

    // ---------- 4. hierarquia de headings ----------
    const headings = await pagina.evaluate(() => {
      const niveis = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((h) => ({
        n: Number(h.tagName[1]),
        texto: (h.textContent || '').trim().slice(0, 40),
      }));
      return { h1: niveis.filter((x) => x.n === 1).length, niveis };
    });
    if (headings.h1 === 0) {
      anotar('importante', onde, 'nenhum h1 na página (SEO e leitor de tela)');
    } else if (headings.h1 > 1) {
      anotar('importante', onde, `${headings.h1} elementos h1 — deve haver exatamente um`);
    }
    for (let i = 1; i < headings.niveis.length; i += 1) {
      const salto = headings.niveis[i].n - headings.niveis[i - 1].n;
      if (salto > 1) {
        anotar(
          'cosmético',
          onde,
          `salto de heading h${headings.niveis[i - 1].n}→h${headings.niveis[i].n} em "${headings.niveis[i].texto}"`,
        );
        break;
      }
    }

    // ---------- 5. imagens sem alt ----------
    const semAlt = await pagina.evaluate(
      () => [...document.querySelectorAll('img')].filter((i) => !i.hasAttribute('alt')).length,
    );
    if (semAlt > 0) anotar('importante', onde, `${semAlt} <img> sem atributo alt`);

    // ---------- 6. foco visível ----------
    const foco = await pagina.evaluate(() => {
      const alvo = document.querySelector('a[href], button');
      if (!alvo) return { ok: true, motivo: 'nada focável' };
      alvo.focus();
      const e = getComputedStyle(alvo);
      const temAnel =
        (e.outlineStyle !== 'none' && parseFloat(e.outlineWidth) > 0) ||
        e.boxShadow !== 'none';
      return { ok: temAnel, motivo: `outline=${e.outlineStyle} ${e.outlineWidth}` };
    });
    if (!foco.ok) anotar('importante', onde, `foco sem indicação visível (${foco.motivo})`);

    // ---------- 7. texto cortado ----------
    const cortados = await pagina.evaluate(() => {
      const fora = [];
      for (const el of document.querySelectorAll('p, span, h1, h2, h3, td, th, li, button')) {
        if (el.children.length > 0) continue; // só folhas de texto
        const e = getComputedStyle(el);
        if (e.overflow === 'visible' || e.textOverflow === 'ellipsis') continue;

        // Ignora conteúdo escondido só para leitor de tela. O padrão `sr-only` é
        // exatamente "1x1px com overflow escondido", então ele dispara este detector por
        // construção — e um detector que acusa o padrão correto treina quem lê o relatório
        // a ignorar a saída inteira.
        if (el.clientHeight <= 1 || el.clientWidth <= 1) continue;
        if (e.clipPath && e.clipPath !== 'none') continue;

        if (el.scrollHeight > el.clientHeight + 2 && el.clientHeight > 0) {
          fora.push(`"${(el.textContent || '').trim().slice(0, 30)}"`);
        }
        if (fora.length >= 5) break;
      }
      return fora;
    });
    for (const c of cortados) anotar('cosmético', onde, `texto possivelmente cortado: ${c}`);

    // ---------- 8. erros de runtime ----------
    for (const e of [...new Set(errosDeConsole)].slice(0, 5)) {
      anotar('bloqueante', onde, `erro de runtime: ${e.split('\n')[0].slice(0, 140)}`);
    }

    await pagina.screenshot({
      path: `retratos/auditoria/${qualNavegador}-${tela.nome}${rota.replace(/\W+/g, '_') || '-raiz'}.png`,
      fullPage: true,
    });

    const doAqui = achados.filter((a) => a.onde === onde);
    const marca = doAqui.some((a) => a.severidade === 'bloqueante') ? '✗' : doAqui.length ? '!' : '✓';
    console.log(`${marca} ${onde.padEnd(22)} ${doAqui.length} achado(s)`);
  }

  await contexto.close();
}

await navegador.close();

// ---------- relatório ----------
const porSeveridade = (s) => achados.filter((a) => a.severidade === s);
console.log('\n═══ RESULTADO ═══');
for (const sev of ['bloqueante', 'importante', 'cosmético']) {
  const lista = porSeveridade(sev);
  console.log(`\n${sev.toUpperCase()}: ${lista.length}`);
  // Agrupa mensagens repetidas entre rotas/telas — 9 vezes o mesmo achado é um achado.
  const agrupado = new Map();
  for (const a of lista) {
    const chave = a.o_que;
    if (!agrupado.has(chave)) agrupado.set(chave, []);
    agrupado.get(chave).push(a.onde);
  }
  for (const [o_que, ondes] of [...agrupado.entries()].slice(0, 25)) {
    console.log(`  • ${o_que}`);
    console.log(`      em: ${ondes.slice(0, 6).join(', ')}${ondes.length > 6 ? ` (+${ondes.length - 6})` : ''}`);
  }
}

if (aceitos.length) {
  const unicos = new Map(aceitos.map((a) => [a.o_que, a]));
  console.log(`\nACEITOS (fora do nosso controle): ${unicos.size}`);
  for (const a of unicos.values()) console.log(`  • ${a.o_que}\n      motivo: ${a.motivo}`);
}

writeFileSync(
  `retratos/auditoria/relatorio-${qualNavegador}.json`,
  JSON.stringify({ achados, aceitos }, null, 2),
);

console.log(`\nrelatório: retratos/auditoria/relatorio-${qualNavegador}.json`);
process.exit(porSeveridade('bloqueante').length > 0 ? 1 : 0);
