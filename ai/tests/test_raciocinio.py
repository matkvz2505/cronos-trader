"""Testes do dossiê ao vivo — a tela não pode se contradizer.

Este módulo não verifica se o motor decide bem: isso é o backtest. Verifica se o que ele
**mostra** bate com o que ele **usou**. É uma classe de defeito que nenhum teste de
padrão pega, que não aparece em nenhum gráfico, e que a camada de IA encontrou na
primeira chamada que fez em 10/08/2026:

    "Os timeframes de 15 e 30 min são rotulados como tendência de alta, mas os ADX
     medidos são 34% e 10%; abaixo de 20 o próprio motor classifica como lateral."

Não havia contradição no motor — havia duas escalas debaixo de um rótulo só. Mas um
produto cujo diferencial é *mostrar a conta* não pode exigir que o leitor reconstrua a
normalização para descobrir que o número não está errado.
"""

from __future__ import annotations

from datetime import datetime, timedelta

import pytest

from trader_ai import multitimeframe as mtf
from trader_ai import raciocinio as rac
from trader_ai.limiares import PADRAO
from trader_ai.tipos import Candle, Serie, Timeframe

TS = datetime(2026, 8, 3, 9, 0)  # segunda-feira, abertura


def _serie_m5(n: int = 800) -> Serie:
    """Uma perna de alta seguida de lateralização, para que os timeframes discordem.

    Série monótona faria todo timeframe marcar a mesma coisa e o teste passaria por
    coincidência. O que se quer aqui é justamente o caso em que 60min e 15min têm
    vereditos diferentes.
    """
    preco = 130_000.0
    candles: list[Candle] = []
    for i in range(n):
        if i < n // 2:
            passo, alcance = 45.0, 60.0
        else:
            passo, alcance = (30.0 if i % 2 else -30.0), 70.0
        abertura = preco
        fechamento = preco + passo
        candles.append(
            Candle(
                ts=TS + timedelta(minutes=5 * i),
                abertura=abertura,
                maxima=max(abertura, fechamento) + alcance,
                minima=min(abertura, fechamento) - alcance,
                fechamento=fechamento,
                volume=1_000.0 + (i % 7) * 50,
            )
        )
        preco = fechamento
    return Serie("WIN", Timeframe.M5, candles)


def _series() -> dict[Timeframe, Serie]:
    base = _serie_m5()
    return {Timeframe.M5: base, **mtf.montar_conjunto(base)}


# ---------------------------------------------------------------------------
# A incoerência do ADX
# ---------------------------------------------------------------------------


def test_conta_do_adx_mostra_o_adx_e_nao_a_forca_normalizada():
    """O número sob o rótulo "ADX" tem que estar na escala do limiar que ele enfrenta.

    Este é o teste da incoerência original. Um valor de `0,34` exibido como "ADX" ao lado
    da frase "abaixo de 20 vira LATERAL" dá razão a quem concluir que o motor se
    contradiz — e dava, para o leitor humano e para o LLM.
    """
    dossie = rac.ler(_series())
    assert dossie.timeframes, "o dossiê precisa de pelo menos um timeframe para o teste valer"

    for leitura in dossie.timeframes:
        adx = next((c for c in leitura.contas if c.rotulo.startswith("ADX")), None)
        assert adx is not None, f"{leitura.timeframe} saiu sem a conta do ADX"

        medido = float(adx.valor.replace(",", "."))
        if leitura.tendencia == "lateral":
            continue
        # Tendência declarada exige ADX acima do limiar. Se o valor exibido não atende,
        # ou o motor está errado ou a tela está mostrando outra grandeza.
        assert medido >= PADRAO.adx_lateral_max, (
            f"{leitura.timeframe} rotulado como {leitura.tendencia} exibindo ADX {medido} "
            f"— abaixo do limiar {PADRAO.adx_lateral_max}"
        )


