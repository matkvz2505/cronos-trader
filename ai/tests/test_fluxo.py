"""Testes da leitura de fluxo.

O teste que mais importa aqui é o de **absorção**, porque ela é contraintuitiva: agressão
vendedora forte com preço parado significa que alguém está COMPRANDO passivamente. Um
detector que confunda os lados inverte o sinal em todo trade de reversão — e não levanta
erro nenhum, só perde dinheiro.
"""

from __future__ import annotations

from datetime import datetime, timedelta

import pytest

from trader_ai.fluxo import (
    FluxoCandle,
    FonteAgressao,
    classificar_tick,
    consolidar,
    ler,
)

BASE = datetime(2026, 8, 13, 10, 0)


def _tick(last, flags=0, bid=0.0, ask=0.0, volume=1.0):
    return {"last": last, "flags": flags, "bid": bid, "ask": ask, "volume": volume}


def _candle(compra, venda, abertura=100.0, maxima=101.0, minima=99.0, fechamento=100.5, n=50):
    return FluxoCandle(
        ts=BASE,
        volume_compra=compra,
        volume_venda=venda,
        negocios=n,
        fonte=FonteAgressao.FLAGS,
        preco_abertura=abertura,
        preco_maxima=maxima,
        preco_minima=minima,
        preco_fechamento=fechamento,
    )


# ---------------------------------------------------------------------------
# Classificação do negócio
# ---------------------------------------------------------------------------


def test_flag_da_bolsa_ganha_da_inferencia():
    """Quando o carimbo existe não há o que inferir — nem que o preço diga o contrário."""
    # flags diz COMPRA, mas o preço está no bid (tick rule diria venda).
    assert classificar_tick(32, last=100.0, bid=100.0, ask=100.5, anterior=101.0) == "compra"
    assert classificar_tick(64, last=100.5, bid=100.0, ask=100.5, anterior=99.0) == "venda"


def test_tick_rule_usa_o_ask_e_o_bid_antes_do_candle_anterior():
    assert classificar_tick(0, last=100.5, bid=100.0, ask=100.5, anterior=None) == "compra"
    assert classificar_tick(0, last=100.0, bid=100.0, ask=100.5, anterior=None) == "venda"


def test_tick_rule_cai_no_negocio_anterior_no_meio_do_spread():
    assert classificar_tick(0, last=100.3, bid=100.0, ask=100.5, anterior=100.1) == "compra"
    assert classificar_tick(0, last=100.3, bid=100.0, ask=100.5, anterior=100.4) == "venda"
    assert classificar_tick(0, last=100.3, bid=0.0, ask=0.0, anterior=100.3) == "indefinido"


# ---------------------------------------------------------------------------
# Consolidação
# ---------------------------------------------------------------------------


def test_consolidar_soma_agressao_por_lado_e_declara_a_fonte():
    ticks = [
        _tick(100.0, flags=32, volume=3),
        _tick(100.5, flags=32, volume=2),
        _tick(100.0, flags=64, volume=4),
    ]
    c = consolidar(ticks, BASE, 5)
    assert c is not None
    assert c.volume_compra == 5
    assert c.volume_venda == 4
    assert c.delta == 1
    assert c.fonte is FonteAgressao.FLAGS
    assert c.confiavel


def test_sem_flags_a_fonte_e_marcada_como_inferencia():
    """Nunca apresentar inferência com a mesma confiança de carimbo da bolsa."""
    ticks = [_tick(100.5, bid=100.0, ask=100.5), _tick(100.0, bid=100.0, ask=100.5)]
    c = consolidar(ticks, BASE, 5)
    assert c is not None
    assert c.fonte is FonteAgressao.TICK_RULE
    assert not c.confiavel


def test_consolidar_ignora_tick_sem_negocio():
    """Atualização de book (bid/ask) não é negócio e não pode entrar no delta."""
    assert consolidar([_tick(0.0, bid=100.0, ask=100.5)], BASE, 5) is None


def test_delta_relativo_e_comparavel_entre_ativos():
    """Delta bruto de 800 não diz nada sem o volume. É a regra 1 aplicada a fluxo."""
    pequeno = _candle(compra=90, venda=10)
    grande = _candle(compra=9000, venda=1000)
    assert pequeno.delta_relativo == pytest.approx(0.8)
    assert grande.delta_relativo == pytest.approx(0.8)
    assert grande.delta == 8000 and pequeno.delta == 80


# ---------------------------------------------------------------------------
# Absorção — o teste que mais importa
# ---------------------------------------------------------------------------


def test_absorcao_aponta_quem_absorveu_e_nao_quem_agrediu():
    """Agressão VENDEDORA contra preço parado = alguém COMPRANDO passivamente.

    Inverter isto não levanta erro nenhum — só perde dinheiro em todo trade de reversão.
    """
    historico = [_candle(50, 50, maxima=101.0, minima=99.0) for _ in range(20)]
    # Vendedores agredindo forte (delta -0.6) e o preço quase não anda.
    parado = _candle(
        compra=40, venda=160, abertura=100.0, maxima=100.1, minima=99.9, fechamento=100.0
    )
    leitura = ler([*historico, parado], atr=2.0)

    assert leitura.absorcao == "compradora"
    assert "absorção compradora" in leitura.veredito


def test_absorcao_exige_volume_acima_do_normal():
    """Sem isso, candle morto de baixa liquidez passaria por absorção — o oposto do que
    ela significa."""
    historico = [_candle(500, 500) for _ in range(20)]
    magro = _candle(compra=4, venda=16, maxima=100.1, minima=99.9, fechamento=100.0)
    assert ler([*historico, magro], atr=2.0).absorcao is None


