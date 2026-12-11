/** Contratos da API. Espelham o que o backend devolve — mudou lá, muda aqui. */

export type Ativo = 'WIN' | 'WDO';
export type Timeframe = 'M5' | 'M15' | 'M30' | 'H1' | 'D1';
export type Direcao = 'ALTA' | 'BAIXA';
export type StatusSinal = 'ABERTO' | 'ACIONADO' | 'ALVO' | 'STOP' | 'EXPIRADO' | 'CANCELADO';

export interface Usuario {
  id: string;
  nome: string;
  email: string;
  papel: 'USUARIO' | 'ADMIN';
  capital: number;
  criadoEm: string;
  ultimoLogin: string | null;
}

export interface Sessao {
  usuario: Usuario;
  accessToken: string;
  refreshToken: string;
  expiraEm: string;
}

export interface Fator {
  nome: string;
  multiplicador: number;
  detalhe: string;
}

/**
 * A tese do sinal — o dossiê que responde por quê, quando, onde e o que invalida.
 *
 * Congelada no momento da emissão: reconstruí-la depois daria outra resposta, porque o
 * mercado já andou. É o registro do que se sabia na hora de decidir.
 */
export interface Tese {
  onde: string;
  quando: string;
  porque: string[];
  contra: string[];
  invalidacao: string;
  confianca: 'alta' | 'media' | 'baixa';
  confiancaMotivo: string;
}

export interface Sinal {
  id: string;
  tese: Tese | null;
  ativo: Ativo;
  timeframe: Timeframe;
  ts: string;
  direcao: Direcao;
  padraoId: string;
  padraoNome: string;
  entrada: number;
  stop: number;
  alvo: number;
  origemAlvo: string;
  riscoPontos: number;
  retornoPontos: number;
  rr: number;
  contratos: number;
  score: number;
  confiabilidade: number;
  fatores: Fator[];
  observacoes: string[];
  zonaQuente: boolean;
  viesMtf: string | null;
  status: StatusSinal;
  precoSaida: number | null;
  resultadoPontos: number | null;
  fechadoEm: string | null;
  criadoEm: string;
}

export interface Candle {
  ts: string;
  abertura: number;
  maxima: number;
  minima: number;
  fechamento: number;
  volume: number;
}

export interface Deteccao {
  ts: string;
  padraoId: string;
  padraoNome: string;
  direcao: string;
  forca: number;
  scoreBruto: number;
}

export type PeriodoDiario = 'dia' | 'semana' | 'mes';

export interface LinhaDesempenhoPeriodo {
  chave: string;
  n: number;
  acertos: number;
  taxa: number;
  expectanciaR: number;
  resultadoR: number;
}

/** Fechamento de período + a preparação do próximo pregão. */
export interface Fechamento {
  ativo: Ativo;
  periodo: PeriodoDiario;
  inicio: string;
  fim: string;
  proximoPregao: string;
  movimento: {
    abertura: number;
    maxima: number;
    minima: number;
    fechamento: number;
    variacaoPct: number;
    amplitude: number;
    amplitudeAtr: number;
    candles: number;
    pregoes: number;
  } | null;
  placar: {
    emitidos: number;
    acionados: number;
    alvo: number;
    stop: number;
    expirados: number;
    abertos: number;
    encerrados: number;
    taxaAcerto: number;
    taxaAcionamento: number;
    expectanciaR: number;
    resultadoR: number;
    resultadoReais: number;
    amostraSuficiente: boolean;
  };
  porPadrao: LinhaDesempenhoPeriodo[];
  porJanela: LinhaDesempenhoPeriodo[];
  destaques: string[];
  niveisAmanha: Array<{ preco: number; rotulo: string; origem: string; nota: string }>;
  contextoAtual: {
    tendencia?: string;
    forcaTendencia?: number;
    atr?: number;
    regimeMedias?: string;
    ultimoCandle?: string;
  };
}

/** Um evento que merece interromper o que o operador está fazendo. */
export type TipoAlerta =
  | 'sinal.novo'
  | 'entrada.acionada'
  | 'saida.alvo'
  | 'saida.stop'
  | 'sinal.expirado';

export interface Alerta {
  id: string;
  tipo: TipoAlerta;
  em: string;
  sinal: Sinal;
}