def test_formula_da_conta_do_adx_explica_a_forca():
    """A fórmula tem que carregar as duas escalas, senão a ambiguidade volta pela copy.

    Com uma exceção que é o ponto: quando o veredito é LATERAL por *indefinição* — ADX
    forte, mas médias e estrutura apontando para lados opostos —, o limiar não é o motivo,
    e citá-lo ali convidaria de volta exatamente a leitura errada ("ADX 100, limiar 20, e
    diz lateral?"). Nesse caso a fórmula diz o motivo verdadeiro.
    """
    dossie = rac.ler(_series())
    for leitura in dossie.timeframes:
        adx = next(c for c in leitura.contas if c.rotulo.startswith("ADX"))
        medido = float(adx.valor.replace(",", "."))

        if leitura.tendencia != "lateral":
            assert str(int(PADRAO.adx_lateral_max)) in adx.formula
            assert f"{leitura.forca_tendencia:.0%}" in adx.formula
        elif medido < PADRAO.adx_lateral_max:
            assert str(int(PADRAO.adx_lateral_max)) in adx.formula
        else:
            assert "indefinição" in adx.formula


# ---------------------------------------------------------------------------
# Painel × viés: um rótulo por timeframe, não dois
# ---------------------------------------------------------------------------


def test_painel_le_o_mesmo_candle_que_o_vies():
    """A tabela de timeframes e o viés não podem discordar sobre o mesmo timeframe.

    O painel lia `len - 1` e o viés lê `indice_fechado_em`. Nos timeframes maiores o
    último candle está EM FORMAÇÃO, então às 15h32 a linha de 60min falava do candle das
    15h enquanto o viés falava do das 14h. Dois rótulos, mesma tela, ambos "certos".
    """
    series = _series()
    base = series[Timeframe.M5]
    ts = base[len(base) - 1].ts

    dossie = rac.ler(series)
    por_rotulo = {t.timeframe: t for t in dossie.timeframes}

    for tf in mtf.TIMEFRAMES_DE_VIES:
        serie_tf = series[tf]
        j = mtf.indice_fechado_em(serie_tf, ts)
        assert j is not None
        leitura = por_rotulo[tf.rotulo]
        assert leitura.momento == serie_tf[j].ts.isoformat(), (
            f"{tf.rotulo}: o painel leu {leitura.momento} e o viés leu {serie_tf[j].ts}"
        )


def test_painel_exercita_de_fato_o_caso_do_candle_em_formacao():
    """Guarda contra um teste que passa por a série terminar em hora cheia.

    Sem isto, `indice_fechado_em` e `len - 1` coincidiriam e o teste acima nunca provaria
    nada.
    """
    series = _series()
    base = series[Timeframe.M5]
    ts = base[len(base) - 1].ts
    h1 = series[Timeframe.H1]
    assert mtf.indice_fechado_em(h1, ts) != len(h1) - 1


def test_tendencia_do_painel_bate_com_o_voto_do_vies():
    """O mesmo timeframe, o mesmo veredito — nas duas partes da tela."""
    series = _series()
    base = series[Timeframe.M5]
    limiares = PADRAO.para_timeframe(Timeframe.M5)
    vies = mtf.calcular_vies(
        {tf: s for tf, s in series.items() if tf.value > Timeframe.M5.value},
        base[len(base) - 1].ts,
        limiares,
    )

    dossie = rac.ler(series)
    por_rotulo = {t.timeframe: t.tendencia for t in dossie.timeframes}

    for rotulo, voto in vies.votos.items():
        assert por_rotulo[rotulo] == voto, (
            f"{rotulo}: painel diz {por_rotulo[rotulo]}, viés diz {voto}"
        )


# ---------------------------------------------------------------------------
# Serialização
# ---------------------------------------------------------------------------


def test_para_dict_carrega_o_momento_de_cada_timeframe():
    """Sem `momento` no JSON, a tela não tem como avisar que leu candle fechado."""
    dados = rac.para_dict(rac.ler(_series()))
    assert dados["timeframes"]
    for linha in dados["timeframes"]:
        assert linha["momento"]
        datetime.fromisoformat(linha["momento"])  # levanta se não for ISO