def test_absorcao_exige_preco_parado():
    """Agressão forte COM o preço andando é tendência, não absorção."""
    historico = [_candle(50, 50) for _ in range(20)]
    andou = _candle(
        compra=40, venda=160, abertura=100.0, maxima=100.2, minima=95.0, fechamento=95.2
    )
    assert ler([*historico, andou], atr=2.0).absorcao is None


# ---------------------------------------------------------------------------
# Exaustão e divergência
# ---------------------------------------------------------------------------


def test_exaustao_precisa_de_rejeicao_do_extremo():
    """Volume alto com o preço subindo e fechando no fundo do range: foi lá e voltou."""
    historico = [_candle(50, 50) for _ in range(20)]
    rejeitou = _candle(
        compra=200, venda=100, abertura=100.0, maxima=106.0, minima=99.5, fechamento=100.2
    )
    assert ler([*historico, rejeitou], atr=2.0).exaustao is True

    sustentou = _candle(
        compra=200, venda=100, abertura=100.0, maxima=106.0, minima=99.5, fechamento=105.8
    )
    assert ler([*historico, sustentou], atr=2.0).exaustao is False


def test_divergencia_de_delta_na_maxima_nova():
    historico = [_candle(50, 50, maxima=101.0) for _ in range(20)]
    anterior = _candle(compra=180, venda=20, maxima=102.0)
    atual = _candle(compra=60, venda=40, maxima=103.0)
    leitura = ler([*historico, anterior, atual], atr=2.0)
    assert leitura.divergencia_delta == "máxima nova sem delta acompanhando"


# ---------------------------------------------------------------------------
# Degradação
# ---------------------------------------------------------------------------


def test_sem_fluxo_a_leitura_diz_que_nao_ha_leitura():
    """O motor opera sem fluxo. O que ele não pode é fingir que tem."""
    vazio = ler([], atr=2.0)
    assert vazio.fonte is FonteAgressao.INDISPONIVEL
    assert "indisponível" in vazio.veredito

    sem_dado = FluxoCandle(BASE, 0, 0, 0, FonteAgressao.INDISPONIVEL)
    assert ler([sem_dado], atr=2.0).fonte is FonteAgressao.INDISPONIVEL


def test_delta_cumulativo_soma_a_sessao():
    candles = [_candle(60, 40) for _ in range(5)]  # +20 cada
    assert ler(candles, atr=2.0).delta_cumulativo == pytest.approx(100.0)


def test_ts_do_candle_e_o_inicio_da_janela():
    """O `ts` do fluxo tem que casar com o `ts` do candle OHLC para o join funcionar."""
    c = consolidar([_tick(100.0, flags=32)], BASE + timedelta(minutes=5), 5)
    assert c is not None and c.ts == BASE + timedelta(minutes=5)


# ---------------------------------------------------------------------------
# O fator de confluência — desligado até ser medido
# ---------------------------------------------------------------------------


def test_fluxo_nasce_desligado_no_score():
    """Delta é a primeira coisa em anos que não é geometria de candle. Isso é motivo para
    medir com MAIS cuidado, não para ligar antes."""
    from trader_ai.limiares import PADRAO

    assert PADRAO.usar_fluxo is False


def test_fator_de_fluxo_nao_existe_com_a_flag_desligada():
    from dataclasses import replace as _replace

    from trader_ai.confluencia import _fator_fluxo
    from trader_ai.limiares import PADRAO
    from trader_ai.tipos import Direcao

    class _D:
        direcao = Direcao.ALTA

    historico = [_candle(50, 50) for _ in range(20)]
    parado = _candle(40, 160, maxima=100.1, minima=99.9)
    leitura = ler([*historico, parado], atr=2.0)
    assert _fator_fluxo(leitura, _D(), PADRAO) is None
    assert _fator_fluxo(leitura, _D(), _replace(PADRAO, usar_fluxo=True)) is not None


def test_absorcao_compradora_favorece_padrao_de_alta_e_penaliza_o_de_baixa():
    """A direção é de quem ABSORVEU. Trocar isso inverte o score em toda reversão."""
    from dataclasses import replace as _replace

    from trader_ai.confluencia import _fator_fluxo
    from trader_ai.limiares import PADRAO
    from trader_ai.tipos import Direcao

    lim = _replace(PADRAO, usar_fluxo=True)
    historico = [_candle(50, 50) for _ in range(20)]
    # Vendedores agredindo, preço parado -> quem absorve é comprador.
    absorvido = _candle(40, 160, maxima=100.1, minima=99.9, fechamento=100.0)
    leitura = ler([*historico, absorvido], atr=2.0)
    assert leitura.absorcao == "compradora"

    class _Alta:
        direcao = Direcao.ALTA

    class _Baixa:
        direcao = Direcao.BAIXA

    assert _fator_fluxo(leitura, _Alta(), lim).multiplicador > 1.0
    assert _fator_fluxo(leitura, _Baixa(), lim).multiplicador < 1.0


def test_delta_cru_nao_vira_fator():
    """Delta positivo num candle que subiu é tautologia — descreve o candle que o detector
    já viu. Só absorção e exaustão carregam informação nova."""
    from dataclasses import replace as _replace

    from trader_ai.confluencia import _fator_fluxo
    from trader_ai.limiares import PADRAO
    from trader_ai.tipos import Direcao

    class _D:
        direcao = Direcao.ALTA

    historico = [_candle(50, 50) for _ in range(20)]
    # Delta forte, mas preço andou e volume normal: nem absorção nem exaustão.
    andou = _candle(90, 10, abertura=100.0, maxima=104.0, minima=99.9, fechamento=103.8)
    leitura = ler([*historico, andou], atr=2.0)
    assert leitura.absorcao is None and leitura.exaustao is False
    assert _fator_fluxo(leitura, _D(), _replace(PADRAO, usar_fluxo=True)) is None
