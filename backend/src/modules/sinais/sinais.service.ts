import type { Prisma } from '@prisma/client';

import { NaoEncontrado } from '../../shared/erros.js';
import { ia } from '../../shared/ia.js';
import { numero, prisma } from '../../shared/prisma.js';
import type { ListarSinaisQuery } from './sinais.schemas.js';

/** Prisma devolve Decimal; a API sempre devolve number. Conversão num lugar só. */
function serializar(sinal: Record<string, unknown>) {
  const campos = [
    'entrada',
    'stop',
    'alvo',
    'riscoPontos',
    'retornoPontos',
    'rr',
    'score',
    'confiabilidade',
    'precoSaida',
    'resultadoPontos',
  ] as const;
  const saida: Record<string, unknown> = { ...sinal };
  for (const campo of campos) {
    if (saida[campo] !== null && saida[campo] !== undefined) saida[campo] = numero(saida[campo]);
  }
  return saida;
}

export async function listar(filtros: ListarSinaisQuery) {
  const where: Prisma.SinalWhereInput = {
    ...(filtros.ativo ? { ativo: filtros.ativo } : {}),
    ...(filtros.timeframe ? { timeframe: filtros.timeframe } : {}),
    ...(filtros.status ? { status: filtros.status } : {}),
    ...(filtros.direcao ? { direcao: filtros.direcao } : {}),
    ...(filtros.scoreMinimo !== undefined ? { score: { gte: filtros.scoreMinimo } } : {}),
    ...(filtros.desde ? { ts: { gte: filtros.desde } } : {}),
  };

  const [total, itens] = await Promise.all([
    prisma.sinal.count({ where }),
    prisma.sinal.findMany({
      where,
      orderBy: { ts: 'desc' },
      take: filtros.limite,
      skip: (filtros.pagina - 1) * filtros.limite,
    }),
  ]);

  return {
    total,
    pagina: filtros.pagina,
    limite: filtros.limite,
    itens: itens.map(serializar),
  };
}

export async function obter(id: string) {
  const sinal = await prisma.sinal.findUnique({
    where: { id },
    include: { anotacoes: { select: { id: true, operou: true, texto: true, criadoEm: true } } },
  });
  if (!sinal) throw new NaoEncontrado('Sinal');
  return serializar(sinal);
}

/** Sinais ainda vivos — é o que o dashboard e o WebSocket empurram. */
export async function abertos(limite = 20) {
  const itens = await prisma.sinal.findMany({
    where: { status: { in: ['ABERTO', 'ACIONADO'] } },
    orderBy: { ts: 'desc' },
    take: limite,
  });
  return itens.map(serializar);
}

export async function atualizarStatus(
  id: string,
  dados: { status: string; precoSaida?: number },
) {
  const sinal = await prisma.sinal.findUnique({ where: { id } });
  if (!sinal) throw new NaoEncontrado('Sinal');

  const encerrado = ['ALVO', 'STOP', 'EXPIRADO', 'CANCELADO'].includes(dados.status);
  const precoSaida = dados.precoSaida ?? null;

  // Resultado em pontos só faz sentido com preço de saída e com a direção certa:
  // numa venda, lucro é entrada MENOS saída.
  let resultadoPontos: number | null = null;
  if (precoSaida !== null) {
    const entrada = numero(sinal.entrada);
    resultadoPontos = sinal.direcao === 'ALTA' ? precoSaida - entrada : entrada - precoSaida;
  }

  const atualizado = await prisma.sinal.update({
    where: { id },
    data: {
      status: dados.status as never,
      precoSaida,
      resultadoPontos,
      fechadoEm: encerrado ? new Date() : null,
    },
  });
  return serializar(atualizado);
}

export async function anotar(
  sinalId: string,
  usuarioId: string,
  dados: { operou: boolean; texto?: string },
) {
  const sinal = await prisma.sinal.findUnique({ where: { id: sinalId }, select: { id: true } });
  if (!sinal) throw new NaoEncontrado('Sinal');

  return prisma.anotacaoSinal.upsert({
    where: { sinalId_usuarioId: { sinalId, usuarioId } },
    create: { sinalId, usuarioId, operou: dados.operou, texto: dados.texto ?? null },
    update: { operou: dados.operou, texto: dados.texto ?? null },
  });
}

/**
 * Dispara uma análise no motor e devolve o que ele encontrou.
 *
 * O motor persiste os sinais do lado Python (upsert idempotente pela chave
 * `ativo+timeframe+ts+padraoId`), então chamar duas vezes não duplica nada.
 */
export async function analisarAgora(ativo: string, timeframe: string, capital: number) {
  return ia.analisar(ativo, timeframe, capital, true);
}

/**
 * Placar por padrão, com o resultado que o usuário de fato viveu.
 *
 * **Lê `resultadoR`, não recalcula.** Esta função já computou a expectância por conta
 * própria — `ALVO → +rr`, `STOP → −1` — e divergia do motor em três frentes: usava o R:R
 * *planejado* em vez do resultado que aconteceu, assumia preenchimento exato nos dois
 * extremos, e não descontava custo nenhum. Era o número que a tela de alertas exibia como
 * "expectância medida", e que o filtro de qualidade usava para decidir o que mostrar.
 *
 * Converter ponto em real é conhecimento de `instrumentos.py` (um ponto de WDO vale 50×
 * um de WIN) e o motor grava o líquido ao fechar o sinal. Aqui só se faz média — é a
 * regra do repositório: o backend nunca reimplementa regra do motor, porque duas
 * implementações da mesma conta divergem em uma semana.
 *
 * Sinais fechados ANTES desta mudança não têm `resultadoR` e ficam de fora do placar em
 * vez de entrar por uma fórmula diferente. Amostra menor e honesta é melhor que amostra
 * cheia e misturada.
 */
