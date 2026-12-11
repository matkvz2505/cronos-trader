"""Testes da régua do dia.

O teste que mais importa é o de **tick**: um nível fora do tick é um preço que não existe
no book. A corretora rejeita ou arredonda para o lado que quiser, e a tela teria mostrado
um número inexequível como se fosse operável.
"""

from __future__ import annotations

from datetime import datetime, timedelta

from trader_ai import niveis
from trader_ai.tipos import Candle, Serie, Timeframe

HOJE = datetime(2026, 8, 13, 11, 0)


def _serie(ativo="WDO", dias=2, por_dia=40, base=5200.0):
    candles = []
    for d in range(dias):
        dia = HOJE.date() - timedelta(days=dias - 1 - d)
        preco = base + d * 8
        for k in range(por_dia):
            t = datetime.combine(dia, datetime.min.time()) + timedelta(hours=9, minutes=5 * k)
            p = preco + (k % 7) - 3
            candles.append(Candle(t, p, p + 2.5, p - 2.5, p + 0.5, 100.0 + k))
    return Serie(ativo, Timeframe.M5, candles)


def test_todo_nivel_sai_no_tick_valido():
    """WDO negocia em passos de 0,5. Um nível em 5.203,17 não existe no book."""
    r = niveis.montar(_serie("WDO"), vwap_atual=5203.17, momento=HOJE)
    assert r.niveis
    for n in r.niveis:
        fora = abs(n.preco / 0.5 - round(n.preco / 0.5))
        assert fora < 1e-9, f"{n.rotulo} fora do tick: {n.preco}"


def test_tick_do_win_e_outro_e_a_regua_respeita():
    """Um ponto de WIN vale 1/50 de um de WDO e o tick é 5, não 0,5."""
    r = niveis.montar(_serie("WIN", base=140_000.0), vwap_atual=140_123.4, momento=HOJE)
    for n in r.niveis:
        fora = abs(n.preco / 5.0 - round(n.preco / 5.0))
        assert fora < 1e-9, f"{n.rotulo} fora do tick: {n.preco}"


def test_regua_traz_os_niveis_de_ontem():
    r = niveis.montar(_serie(), momento=HOJE)
    rotulos = {n.rotulo for n in r.niveis}
    assert "máxima de ontem" in rotulos
    assert "mínima de ontem" in rotulos
    assert "fechamento de ontem" in rotulos
    assert "abertura de hoje" in rotulos


def test_acima_e_abaixo_ordenam_pela_proximidade():
    """A pergunta do operador é 'o que tem na minha frente', não 'liste tudo'."""
    r = niveis.montar(_serie(), momento=HOJE)
    acima = r.acima()
    abaixo = r.abaixo()
    assert all(n.preco > r.preco_atual for n in acima)
    assert all(n.preco < r.preco_atual for n in abaixo)
    assert acima == sorted(acima, key=lambda n: n.preco)
    assert abaixo == sorted(abaixo, key=lambda n: -n.preco)


def test_mais_proximo_e_o_de_menor_distancia_absoluta():
    r = niveis.montar(_serie(), momento=HOJE)
    perto = r.mais_proximo()
    assert perto is not None
    for n in r.niveis:
        assert abs(perto.preco - r.preco_atual) <= abs(n.preco - r.preco_atual) + 1e-9


def test_numeros_redondos_escalam_com_o_ativo():
    """Mesmo passo nos dois produziria 10 mil níveis num e três no outro."""
    r_wdo = niveis.montar(_serie("WDO"), momento=HOJE)
    r_win = niveis.montar(_serie("WIN", base=140_000.0), momento=HOJE)
    wdo = {n.preco for n in r_wdo.niveis}
    win = {n.preco for n in r_win.niveis}
    assert any(p % 50 == 0 for p in wdo)
    assert any(p % 1000 == 0 for p in win)


def test_janela_ptax_cobre_as_quatro_consultas_do_bc():
    """BC consulta dealers às 10h, 11h, 12h e 13h — 10 minutos cada."""
    for hora in (10, 11, 12, 13):
        assert niveis.em_janela_ptax(datetime(2026, 8, 13, hora, 5))
        assert not niveis.em_janela_ptax(datetime(2026, 8, 13, hora, 30))
    assert not niveis.em_janela_ptax(datetime(2026, 8, 13, 9, 5))
    assert not niveis.em_janela_ptax(datetime(2026, 8, 13, 14, 5))


def test_perfil_de_volume_acha_o_poc_onde_o_volume_se_concentrou():
    """POC tem que cair na faixa de preço que mais negociou, não no meio do range."""
    base = datetime(2026, 8, 12, 9, 0)
    candles = []
    for k in range(30):
        # 25 candles em 5200, 5 candles esticando até 5260 com volume baixo.
        if k < 25:
            p, v = 5200.0, 1000.0
        else:
            p, v = 5250.0 + k, 10.0
        candles.append(Candle(base + timedelta(minutes=5 * k), p, p + 2, p - 2, p, v))
    from trader_ai.instrumentos import resolver

    poc, vah, val = niveis._perfil_de_volume(candles, resolver("WDO"))
    assert poc is not None
    assert 5195 <= poc <= 5205, f"POC saiu em {poc}, longe de onde o volume estava"
    assert val <= poc <= vah


def test_gap_fechado_nao_e_reportado_como_aberto():
    """Gap deixa de ser alvo quando o preço volta a tocar o fechamento anterior."""
    base = datetime(2026, 8, 12, 9, 0)
    ontem = [
        Candle(base + timedelta(minutes=5 * k), 5200.0, 5202.0, 5198.0, 5200.0, 100.0)
        for k in range(10)
    ]
    # Abre em gap de alta e volta a tocar 5200.
    hoje_ini = datetime(2026, 8, 13, 9, 0)
    hoje = [Candle(hoje_ini, 5215.0, 5216.0, 5195.0, 5205.0, 100.0)]
    r = niveis.montar(Serie("WDO", Timeframe.M5, [*ontem, *hoje]), momento=HOJE)
    assert r.gap_aberto is False