/**
 * Uma conta que o motor fez, com procedência.
 *
 * `formula` não é decoração: é a diferença entre "força 0,72" e "força 0,72 = média
 * harmônica de (0,9 · 0,6)". Número sem procedência na tela é pedido de fé.
 */
export interface Conta {
  rotulo: string;
  valor: string;
  formula: string;
  veredito: string;
  tom: 'neutro' | 'favoravel' | 'contrario';
}

export interface LeituraTimeframe {
  timeframe: string;
  tendencia: 'alta' | 'baixa' | 'lateral';
  forcaTendencia: number;
  fechamento: number;
  atr: number;
  regimeMedias: string;
  direcaoMedias: string;
  alinhamento: number;
  contas: Conta[];

  /**
   * Candle que esta linha leu — e nos timeframes de viés ele **não** é o mais recente.
   *
   * O motor lê ali o último candle FECHADO, porque candle em formação contém futuro.
   * Mostrar o horário é o que impede a linha de parecer atrasada: às 15h32 a linha de
   * 60min fala do candle das 14h, e é essa a leitura que decidiu o viés.
   *
   * Vem do Python como ISO **sem** `Z` (`2026-08-10T14:00:00`), diferente dos instantes
   * que passam pelo Prisma. Renderize sem forçar fuso — ver `lib/formato.ts`.
   */
  momento: string;
}

/**
 * Um padrão que apareceu e **não** virou sinal.
 *
 * É o coração da Sala. Um operador aprende mais vendo por que 40 setups foram recusados
 * do que vendo os 2 aprovados — e é a recusa explicada que separa esta ferramenta de um
 * robô que pede fé.
 */
export interface Vigilancia {
  padrao: string;
  direcao: string;
  forca: number;
  score: number;
  motivo: string;
  faltou: string;
}

export interface NivelAtivo {
  preco: number;
  rotulo: string;
  origem: 'fibonacci' | 'media' | 'estrutura';
  peso: number;
  nota: string;
}

export interface Raciocinio {
  ativo: Ativo;
  /** Timestamp do último candle — **não** é a hora atual. */
  momento: string;
  /**
   * Minutos desde o último candle. É o número que diz se a tela está de fato ao vivo:
   * sem ele, uma leitura de ontem às 15h30 tem a mesma cara de uma leitura de agora.
   */
  idadeMinutos: number;
  dadosFrescos: boolean;
  preco: number;
  variacaoDia: number;
  vies: string;
  viesDirecao: 'alta' | 'baixa' | 'neutra';
  alinhado: boolean;
  janelaPregao: string;
  operaAgora: boolean;
  veredito: string;
  timeframes: LeituraTimeframe[];
  estrutura: Estrutura;
  niveis: NivelAtivo[];
  vigiando: Vigilancia[];
  sinal: (Record<string, unknown> & { resumo: string; explicacao: string }) | null;
}

/** Um ponto de reta no espaço (tempo, preço). */
export interface PontoReta {
  ts: string | null;
  preco: number;
}

export interface Reta {
  de: PontoReta;
  ate: PontoReta;
  inclinacao: number;
}

/**
 * O desenho do gráfico — o que um analista rabisca por cima antes de decidir.
 *
 * Zonas são **faixas**, não linhas: o preço não reage num tick exato, reage numa região.
 * Desenhar linha daria a falsa precisão de "o nível é 63.400" quando é "entre 63.350 e
 * 63.450".
 */
export interface Estrutura {
  resumo: string;
  canal: {
    tipo: 'ascendente' | 'descendente' | 'lateral';
    topo: Reta;
    fundo: Reta;
    toques: number;
    larguraAtr: number;
  } | null;
  rompimentos: Array<{
    ts: string | null;
    preco: number;
    direcao: 'alta' | 'baixa';
    forcaAtr: number;
  }>;
  faixas: Array<{
    tipo: 'oferta' | 'demanda';
    precoMin: number;
    precoMax: number;
    toques: number;
    forca: number;
  }>;
  linhaTendencia: Reta | null;
  pivos: Array<{ ts: string | null; preco: number; tipo: 'topo' | 'fundo' }>;
}

