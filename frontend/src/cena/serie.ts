/**
 * Série sintética para a cinemática de entrada.
 *
 * **Isto não é dado de mercado e nunca deve virar dado de mercado.** É cenário: existe
 * para que a câmera tenha por onde voar. O `ai/` continua sendo o único lugar que produz
 * série de verdade, e o `CLAUDE.md` é explícito em que dado sintético não valida nada.
 *
 * O que ele precisa acertar é uma coisa só: **parecer um gráfico, não ruído.** Um passeio
 * aleatório puro sobe e desce em degraus sem memória e o olho lê como estática. Mercado
 * tem regime — trechos que sobem, trechos que corrigem, e volatilidade que respira. Por
 * isso a deriva aqui é ela própria um processo lento (`reversão à média sobre a deriva`),
 * e a amplitude varia junto.
 *
 * **Determinístico de propósito.** A semente é fixa por padrão porque uma abertura que
 * muda a cada reload é impossível de ajustar — você nunca sabe se mexeu no parâmetro certo
 * ou se só tirou outro sorteio. E, do lado do usuário, uma abertura autoral repetível lê
 * como identidade; uma diferente toda vez lê como instabilidade.
 */

export type Vies = 'touro' | 'urso' | 'neutro';

export interface Vela {
  /** Posição na série, 0 = a mais distante da câmera. */
  indice: number;
  abertura: number;
  fechamento: number;
  maxima: number;
  minima: number;
  /** `fechamento >= abertura`. Pré-calculado porque é lido a cada frame na montagem. */
  alta: boolean;
}

/** PRNG de 32 bits (mulberry32). Pequeno, rápido e reprodutível entre navegadores —
 *  `Math.random()` não aceita semente, então não serve. */
function sorteador(semente: number): () => number {
  let estado = semente >>> 0;
  return () => {
    estado = (estado + 0x6d2b79f5) >>> 0;
    let t = estado;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Normal aproximada por soma de uniformes (Irwin–Hall, n=4, centrada e escalada).
 *  Barato e suficiente: queremos caudas suaves, não rigor estatístico. */
function normal(rnd: () => number): number {
  return (rnd() + rnd() + rnd() + rnd() - 2) * 0.9;
}

export interface OpcoesDaSerie {
  quantidade: number;
  semente?: number;
  vies?: Vies;
}

export function gerarSerie({ quantidade, semente = 20260902, vies = 'neutro' }: OpcoesDaSerie): Vela[] {
  const rnd = sorteador(semente);
  const velas: Vela[] = [];

  // A inclinação do viés é pequena de propósito. O que faz o trecho "parecer touro" é a
  // sequência de fundos ascendentes que ela produz ao longo de centenas de velas — não um
  // ângulo forte, que só empurraria a série para fora do enquadramento da câmera.
  const inclinacao = vies === 'touro' ? 0.055 : vies === 'urso' ? -0.055 : 0;

  let preco = 0;
  let deriva = inclinacao;
  let amplitude = 1;

  for (let i = 0; i < quantidade; i += 1) {
    // Deriva com reversão à média: puxa de volta para a inclinação do viés, mas vagando o
    // suficiente para gerar correções dentro da tendência. É isso que cria as pernas e os
    // repuxos que o olho reconhece como gráfico.
    deriva += (inclinacao - deriva) * 0.045 + normal(rnd) * 0.028;

    // Volatilidade também respira, e com piso: sem o piso aparecem trechos de velas
    // achatadas que lêem como falha de renderização, não como mercado parado.
    amplitude += (1 - amplitude) * 0.06 + normal(rnd) * 0.12;
    amplitude = Math.max(0.45, Math.min(2.4, amplitude));

    const abertura = preco;
    const fechamento = abertura + deriva + normal(rnd) * amplitude;

    const corpoAlto = Math.max(abertura, fechamento);
    const corpoBaixo = Math.min(abertura, fechamento);

    // Pavios saem do corpo, nunca invadem: `Math.abs` no sorteio garante sinal correto.
    const maxima = corpoAlto + Math.abs(normal(rnd)) * amplitude * 0.62;
    const minima = corpoBaixo - Math.abs(normal(rnd)) * amplitude * 0.62;

    velas.push({
      indice: i,
      abertura,
      fechamento,
      maxima,
      minima,
      alta: fechamento >= abertura,
    });

    preco = fechamento;
  }

  return centralizar(velas);
}

/**
 * Reancora a série em torno de zero e limita sua altura.
 *
 * Sem isso a câmera precisaria conhecer a escala do sorteio para saber onde apontar — e
 * como o sorteio muda com a semente, qualquer ajuste de enquadramento viraria adivinhação.
 * Depois daqui a série sempre ocupa a mesma caixa vertical, e a câmera pode ser escrita em
 * números fixos.
 */
function centralizar(velas: Vela[]): Vela[] {
  if (velas.length === 0) return velas;

  let menor = Infinity;
  let maior = -Infinity;
  for (const vela of velas) {
    if (vela.minima < menor) menor = vela.minima;
    if (vela.maxima > maior) maior = vela.maxima;
  }

  const centro = (maior + menor) / 2;
  const alcance = Math.max(maior - menor, 1e-6);
  const ALTURA_ALVO = 26; // unidades de mundo — casado com a distância da câmera na cena
  const escala = ALTURA_ALVO / alcance;

  return velas.map((vela) => ({
    ...vela,
    abertura: (vela.abertura - centro) * escala,
    fechamento: (vela.fechamento - centro) * escala,
    maxima: (vela.maxima - centro) * escala,
    minima: (vela.minima - centro) * escala,
  }));
}
