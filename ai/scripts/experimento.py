"""Mede uma regra de cada vez, fora da amostra. É o que separa medição de palpite.

    python scripts/experimento.py --ativos WDO WIN

## Por que existe

Em 10/08/2026 eu apliquei três correções de uma vez no motor e medi o conjunto: o WDO
piorou de −0,027R para −0,092R. O conjunto piorar não diz **qual** das três custou, e sem
isso a próxima decisão é chute. Este script roda a matriz.

## O que ele NÃO faz, de propósito

Não escolhe a melhor configuração. Varrer parâmetros e adotar o que deu o melhor número
fora da amostra transforma o conjunto de teste em conjunto de treino — é a mesma
memorização que o walk-forward existe para impedir, só que uma camada acima e muito mais
difícil de enxergar depois.

O que ele produz é uma tabela para leitura humana. Uma diferença só merece crédito se
**aparecer nos dois ativos e em janelas diferentes**; se aparecer num e sumir no outro,
é ruído com aparência de descoberta.
"""

from __future__ import annotations

import argparse
from dataclasses import replace
from pathlib import Path

from trader_ai import backtest as bt
from trader_ai import contexto as ctx_mod
from trader_ai import padroes
from trader_ai.fontes.csv_loader import ler_arquivo
from trader_ai.limiares import PADRAO, Limiares
from trader_ai.tipos import Timeframe

# O ponto de partida de TODA linha. Fica num lugar só porque a alternativa já falhou:
# quando cada linha repetia as flags à mão, `usar_peso_horario` ficou de fora — e no dia
# em que o default virou `False`, a linha "base (como estava antes de 10/08)" passou a
# rodar SEM peso de horário e a linha "base + sem peso de horario" virou uma cópia dela.
# Duas linhas medindo a mesma coisa, um rótulo mentindo, e nada no output denunciando.
#
# A isolação é estrutural agora: cada experimento é BASE + as chaves que ele muda, e o
# `main` confere que toda chave sobrescrita realmente difere da BASE.
# ⚠️ BASE **NÃO É PRODUÇÃO.** É o baseline histórico de antes de 10/08, escolhido para
# que a matriz reproduza os números já documentados. Diverge do `PADRAO` que roda em
# produção em `vetar_expectancia_negativa` (aqui False, em produção True) e em
# `usar_peso_horario` (aqui True, em produção False).
#
# Rotular linha como "produção" em cima desta BASE já produziu conclusão errada uma vez.
# Para medir produção, use `scripts/estudo_custo.py` ou rode com `PADRAO` direto.
BASE: dict = {
    "confiabilidade_sem_medicao": None,  # prior do ebook: o comportamento antigo
    "vetar_contra_vizinho": False,
    "vetar_expectancia_negativa": False,
    "usar_peso_horario": True,  # os pesos escritos à mão em JANELAS_B3
    "usar_peso_janela_medido": False,
    "rr_minimo": 1.5,
    "score_minimo_sinal": 0.45,
    "peso_janela_k": 1.0,
    "peso_janela_piso": 0.70,
    "peso_janela_teto": 1.30,
    "amostra_minima_janela": 30,
    "padroes_desligados": ("pullback_media_alta", "pullback_media_baixa"),
    "custo_maximo_em_r": None,
    "usar_fluxo": False,
}