export interface PadraoCatalogo {
  id: string;
  nome: string;
  familia: 'isolado' | 'reversao' | 'continuacao';
  direcao: string;
  n_candles: number;
  tendencia_requerida: string | null;
  confiabilidade_ebook: number;
  confiabilidade_medida: number | null;
  ocorrencias_medidas: number;
  pagina_ebook: number;
  exige_gap: boolean;
  derivado_por_simetria: boolean;
  observacao: string;
}

/**
 * Preço ao vivo de um ativo, empurrado pelo WebSocket.
 *
 * `idadeMinutos` é a distância entre o candle e agora, e é o campo que decide se a tela
 * pode se apresentar como tempo real. `ts` é o relógio do pregão rotulado como UTC —
 * formate com os helpers de `formato.ts`, nunca com `toLocaleString` cru.
 */
export interface TickMercado {
  ativo: Ativo;
  ts: string | null;
  preco: number | null;
  aberturaDia: number | null;
  variacaoDia: number | null;
  idadeMinutos: number | null;
}

/** Uma entrada do dia, do ponto de vista de quem operaria. Vem de `/mercado/pregao`. */
export interface EntradaPregao {
  id: string;
  ativo: Ativo;
  hora: string;
  ts: string;
  direcao: Direcao;
  padrao: string;
  janela: string;
  entrada: number;
  stop: number;
  alvo: number;
  rr: number;
  contratos: number;
  riscoPontos: number;
  score: number;
  confiabilidade: number;
  status: StatusSinal;
  resultadoPontos: number | null;
  resultadoReais: number | null;
  resultadoR: number | null;
  acionada: boolean;
  encerrada: boolean;
  observacao: string;
}

export interface PlacarPregao {
  emitidos: number;
  acionados: number;
  alvo: number;
  stop: number;
  abertos: number;
  expirados: number;
  encerrados: number;
  taxaAcerto: number;
  expectanciaR: number;
  resultadoReais: number;
  resultadoR: number;
  custoTotal: number;
}

export interface Pregao {
  dia: string;
  ativo: Ativo;
  /** O dia ainda está em curso — o placar é parcial, não resultado. */
  aberto: boolean;
  placar: PlacarPregao;
  entradas: EntradaPregao[];
}

/**
 * A leitura da IA sobre o dossiê do motor.
 *
 * `disponivel: false` não é erro — é o gateway fora, e a tela segue inteira sem isto.
 */
export interface Narrativa {
  disponivel: boolean;
  motivo?: string;
  leitura: string;
  contra: string[];
  /** Onde a tese não bate com o que foi medido. Vazio é o resultado esperado. */
  incoerencias: string[];
  atencao: string[];
  modelo: string;
  tokens: number;
}

export interface ResumoSinais {
  abertos: number;
  emitidosHoje: number;
  encerrados: number;
  taxaAcerto: number;
  expectanciaR: number;
  amostraSuficiente: boolean;
}

export interface DesempenhoPadrao {
  padraoId: string;
  nome: string;
  ocorrencias: number;
  acertos: number;
  taxaAcerto: number;

  /**
   * Expectância **LÍQUIDA de custo**, em R. É a que decide.
   *
   * Já foi bruta e calculada pelo backend como `ALVO → +rr` / `STOP → −1`, o que usava o
   * R:R planejado em vez do resultado real e não descontava atrito nenhum. O atrito não é
   * detalhe: com o stop mediano de 9 pontos que o motor usa no WDO, ele custa 0,138R por
   * operação contra uma expectância bruta de +0,088R.
   *
   * O nome carrega `Liquida` porque `expectanciaR` sem qualificador significa BRUTO em
   * todo o resto da API e em todo o `docs/ESTUDOS.md`. Um nome com duas escalas é o
   * defeito que este produto já teve com o ADX.
   */
  expectanciaLiquidaR: number;

  /** BRUTA, para comparar com os estudos — que são todos brutos. */
  expectanciaBrutaR: number;

  /** Atrito médio em R. A diferença entre as duas acima é exatamente ele. */
  custoR: number;

  suficiente: boolean;
}