def test_dossie_nao_quebra_com_serie_curta_demais():
    base = _serie_m5(n=10)
    with pytest.raises(ValueError):
        rac.ler({Timeframe.M5: base})


# ---------------------------------------------------------------------------
# Vigilância — o funil visível, em todos os tempos
# ---------------------------------------------------------------------------


def _serie_sintetica(ativo="WDO", tf=None, n=120):
    from datetime import datetime, timedelta

    from trader_ai.tipos import Candle, Serie, Timeframe

    tf = tf or Timeframe.M5
    base = datetime(2026, 8, 13, 9, 0)
    candles, preco = [], 5200.0
    for k in range(n):
        preco += (1.5 if k % 3 else -2.0)
        candles.append(
            Candle(
                base + timedelta(minutes=tf.value * k),
                preco,
                preco + 3,
                preco - 3,
                preco + 1,
                500.0,
            )
        )
    return Serie(ativo, tf, candles)


def test_varredura_cobre_todos_os_timeframes_disponiveis():
    """O motor emitia só em 5min e os outros três tempos não eram nem avaliados."""
    from datetime import datetime

    from trader_ai import vigilancia as vig
    from trader_ai.tipos import Timeframe

    series = {tf: _serie_sintetica(tf=tf) for tf in vig.TIMEFRAMES}
    v = vig.varrer(series, "WDO", agora=datetime(2026, 8, 14))

    vistos = {c.timeframe for c in v.candidatos}
    assert len(vistos) >= 2, f"varredura ficou presa em poucos tempos: {vistos}"
    assert Timeframe.M5.rotulo in vistos


def test_candidato_sabe_a_distancia_ate_virar_entrada():
    """A ordenação da lista é por 'quanto faltou', não por score absoluto: o que interessa
    é quem chegou perto de virar entrada sem virar."""
    from trader_ai.vigilancia import Candidato

    c = Candidato(
        ativo="WDO", timeframe="5min", ts="2026-08-13T11:20:00", hora="11:20",
        padrao="Engolfo de Baixa", padrao_id="engolfo_baixa", direcao="baixa",
        forca=0.8, score=0.42, corte=0.45, estagio="score",
        motivo="confluência insuficiente", faltou="faltaram 0.03",
        tendencia="alta", janela_pregao="manha",
    )
    assert c.distancia_do_corte == pytest.approx(0.03)

    from dataclasses import replace

    aprovado = replace(c, score=0.59, estagio="aprovado")
    assert aprovado.distancia_do_corte < 0


def test_aprovado_vem_antes_e_no_fio_separa_perto_de_longe():
    from datetime import datetime

    from trader_ai import vigilancia as vig

    series = {tf: _serie_sintetica(tf=tf) for tf in vig.TIMEFRAMES}
    v = vig.varrer(series, "WDO", agora=datetime(2026, 8, 14))

    estagios = [c.estagio for c in v.candidatos]
    if "aprovado" in estagios:
        assert estagios[0] == "aprovado", "aprovado tem que abrir a lista"

    for c in v.no_fio:
        assert c.estagio != "aprovado"
        assert 0 < c.distancia_do_corte <= 0.05


def test_varredura_nunca_lista_setup_de_candle_em_formacao():
    """Lista que muda sozinha entre dois olhares destrói a confiança na tela inteira."""

    from datetime import timedelta

    from trader_ai import vigilancia as vig
    from trader_ai.tipos import Timeframe

    serie = _serie_sintetica(tf=Timeframe.M5, n=120)
    ultimo = serie[len(serie) - 1].ts
    # `agora` no meio do último candle: ele ainda não fechou.
    v = vig.varrer({Timeframe.M5: serie}, "WDO", agora=ultimo + timedelta(minutes=2))
    assert all(c.ts < ultimo.isoformat() for c in v.candidatos)