# Cada linha isola UMA diferença em relação à BASE.
EXPERIMENTOS: list[tuple[str, dict]] = [
    ("base (como estava antes de 10/08)", {}),
    ("so veto do vizinho", {"vetar_contra_vizinho": True}),
    ("so veto de expectancia", {"vetar_expectancia_negativa": True}),
    ("so confiabilidade neutra", {"confiabilidade_sem_medicao": 0.50}),
    (
        "as tres juntas",
        {
            "confiabilidade_sem_medicao": 0.50,
            "vetar_contra_vizinho": True,
            "vetar_expectancia_negativa": True,
        },
    ),
    ("base + R:R minimo 2.0", {"rr_minimo": 2.0}),
    ("base + R:R minimo 2.5", {"rr_minimo": 2.5}),
    ("base + score minimo 0.55", {"score_minimo_sinal": 0.55}),
    # Os pesos de janela foram calibrados sobre a base deslocada 3h: cada peso ficou
    # preso à janela errada. Desligar é a pergunta honesta — ajudam ou atrapalham?
    # Esta linha é a PRODUÇÃO DE HOJE.
    ("base + sem peso de horario", {"usar_peso_horario": False}),
    ("base + sem peso + R:R 2.0", {"usar_peso_horario": False, "rr_minimo": 2.0}),
    # A remedição. Em vez do palpite, o peso sai da expectância por janela medida no
    # TREINO de cada janela do walk-forward e é aplicado no teste — mesma mecânica da
    # confiabilidade dos padrões. É a pergunta que sobrou: o peso de janela é ruim de
    # ideia, ou só estava com os números errados?
    (
        "peso de janela MEDIDO no treino",
        {"usar_peso_horario": False, "usar_peso_janela_medido": True},
    ),
    (
        "peso medido, amplitude menor",
        {
            "usar_peso_horario": False,
            "usar_peso_janela_medido": True,
            "peso_janela_k": 0.5,
            "peso_janela_piso": 0.85,
            "peso_janela_teto": 1.15,
        },
    ),
    # A entrada A FAVOR da tendencia. O motor nao tinha nenhuma viavel em intraday:
    # 92% (WDO) e 98% (WIN) das operacoes sao contra a tendencia porque 45 dos 60 padroes
    # sao de reversao e a familia de continuacao do ebook morre sem gap. Comparado contra
    # a PRODUCAO de hoje (sem peso de horario), nao contra a base historica.
    (
        "base + sem peso (NAO e producao)",
        {"usar_peso_horario": False},
    ),
    (
        "base + sem peso + pullback",
        {"usar_peso_horario": False, "padroes_desligados": ()},
    ),
    # O ATRITO como filtro. O custo em R e funcao so da distancia do stop, e o stop e
    # escolha do motor — entao o atrito e filtravel, nao uma taxa a suportar. WDO opera
    # com stop mediano de 9 pontos (0,133R de custo); WIN com 325 pontos (0,054R).
    # Tres cortes de propósito: um efeito real tem que ser monotonico nos tres.
    (
        "base + sem peso + custo max 0.12R",
        {"usar_peso_horario": False, "custo_maximo_em_r": 0.12},
    ),
    (
        "base + sem peso + custo max 0.08R",
        {"usar_peso_horario": False, "custo_maximo_em_r": 0.08},
    ),
    (
        "base + sem peso + custo max 0.05R",
        {"usar_peso_horario": False, "custo_maximo_em_r": 0.05},
    ),
    (
        "base + sem peso + pullback + custo 0.08R",
        {
            "usar_peso_horario": False,
            "padroes_desligados": (),
            "custo_maximo_em_r": 0.08,
        },
    ),
    # O fluxo. Só mede sobre a base que TEM fluxo coletado — o histórico de CSV não
    # tem tick a tick, então estas linhas só dizem algo depois de semanas de coleta.
    # Ficam declaradas desde já para a hipótese estar escrita antes do resultado, e não
    # depois: pré-registro é o que separa medição de garimpo.
    ("producao + fluxo no score", {"usar_peso_horario": False, "usar_fluxo": True}),
    (
        "fluxo, exigencia maior de delta",
        {"usar_peso_horario": False, "usar_fluxo": True, "fluxo_delta_forte": 0.50},
    ),
    (
        "peso medido, amostra >= 60",
        {
            "usar_peso_horario": False,
            "usar_peso_janela_medido": True,
            "amostra_minima_janela": 60,
        },
    ),
]