export interface Saude {
  ok: boolean;
  banco: boolean;
  motor:
    | {
        ok: boolean;
        versao?: string;
        padroes?: number;
        banco?: boolean;
        bancoDetalhe?: string;
        /** `emContainer` distingue "MT5 fora" de "MT5 não pode estar aqui, por desenho". */
        mt5?: { disponivel: boolean; detalhe: string; emContainer?: boolean };
        candles?: Array<{ ativo: string; timeframe: string; total: number; ultimo: string | null }>;
      }
    | { ok: false; erro: string };
  candles: Array<{ ativo: string; timeframe: string; total: number; ultimo: string | null }> | null;
}

export interface JanelaWalkForward {
  indice: number;
  treinoExpectanciaR: number;
  testeExpectanciaR: number;
  testeTaxaAcerto: number;
  testeResultadoReais: number;
  padroesCalibrados: number;
}

export interface ResultadoBacktest {
  id: string;
  modo: 'backtest' | 'walkforward';
  expectanciaMediaForaDaAmostra?: number;
  temEdge?: boolean;
  janelas?: JanelaWalkForward[];
  sinaisGerados?: number;
  acionados?: number;
  taxaAcerto?: number;
  expectanciaR?: number;
  resultadoReais?: number;
  rebaixamentoMax?: number;
  aviso?: string;
  relatorio: string;
}

/**
 * Um comentário da IA sobre uma operação viva, num marco.
 *
 * Quatro por operação — `nasceu`, `acionou`, `meio_caminho`, `desfecho` — e não um por
 * candle. A regra de qual marco dispara mora no motor (`acompanhamento.py`); o backend
 * e a tela só leem.
 */
export interface Acompanhamento {
  id: string;
  sinalId: string;
  marco: 'nasceu' | 'acionou' | 'meio_caminho' | 'desfecho';
  leitura: string;
  atencao: string;
  /** Onde o preço estava entre stop e alvo, em múltiplos do risco. */
  progressoR: number;
  /**
   * Volume do candle contra a média recente. É `tick_volume` — **contagem de negócios,
   * sem separar compra de venda**. Nunca rotule como "força compradora" na tela.
   */
  volumeRelativo: number;
  modelo: string;
  tokens: number;
  criadoEm: string;
  ativo: Ativo;
  padraoNome: string;
  direcao: Direcao;
  status: StatusSinal;
}

/**
 * Um setup que o motor viu, com o veredito e a distância até virar entrada.
 *
 * **Não é uma entrada alternativa.** Setup que morreu no corte foi medido e recusado — a
 * lista existe para tornar a recusa visível, não para sugerir o que operar.
 */
export interface CandidatoEntrada {
  ativo: string;
  timeframe: string;
  ts: string;
  hora: string;
  padrao: string;
  padraoId: string;
  direcao: 'alta' | 'baixa' | 'neutra';
  forca: number;
  score: number;
  corte: number;
  /** Quanto faltou de score para passar. Negativo = passou do corte. */
  faltouScore: number;
  /** Em qual camada morreu: `vetado` · `score` · `mtf` · `rr` · `aprovado`. */
  estagio: 'vetado' | 'score' | 'mtf' | 'rr' | 'aprovado';
  motivo: string;
  faltou: string;
  tendencia: string;
  janelaPregao: string;
  entrada: number | null;
  stop: number | null;
  alvo: number | null;
  rr: number | null;
}

export interface Varredura {
  ativo: string;
  momento: string;
  total: number;
  porEstagio: Record<string, number>;
  aprovados: number;
  /** Recusados a menos de 0,05 de score do corte. */
  noFio: number;
  candidatos: CandidatoEntrada[];
}

/** Um preço de referência da régua do dia, com o motivo de ele existir. */
export interface NivelDoDia {
  preco: number;
  rotulo: string;
  origem: string;
  distancia: number;
}

/**
 * A régua do dia. Níveis de referência, **não sinais** — o motor ainda não pontua
 * proximidade de nível, e não vai pontuar antes de o walk-forward dizer que ajuda.
 */
export interface Regua {
  ativo: string;
  momento: string;
  precoAtual: number;
  gapAberto: boolean;
  /** BC consultando dealers: 10h, 11h, 12h e 13h, 10 minutos cada. */
  janelaPtax: boolean;
  maisProximo: { preco: number; rotulo: string } | null;
  acima: NivelDoDia[];
  abaixo: NivelDoDia[];
  todos: { preco: number; rotulo: string; origem: string }[];
}
