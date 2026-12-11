"""Limiares do motor — todo número mágico do sistema mora aqui.

Dois motivos para centralizar:

1. **Calibração.** O backtest (Sprint 4) precisa varrer combinações de limiares. Se eles
   estivessem espalhados pelos detectores, não haveria o que varrer.
2. **Auditoria.** Quando um sinal parecer errado, a pergunta é sempre "com que limiar isso
   disparou?". Aqui a resposta está num arquivo só.

Nenhum valor está em pontos ou reais. Tudo é fração da amplitude do candle ou múltiplo de
ATR — ver docs/ARQUITETURA.md, camada 1.
"""

from __future__ import annotations

from dataclasses import dataclass, replace

from .tipos import Timeframe


@dataclass(frozen=True, slots=True)
class Limiares:
    # ------------------------------------------------------------------
    # Geometria do candle isolado
    # ------------------------------------------------------------------

    doji_corpo_pct_max: float = 0.10
    """Corpo <= 10% da amplitude = doji. O ebook diz 'pouco ou nenhum corpo' (p.5)."""

    corpo_pequeno_pct_max: float = 0.30
    """'Corpo pequeno' do martelo, estrela e spinning top."""

    corpo_longo_atr_min: float = 0.80
    """'Corpo longo' — corpo >= 0.8 ATR. Distingue candle relevante de ruído."""

    marubozu_sombra_pct_max: float = 0.05
    """Marubozu 'não tem sombra'. O ebook admite (p.5): 'na prática podem ter sombra
    mínima'. 5% da amplitude de cada lado é essa prática."""

    marubozu_corpo_pct_min: float = 0.90

    sombra_longa_ratio: float = 2.0
    """Sombra 'longa' = pelo menos 2x o corpo. O ebook cita esse número no spinning top
    (p.6) e ressalva que não é obrigatório — por isso é limiar, não dogma."""

    sombra_curta_pct_max: float = 0.15
    """'Pouca ou nenhuma sombra' — até 15% da amplitude."""

    candle_forca_atr_min: float = 1.20
    """'Candle de força': amplitude >= 1.2 ATR…"""

    candle_forca_corpo_pct_min: float = 0.60
    """…e corpo ocupando pelo menos 60% dela. As duas condições juntas — amplitude
    grande com corpo pequeno é indecisão volátil, não força."""

    # ------------------------------------------------------------------
    # Gaps e coincidências
    # ------------------------------------------------------------------

    tolerancia_gap_atr: float = 0.05
    """Folga para considerar que houve gap, em ATR.

    O parâmetro mais sensível do motor. Dentro do pregão o preço é contínuo e gap
    estrito quase não existe; sem folga, ~8 padrões do ebook nunca disparariam.
    Com folga demais, qualquer sobreposição vira 'gap' e eles disparam sempre.
    O backtest deve calibrar isto por timeframe antes de qualquer outra coisa.
    Ver docs/ERRATA-EBOOK.md item 10.
    """

    coincidencia_atr: float = 0.10
    """Dois preços 'coincidem' se distam menos que 0.1 ATR.

    Necessário para Alinhamento na baixa/alta e Linhas de Reunião, que no texto exigem
    fechamentos iguais. Igualdade exata em float, com tick de 5 pontos no WIN, seria
    um detector que nunca dispara.
    """

    # ------------------------------------------------------------------
    # Contexto
    # ------------------------------------------------------------------

    adx_periodo: int = 14
    adx_lateral_max: float = 20.0
    """ADX abaixo disto = LATERAL. Padrões de reversão perdem peso: não há tendência
    para reverter."""

    adx_forte_min: float = 25.0

    atr_periodo: int = 14
    ema_rapida: int = 9
    ema_lenta: int = 21
    swing_lookback: int = 5
    """Candles de cada lado para confirmar um topo/fundo pivô."""

    tendencia_min_candles: int = 30
    """Histórico mínimo antes de afirmar qualquer tendência."""

    # ------------------------------------------------------------------
    # Pullback à média — a entrada A FAVOR da tendência
    # ------------------------------------------------------------------

    pullback_toque_atr: float = 0.35
    """Quão perto da EMA(9) o recuo precisa chegar para contar como toque.

    Existe porque o catálogo do ebook não sabe comprar uma alta. Medido: das operações do
    backtest, 92% (WDO) e 98% (WIN) são CONTRA a tendência — 45 dos 60 padrões são de
    reversão, e reversão numa alta é venda por definição. A família de continuação, que
    seria a entrada a favor, tem 6 de 8 detectores que exigem gap e por isso disparam
    **zero vezes em 120.000 candles**: dentro de um pregão contínuo a abertura de um
    candle é o fechamento do anterior, e gap de range inteiro é aritmeticamente impossível.

    Frouxo demais e qualquer respiro vira "pullback"; apertado demais e o padrão nunca
    dispara, que é a situação de hoje com os padrões de gap."""

    pullback_ruptura_atr: float = 0.50
    """Até onde o recuo pode furar a SMA(21) e ainda ser recuo.

    Abaixo disso deixou de ser respiro dentro da tendência e virou possível virada — e a
    diferença entre comprar a correção e comprar a queda é exatamente esta linha."""

    pullback_retomada_pct_min: float = 0.50
    """Onde o candle de retomada precisa fechar dentro da própria amplitude.

    Fração, não ATR: é geometria interna do candle, como `corpo_pct`. Um candle que sobe
    e fecha no meio do range não é retomada, é indecisão — e comprar indecisão no fim de
    um recuo é comprar o meio da faixa."""

    # ------------------------------------------------------------------
    # Confluência — multiplicadores aplicados ao score bruto
    # ------------------------------------------------------------------

    bonus_fibonacci: float = 0.35
    """Padrão numa retração **medida como relevante naquele ativo**.

    Escalado por `fibonacci.relevancia()`, que só reconhece níveis com pico local
    comprovado. Hoje: WDO em 50%; o WIN não ganha bônus de Fibonacci nenhum.
    """

    bonus_media: float = 0.25
    bonus_suporte_resistencia: float = 0.30
    bonus_volume: float = 0.20
    penalidade_volume_fraco: float = 0.15
    bonus_correlacao: float = 0.10
    penalidade_correlacao_contra: float = 0.20
    bonus_zona_quente: float = 0.25
    """Bônus extra quando Fibonacci, média e S/R apontam para o MESMO preço. É o sinal
    mais forte que o motor produz: três leituras independentes concordando é onde há
    ordem de verdade no book."""

    tolerancia_zona_atr: float = 0.25
    """Distância máxima, em ATR, para o padrão 'estar' numa zona."""

    penalidade_volatilidade_baixa: float = 0.30
    atr_minimo_operavel: float = 0.60
    """ATR abaixo de 60% da média: o movimento não paga spread + corretagem."""

    # ------------------------------------------------------------------
    # Regime de médias (9 / 21 / 200 / 400-Wilder)
    # ------------------------------------------------------------------

    bonus_regime_medias: float = 0.30
    """Médias empilhadas a favor do sinal."""

    penalidade_regime_contra: float = 0.35
    """Médias empilhadas contra. Maior que o bônus de propósito: entrar contra estrutura
    definida erra mais do que entrar a favor acerta."""

    esticamento_maximo_atr: float = 2.0
    """Distância do preço à SMA21 a partir da qual a entrada começa a ser penalizada."""

    penalidade_esticamento: float = 0.18
    """Por ATR de excesso além do limite. Comprar 3 ATR acima da média de viés é comprar
    o fim do impulso — acerta a direção e perde dinheiro."""

    # ------------------------------------------------------------------
    # Multi-timeframe
    # ------------------------------------------------------------------

    bonus_mtf_alinhado: float = 0.30
    """15/30/60min todos concordando com o gatilho de 5min."""

    score_minimo_contra_vies: float = 0.85
    """Contra o viés dos timeframes maiores, só passa sinal quase perfeito.
    Na prática, quase nada passa — e é essa a intenção."""

    usar_peso_horario: bool = False
    """Aplica o peso da janela do pregão no score. **Desligado, e é a única mudança de
    hoje que a medição aprovou.**

    Os pesos foram calibrados sobre a base que estava 3 horas deslocada: cada um ficou
    preso à janela errada. O 1,15 que eu dei à "tendência da manhã" premiava operações que
    de fato aconteciam no meio da tarde. **Peso errado é pior que peso nenhum** — ele não
    só deixa de ajudar, ele empurra o score na direção errada de forma sistemática.

    Walk-forward de 4 janelas, 60.000 candles por ativo:

        WDO   +0,001R  ->  +0,088R
        WIN   -0,060R  ->  +0,019R

    O que dá crédito a este resultado, e não ao R:R 2,5 que também melhorou os dois:

    - **Hipótese pré-registrada.** A contaminação era conhecida antes de medir, desde a
      correção do fuso. Não é o melhor número de uma varredura.
    - **O `n` quase não muda** (254→247, 297→300): não é efeito de filtro, é remoção de
      distorção. Uma melhora que vem junto com queda grande de amostra costuma ser só
      sobrevivência dos sortudos.
    - **Mecanismo explicável**, e a explicação prevê o sinal do efeito.

    Ficam desligados até serem **remedidos** sobre a base corrigida. Voltar a ligá-los com
    os números antigos seria reintroduzir o bug de fuso pela porta dos fundos.

    A remedição existe e é `usar_peso_janela_medido`, abaixo. Esta flag continua aqui só
    para reproduzir o comportamento histórico numa comparação."""

    usar_peso_janela_medido: bool = False
    """Aplica o peso de janela **medido no treino**, não o palpite.

    A diferença com `usar_peso_horario` é toda a diferença: lá os pesos são constantes
    escritas à mão em `JANELAS_B3`; aqui eles saem de `backtest.calibrar_janelas()`, que
    lê a expectância por janela da janela de TREINO do walk-forward e a aplica na de
    teste. É a mesma mecânica que já calibra a confiabilidade dos padrões.

    Derivar peso da base inteira e depois medir na base inteira seria ajustar e testar no
    mesmo dado — o erro que o walk-forward existe para impedir. Por isso a calibração
    entra dentro do laço, e não antes dele.

    **Desligada porque a medição a reprovou — por falta de amostra, não por a ideia ser
    ruim.** Em 60.000 candles por ativo, três janelas de treino, o exercício inteiro
    produziu **um único peso**: `manha = 1,22` no WIN, numa das três janelas, `nan` nas
    outras duas. No WDO nenhuma janela calibrou, e por isso as linhas de peso medido saem
    **idênticas bit a bit** à linha sem peso:

        sem peso (produção)      WDO +0,088R / 247      WIN +0,019R / 300
        peso medido no treino    WDO +0,088R / 247      WIN −0,007R / 316
        peso medido, amostra 60  WDO +0,088R / 247      WIN +0,019R / 300

    A terceira linha é o controle: com o corte em 60 nada calibra em lugar nenhum e os dois
    ativos voltam exatamente ao ponto de partida. Toda a diferença vinha daquele 1,22
    solitário — que sozinho levou o WIN de +0,019R para −0,007R.

    A aritmética prevê o resultado e diz quando ele mudaria: ~82 operações por janela de
    walk-forward divididas em cinco faixas de horário dão ~16 por faixa, contra um corte de
    30. **A condição para retestar é medível**: ≥30 operações por faixa por janela de
    treino, ou seja umas 5× a contagem de trades de hoje. Antes disso, medir de novo dá o
    mesmo. Ver `docs/ESTUDOS.md` §0.3."""

    peso_janela_k: float = 1.0
    """Quanto de expectância vira peso: `peso = 1 + k × expectância_R`.

    Uma janela que mede +0,20R sai com 1,20. Linear e com um parâmetro só de propósito —
    qualquer forma mais rica seria mais um grau de liberdade para ajustar ao teste, e o
    problema aqui nunca foi falta de flexibilidade."""

    peso_janela_piso: float = 0.70
    peso_janela_teto: float = 1.30
    """Trava do multiplicador. Uma janela com 31 operações e −0,8R de expectância não é
    evidência de que ela vale 0,2× — é amostra pequena com cauda pesada. O piso impede
    que uma janela seja apagada por um azar medido."""

    amostra_minima_janela: int = 30
    """Operações mínimas numa janela do pregão para o peso dela ser medido.

    Separado de `amostra_minima_confiabilidade` de propósito, mesmo começando no mesmo
    valor: são duas perguntas diferentes (quantos trades sustentam a taxa de um padrão ×
    quantos sustentam o peso de um horário) e, sobretudo, mexer numa não pode mexer na
    outra. Um experimento que variasse as duas de uma vez não isolaria nada — que é o
    erro que este arquivo inteiro existe para não repetir."""

    vetar_contra_vizinho: bool = False
    """Viés neutro POR DISCORDÂNCIA veta se o timeframe vizinho contraria a entrada.

    **Desligado porque a medição o reprovou.** A ideia era boa e o caso que a motivou era
    real — em 10/08/2026 o motor vendeu WDO com o 15min em alta, e o trade foi estopado.
    Mas no walk-forward a regra piora os DOIS ativos: WDO −0,036R, WIN −0,015R. Consistente
    nos dois, que é exatamente o critério para acreditar num efeito — e aqui o efeito é
    negativo.

    A leitura provável: o 15min contrariar o gatilho é comum em pullback, e pullback é
    onde entrada de reversão nasce. O veto matava o setup junto com o erro.

    Fica no código, desligado, porque a hipótese é razoável e pode voltar a ser testada
    com outra definição de "vizinho contrário" — força mínima, por exemplo."""

    confiabilidade_sem_medicao: float | None = None
    """Confiabilidade de padrão que ainda não foi medido NESTE ativo.

    Antes o motor caía no prior do ebook — 0,70 para a Nuvem Negra, por exemplo — e esse
    número entrava no score como se fosse evidência, além de aparecer na tela escrito
    "confiabilidade do padrão em WDO: 70%". Não havia uma única medição de Nuvem Negra em
    WDO. Meio a meio é o que se sabe de um padrão não medido; o prior do ebook continua
    no catálogo como referência de leitura, não como peso.

    **`None` (usar o prior do ebook) é o padrão, porque a medição mandou.** Achatar para
    0,50 custou −0,076R no WDO, e o mecanismo aparece no número de sinais: 254 → 382. A
    regra não filtrou, **re-ranqueou**. Vários padrões disparam no mesmo candle e
    `confluencia.melhor()` escolhe um; com todas as confiabilidades iguais, o desempate
    passa a ser feito pelos outros fatores e o padrão escolhido muda — para pior.

    Isso separa duas coisas que eu tinha juntado:

    - **Usar o prior como peso** é uma escolha de modelagem, e a medição diz que ela
      seleciona melhor do que não ter informação nenhuma. Fica.
    - **Chamar o prior de "confiabilidade medida em WDO" na tela** era mentira, e
      continua sendo. Isso se conserta na apresentação, não no score — ver
      `foi_medida()`, que é o que a tela deve consultar antes de escrever "medido".

    O valor numérico (0,50) segue disponível para quem quiser re-testar a hipótese junto
    de uma mudança no critério de desempate do `melhor()`, que é o que realmente
    quebrou."""

    vetar_expectancia_negativa: bool = True
    """Padrão com expectância medida negativa e amostra suficiente não emite.

    Hoje a medição só entrava via taxa de acerto no score, onde os outros fatores a
    diluíam: o `tres_por_dentro_baixa` do WDO mede −0,300R e saiu com score 0,61."""

    # ------------------------------------------------------------------
    # Decisão e risco
    # ------------------------------------------------------------------

    folga_stop_atr: float = 0.25
    """Folga além do extremo do padrão, para não ser estopado por spread/ruído."""

    custo_maximo_em_r: float | None = None
    """Recusa o sinal cujo ATRITO, em R, passe disto. `None` desliga o filtro.

    O custo por operação em R **não depende do número de contratos** — eles se cancelam
    entre numerador e denominador — e vale `custo_por_contrato ÷ (valor_ponto ×
    risco_pontos)`. Ou seja: é função só da distância do stop, e o stop é escolha do
    motor. Isso torna o atrito uma variável filtrável, não uma taxa fixa a suportar.

    Medido em docs/ESTUDOS.md §8: o WDO opera com stop mediano de 9 pontos, o que dá
    0,133R de custo por operação contra uma expectância BRUTA de +0,088R no walk-forward.
    O atrito é maior que a vantagem, e isso é sabido no instante da emissão.

    Nasce `None` porque ainda não foi medido se filtrar ajuda: cortar stop curto também
    corta operação, e menos amostra tem seu próprio custo."""

    # ------------------------------------------------------------------
    # Fluxo (agressão comprador × vendedor)
    # ------------------------------------------------------------------

    usar_fluxo: bool = False
    """Liga o fluxo como fator de confluência. **Desligado até ser medido.**

    Delta é a primeira coisa em anos que não é geometria de candle, e isso é motivo para
    medir com MAIS cuidado, não menos. A regra é a mesma que reprovou o peso de janela
    (duas vezes), o veto do vizinho, a confiabilidade neutra e o corte por atrito: só liga
    se melhorar WDO **e** WIN no walk-forward.

    Enquanto desligado, o fluxo continua sendo coletado, gravado e exibido na tela — ele
    só não mexe no score. Ver e decidir são coisas diferentes."""

    fluxo_delta_forte: float = 0.35
    """Fração do volume do candle que caracteriza agressão desequilibrada.

    Em `delta_relativo` (−1 a +1) e não em contratos: delta bruto de 800 não significa
    nada sem saber se o candle negociou 900 ou 90.000, e um limiar absoluto quebraria
    entre WIN e WDO como um limiar em pontos quebra."""

    fluxo_absorcao_amplitude_atr: float = 0.30
    """Amplitude máxima, em ATR, para o candle contar como 'preço parado'."""

    fluxo_volume_alto: float = 1.5
    """Volume contra a média recente para absorção e exaustão contarem.

    Sem esta condição, um candle morto de baixa liquidez passaria por absorção — o oposto
    do que ela significa."""

    bonus_fluxo_a_favor: float = 0.20
    penalidade_fluxo_contra: float = 0.25
    """Absorção contra a direção do padrão pesa mais que a favor, como no regime de médias:
    entrar contra quem está absorvendo erra mais do que entrar junto acerta."""

    rr_minimo: float = 1.5
    """Abaixo disso o sinal é descartado por melhor que seja o padrão. Um padrão ótimo
    com alvo ruim continua sendo um trade ruim."""

    score_minimo_sinal: float = 0.45
    risco_por_trade_pct: float = 1.0
    perda_diaria_maxima_pct: float = 3.0
    max_trades_dia: int = 6
    """Limite contra over-trading — a causa mais comum de ruína em day trade."""

    minutos_veto_noticia: int = 15
    """Janela de ±15min em torno de evento econômico: não abrir posição nova."""

    # ------------------------------------------------------------------
    # Backtest
    # ------------------------------------------------------------------

    padroes_desligados: tuple[str, ...] = (
        "pullback_media_alta",
        "pullback_media_baixa",
    )
    """Padrões que o catálogo registra mas o motor não roda.

    Existe para o `experimento.py` conseguir isolar um padrão como isola uma flag — sem
    isso, um detector novo entra em TODAS as linhas da matriz e não há contra o que
    comparar.

    **O pullback à média nasce aqui, desligado.** Ele resolve um buraco medido (o motor
    não sabia comprar uma alta: 92% das operações contra a tendência, família de
    continuação com 6 de 8 detectores mortos por gap) e dispara bastante — 1.490 compras
    no WDO onde antes havia 142. Nada disso é evidência de que ele GANHA dinheiro, e a
    regra é a mesma que reprovou o veto do vizinho e o peso de janela: só liga depois de
    aparecer nos dois ativos no walk-forward.

    Tupla e não conjunto porque `Limiares` é frozen e precisa ser hashável."""

    amostra_minima_confiabilidade: int = 30
    """Abaixo de 30 ocorrências, mantém o prior do ebook e marca 'insuficiente'.
    Taxa de acerto sobre 4 trades não é evidência."""

    def para_timeframe(self, tf: Timeframe) -> Limiares:
        """Ajusta os limiares sensíveis ao timeframe.

        No diário há fechamento de pregão entre os candles, então gap é gap: tolerância
        zero. No intraday o preço é contínuo e a tolerância é obrigatória.
        """
        if not tf.e_intraday:
            return replace(self, tolerancia_gap_atr=0.0)
        # Quanto menor o timeframe, mais contínuo o preço e maior a folga necessária.
        folga = {5: 0.08, 15: 0.06, 30: 0.05, 60: 0.04}.get(tf.value, 0.05)
        return replace(self, tolerancia_gap_atr=folga)


PADRAO = Limiares()
"""Instância default. Detectores aceitam `limiares=None` e caem nesta."""