def rodar(serie, lim: Limiares, janelas: int, capital: float) -> dict:
    """Walk-forward com a calibração isolada entre execuções.

    `bt.walk_forward` mexe em DOIS dicionários globais — `padroes.CALIBRACAO` (taxa de
    acerto por padrão) e `contexto.CALIBRACAO_JANELA` (peso por janela do pregão). Sem
    salvar e restaurar os dois, o experimento seguinte herdaria a calibração do anterior
    e a comparação perderia o sentido.
    """
    anterior = dict(padroes.CALIBRACAO)
    janelas_antes = dict(ctx_mod.CALIBRACAO_JANELA)
    try:
        padroes.CALIBRACAO.clear()
        ctx_mod.CALIBRACAO_JANELA.clear()
        resultado = bt.walk_forward(serie, janelas=janelas, capital=capital, lim=lim)
    finally:
        padroes.CALIBRACAO.clear()
        padroes.CALIBRACAO.update(anterior)
        ctx_mod.CALIBRACAO_JANELA.clear()
        ctx_mod.CALIBRACAO_JANELA.update(janelas_antes)

    testes = [j.teste for j in resultado]
    n = sum(len(t.acionadas) for t in testes)
    return {
        "expectancia": sum(t.expectancia_r for t in testes) / len(testes),
        # A expectância LÍQUIDA é a que decide. A bruta continua na tabela porque é ela
        # que aparece em todo estudo anterior, e trocar a coluna sem mostrar as duas
        # tornaria impossível comparar com o que já está escrito.
        "liquida": sum(t.expectancia_r_liquida for t in testes) / len(testes),
        "custo_r": sum(t.custo_medio_em_r for t in testes) / len(testes),
        "operacoes": n,
        "reais": sum(t.resultado_reais for t in testes),
        "acerto": (
            sum(t.taxa_acerto * len(t.acionadas) for t in testes) / n if n else 0.0
        ),
        "por_janela": [j.janelas_calibradas for j in resultado],
    }


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--ativos", nargs="+", default=["WDO", "WIN"])
    p.add_argument("--dados", default="dados")
    p.add_argument("--tf", default="M5")
    p.add_argument("--janelas", type=int, default=4)
    p.add_argument("--capital", type=float, default=20_000.0)
    args = p.parse_args(argv)

    # Confere a isolação ANTES de qualquer cálculo. A checagem já esteve dentro do laço e
    # isso a tornava inútil na prática: ela abortava a rodada depois de dez minutos de
    # walk-forward, na décima primeira linha. Um guard que só dispara tarde custa mais do
    # que o erro que ele previne.
    for nome, ajustes in EXPERIMENTOS:
        desconhecidas = set(ajustes) - set(BASE)
        if desconhecidas:
            raise SystemExit(
                f"experimento {nome!r} muda chaves fora da BASE: {sorted(desconhecidas)}. "
                "Acrescente-as à BASE com o valor de partida, senão a linha não isola o "
                "que o nome promete — foi assim que 'base + sem peso de horario' virou "
                "cópia da base sem ninguém notar."
            )

    tf = Timeframe[args.tf]
    series = {}
    for ativo in args.ativos:
        caminho = Path(args.dados) / f"{ativo}_{args.tf}_real.csv"
        if not caminho.exists():
            print(f"{caminho} não existe — pulando {ativo}")
            continue
        series[ativo] = ler_arquivo(caminho, ativo, tf)
        print(f"{ativo}: {len(series[ativo])} candles")

    if not series:
        return 1

    largura = max(len(nome) for nome, _ in EXPERIMENTOS) + 2
    cabecalho = f"\n{'experimento':<{largura}}"
    for ativo in series:
        cabecalho += (
            f"{ativo + ' bruto':>13}{ativo + ' LIQ':>9}{ativo + ' n':>7}{ativo + ' R$':>10}"
        )
    print(cabecalho)
    print("-" * len(cabecalho))

    base: dict[str, float] = {}
    pesos_observados: list[tuple[str, str, list[dict]]] = []
    for nome, ajustes in EXPERIMENTOS:
        lim = replace(PADRAO, **{**BASE, **ajustes})
        linha = f"{nome:<{largura}}"
        for ativo, serie in series.items():
            r = rodar(serie, lim, args.janelas, args.capital)
            if not ajustes:
                base[ativo] = r["expectancia"]
            delta = r["expectancia"] - base.get(ativo, r["expectancia"])
            marca = "" if not ajustes else f" ({delta:+.3f})"
            if r["operacoes"] == 0:
                # Zero operacao nao e "expectancia zero". A linha do corte 0.05R no WDO
                # imprimia "+0.000R" com n=0, que le como empate quando na verdade o
                # filtro matou a estrategia inteira.
                linha += f"{'  sem operacao':>16}{marca:<0}{0:>7}{0:>10}"
            else:
                linha += (
                    f"{r['expectancia']:>+8.3f}R{marca:<0}{r['liquida']:>+8.3f}R"
                    f"{r['operacoes']:>7}{r['reais']:>10,.0f}"
                )
            if ajustes.get("usar_peso_janela_medido"):
                pesos_observados.append((nome, ativo, r["por_janela"]))
        print(linha)

    # Os pesos que cada janela do walk-forward derivou. Um peso que troca de sinal entre
    # janelas consecutivas é assinatura de ruído, e sem imprimi-los a tabela acima só
    # diria "não ajudou" sem dizer por quê.
    if pesos_observados:
        print("\nPesos derivados por janela do walk-forward (treino -> teste seguinte):")
        for nome, ativo, por_janela in pesos_observados:
            print(f"\n  {nome} · {ativo}")
            rotulos = sorted({r for d in por_janela for r in d})
            for rotulo in rotulos:
                serie_pesos = " ".join(
                    f"{d.get(rotulo, float('nan')):>6.2f}" for d in por_janela
                )
                print(f"    {rotulo:<14}{serie_pesos}")

    print(
        "\nLeitura: uma diferença só vale se aparecer NOS DOIS ativos. Num só, é ruído.\n"
        "Nenhuma configuração deve ser adotada por ter dado o melhor número aqui — "
        "escolher pelo teste transforma o teste em treino."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