export async function desempenho(ativo?: string) {
  const encerrados = await prisma.sinal.findMany({
    where: {
      status: { in: ['ALVO', 'STOP'] },
      resultadoR: { not: null },
      ...(ativo ? { ativo } : {}),
    },
    select: {
      padraoId: true,
      padraoNome: true,
      status: true,
      resultadoR: true,
      custoR: true,
    },
  });

  const mapa = new Map<
    string,
    { nome: string; n: number; acertos: number; somaR: number; somaCusto: number }
  >();
  for (const s of encerrados) {
    const atual =
      mapa.get(s.padraoId) ??
      { nome: s.padraoNome, n: 0, acertos: 0, somaR: 0, somaCusto: 0 };
    atual.n += 1;
    if (s.status === 'ALVO') atual.acertos += 1;
    atual.somaR += numero(s.resultadoR);
    atual.somaCusto += numero(s.custoR);
    mapa.set(s.padraoId, atual);
  }

  return [...mapa.entries()]
    .map(([padraoId, v]) => ({
      padraoId,
      nome: v.nome,
      ocorrencias: v.n,
      acertos: v.acertos,
      taxaAcerto: v.n ? v.acertos / v.n : 0,
      /**
       * LÍQUIDA de custo — é o que decide se o padrão paga a própria operação.
       *
       * O nome diz `Liquida` porque `expectanciaR`, sem qualificador, significa BRUTO em
       * todos os outros endpoints (`/backtest`, `/mercado/calibracao`, `/diario`) e em
       * todo o `docs/ESTUDOS.md`. Um mesmo nome carregando duas escalas é o defeito que
       * já apareceu neste produto com o ADX, onde `10%` de força e `20` de ADX bruto
       * dividiam um rótulo e faziam o motor parecer contraditório.
       */
      expectanciaLiquidaR: v.n ? v.somaR / v.n : 0,
      /**
       * BRUTA, reconstruída somando o atrito de volta. Existe para comparar com os
       * estudos, que são todos brutos — sem ela seria impossível dizer se um padrão
       * mudou ou se só a régua mudou.
       */
      expectanciaBrutaR: v.n ? (v.somaR + v.somaCusto) / v.n : 0,
      /** O atrito médio, para a tela poder mostrar quanto do bruto o custo levou. */
      custoR: v.n ? v.somaCusto / v.n : 0,
      // Abaixo de 30 ocorrências não há evidência — a tela precisa dizer isso.
      suficiente: v.n >= 30,
    }))
    .sort((a, b) => b.expectanciaLiquidaR - a.expectanciaLiquidaR);
}

export async function resumo() {
  const [abertosCount, hoje, encerrados] = await Promise.all([
    prisma.sinal.count({ where: { status: { in: ['ABERTO', 'ACIONADO'] } } }),
    prisma.sinal.count({
      where: { ts: { gte: new Date(new Date().setHours(0, 0, 0, 0)) } },
    }),
    prisma.sinal.findMany({
      // Mesma correção de `desempenho()`: lê o R líquido que o motor gravou em vez de
      // recalcular `ALVO → +rr` / `STOP → −1`. Aquela fórmula usava o R:R planejado, não
      // o resultado, e não descontava custo — duas divergências em relação ao motor, na
      // função que alimenta o número grande do topo da Mesa.
      where: { status: { in: ['ALVO', 'STOP'] }, resultadoR: { not: null } },
      select: { status: true, resultadoR: true },
      take: 500,
      orderBy: { ts: 'desc' },
    }),
  ]);

  const acertos = encerrados.filter((s) => s.status === 'ALVO').length;
  const somaR = encerrados.reduce((acc, s) => acc + numero(s.resultadoR), 0);

  return {
    abertos: abertosCount,
    emitidosHoje: hoje,
    encerrados: encerrados.length,
    taxaAcerto: encerrados.length ? acertos / encerrados.length : 0,
    /** LÍQUIDA de custo. */
    expectanciaR: encerrados.length ? somaR / encerrados.length : 0,
    amostraSuficiente: encerrados.length >= 30,
  };
}


/**
 * Os comentários da IA sobre as operações do dia, agrupados por sinal.
 *
 * Lidos do banco e não de memória: o comentário do marco `nasceu` pode ter sido gravado
 * às 10h e quem abre a aba às 15h precisa vê-lo. Um feed em memória perderia justamente o
 * histórico que dá sentido ao comentário atual.
 */
export async function acompanhamentos(ativo?: string, limite = 40) {
  const itens = await prisma.acompanhamentoSinal.findMany({
    where: ativo ? { sinal: { ativo } } : undefined,
    orderBy: { criadoEm: 'desc' },
    take: limite,
    include: {
      sinal: {
        select: {
          ativo: true,
          padraoNome: true,
          direcao: true,
          status: true,
          ts: true,
        },
      },
    },
  });

  return itens.map((a) => ({
    id: a.id,
    sinalId: a.sinalId,
    marco: a.marco,
    leitura: a.leitura,
    atencao: a.atencao,
    progressoR: numero(a.progressoR),
    volumeRelativo: numero(a.volumeRelativo),
    modelo: a.modelo,
    tokens: a.tokens,
    criadoEm: a.criadoEm,
    ativo: a.sinal.ativo,
    padraoNome: a.sinal.padraoNome,
    direcao: a.sinal.direcao,
    status: a.sinal.status,
  }));
}
