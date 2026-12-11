"""Testes dos detectores de continuação — a família que compra a favor da tendência.

Seis dos oito padrões de continuação do ebook exigem gap e por isso disparam **zero
vezes** em 120.000 candles de intraday: `gap_extremo_alta` pede que o range inteiro do
candle fique acima da máxima do anterior, e num pregão contínuo a abertura de um candle é
o fechamento do anterior. Não é raro, é impossível.

Daí o `pullback_media_*`, que não vem do ebook. Os testes negativos aqui são o que
importa: um detector de pullback frouxo vira "compre qualquer queda", que é o oposto do
que ele existe para fazer.
"""

from __future__ import annotations

from trader_ai.limiares import PADRAO
from trader_ai.tipos import Tendencia

# ---------------------------------------------------------------------------
# Pullback à média — o único par de detectores que NÃO vem do ebook
# ---------------------------------------------------------------------------


def _ctx_pullback(tendencia, ema, sma, atr=10.0):
    from trader_ai.tipos import Contexto

    return Contexto(
        tendencia=tendencia,
        forca_tendencia=0.8,
        atr=atr,
        regime_volatilidade=1.0,
        janela_pregao="manha",
        peso_horario=1.0,
        indice=50,
        adx=28.0,
        concordancia=1.0,
        ema_rapida=ema,
        media_vies=sma,
    )


def _c(abertura, maxima, minima, fechamento):
    from datetime import datetime

    from trader_ai.tipos import Candle

    return Candle(datetime(2026, 8, 10, 10, 0), abertura, maxima, minima, fechamento, 1000.0)


def test_pullback_alta_dispara_no_recuo_que_toca_a_ema_e_retoma():
    from trader_ai.padroes.continuacao import pullback_media_alta

    ctx = _ctx_pullback(Tendencia.ALTA, ema=100.0, sma=97.0)
    janela = [
        _c(104.0, 104.5, 100.5, 101.0),  # recuo
        _c(101.0, 101.5, 99.8, 100.2),   # toca a EMA
        _c(100.3, 103.0, 100.2, 102.8),  # retomada fechando no topo do range
    ]
    forca = pullback_media_alta(janela, ctx, PADRAO)
    assert forca is not None and 0.0 < forca <= 1.0


def test_pullback_alta_nao_dispara_se_o_recuo_nao_chega_na_media():
    """Preço que só andou de lado não é pullback — não houve recuo a lugar nenhum."""
    from trader_ai.padroes.continuacao import pullback_media_alta

    ctx = _ctx_pullback(Tendencia.ALTA, ema=100.0, sma=97.0)
    janela = [
        _c(112.0, 113.0, 111.0, 111.5),
        _c(111.5, 112.5, 110.8, 111.0),  # 11 pontos = 1.1 ATR acima da EMA
        _c(111.0, 114.0, 110.9, 113.8),
    ]
    assert pullback_media_alta(janela, ctx, PADRAO) is None


def test_pullback_alta_nao_dispara_se_o_recuo_afunda_a_media_de_vies():
    """A linha que separa comprar a correção de comprar a queda."""
    from trader_ai.padroes.continuacao import pullback_media_alta

    ctx = _ctx_pullback(Tendencia.ALTA, ema=100.0, sma=97.0)
    janela = [
        _c(104.0, 104.5, 99.0, 99.5),
        _c(99.5, 100.0, 91.0, 92.0),     # furou a SMA21 em 6 pontos = 0.6 ATR
        _c(92.0, 101.0, 91.5, 100.8),
    ]
    assert pullback_media_alta(janela, ctx, PADRAO) is None


def test_pullback_alta_nao_dispara_com_retomada_indecisa():
    """Candle que sobe e fecha no meio do range é indecisão, não retomada."""
    from trader_ai.padroes.continuacao import pullback_media_alta

    ctx = _ctx_pullback(Tendencia.ALTA, ema=100.0, sma=97.0)
    janela = [
        _c(104.0, 104.5, 100.5, 101.0),
        _c(101.0, 101.5, 99.8, 100.2),
        _c(100.3, 104.0, 100.2, 101.5),  # fecha em ~34% do range
    ]
    assert pullback_media_alta(janela, ctx, PADRAO) is None


def test_pullback_exige_contexto_e_o_catalogo_respeita():
    """Sem tendência declarada o padrão não deve nem ser oferecido ao detector."""
    from trader_ai.padroes.base import CATALOGO, contexto_compativel

    for pid in ("pullback_media_alta", "pullback_media_baixa"):
        spec = CATALOGO[pid]
        assert spec.tendencia_requerida is not None
        assert not contexto_compativel(spec, _ctx_pullback(Tendencia.LATERAL, 100.0, 97.0))


def test_pullback_sem_media_no_contexto_devolve_none():
    """Série curta ainda não tem SMA21. Não pode explodir — tem que declinar."""
    from trader_ai.padroes.continuacao import pullback_media_alta

    ctx = _ctx_pullback(Tendencia.ALTA, ema=None, sma=None)
    janela = [
        _c(104.0, 104.5, 100.5, 101.0),
        _c(101.0, 101.5, 99.8, 100.2),
        _c(100.3, 103.0, 100.2, 102.8),
    ]
    assert pullback_media_alta(janela, ctx, PADRAO) is None


def test_pullback_baixa_e_o_espelho_exato():
    from trader_ai.padroes.continuacao import pullback_media_baixa

    ctx = _ctx_pullback(Tendencia.BAIXA, ema=100.0, sma=103.0)
    janela = [
        _c(96.0, 99.5, 95.5, 99.0),
        _c(99.0, 100.2, 98.5, 99.8),     # repica até a EMA
        _c(99.7, 99.8, 97.0, 97.2),      # retoma a queda fechando no fundo
    ]
    forca = pullback_media_baixa(janela, ctx, PADRAO)
    assert forca is not None and 0.0 < forca <= 1.0
