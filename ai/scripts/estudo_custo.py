"""O custo — o estudo que faltava, e que reenquadra todos os outros.

    python scripts/estudo_custo.py --ativos WDO WIN

## A pergunta

Os estudos anteriores tratam "expectância positiva em R, negativa em dinheiro" como uma
curiosidade a ser explicada depois. Não é curiosidade: `Operacao.resultado_em_r` divide
`resultado_pontos` (BRUTO) pelo risco, enquanto `resultado_reais` já desconta corretagem,
emolumento e deslize. **São duas bases contábeis lado a lado na mesma tabela** — e a
coluna que o projeto usa para decidir é a que não paga custo.

## A conta que ninguém tinha feito

O custo por operação, expresso em R, **não depende do número de contratos**:

    custo_R = custo_por_contrato × n
            ────────────────────────────  =  custo_por_contrato
              risco_pontos × valor_ponto × n   ──────────────────────
                                                risco_pontos × valor_ponto

Os contratos se cancelam. Sobra uma função só da **distância do stop**:

    WDO:  custo_R = 1,24 / risco_pontos
    WIN:  custo_R = 12,5 / risco_pontos

É o número que define o piso: uma estratégia com stop de 9 pontos no WDO — a mediana que
o motor de fato usa — precisa de 0,138R de vantagem bruta só para empatar, contra os
+0,088R que ele mede no walk-forward.
"""

from __future__ import annotations

import argparse
import statistics
from pathlib import Path

from trader_ai import backtest as bt
from trader_ai.fontes.csv_loader import ler_arquivo
from trader_ai.instrumentos import resolver
from trader_ai.limiares import PADRAO
from trader_ai.tipos import Timeframe


def piso_teorico(ativo: str, risco_pontos: float) -> float:
    """Expectância bruta mínima para empatar, dado o tamanho do stop."""
    inst = resolver(ativo)
    return inst.custo_total(1) / (inst.valor_ponto * risco_pontos)


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--ativos", nargs="+", default=["WDO", "WIN"])
    p.add_argument("--dados", default="dados")
    p.add_argument("--tf", default="M5")
    p.add_argument("--capital", type=float, default=20_000.0)
    args = p.parse_args(argv)

    tf = Timeframe[args.tf]

    print("=" * 78)
    print("ESTRUTURA DO CUSTO — quanto é corretagem e quanto é suposição")
    print("=" * 78)
    for ativo in args.ativos:
        inst = resolver(ativo)
        deslize = inst.slippage_ticks * inst.valor_tick * 2
        total = inst.custo_total(1)
        print(
            f"\n{ativo}: R$ {total:.2f}/contrato ida-e-volta"
            f"  =  emolumento+corretagem R$ {inst.custo_operacao:.2f}"
            f"  +  deslize R$ {deslize:.2f} ({deslize / total:.0%})"
        )
        print(
            f"   O deslize é {deslize / total:.0%} do custo e NÃO É MEDIDO — é a suposição "
            f"de {inst.slippage_ticks:g} tick por ponta."
        )
        print(f"   custo em R = {total / inst.valor_ponto:.1f} ÷ risco_pontos")
        print("   piso de expectância bruta para empatar:")
        for risco in (5, 10, 20, 50, 100, 200, 400):
            piso = piso_teorico(ativo, risco)
            if piso <= 1.0:
                print(f"      stop {risco:>4} pts -> precisa de {piso:>6.3f}R só para zerar")

    print("\n" + "=" * 78)
    print("O QUE O MOTOR DE FATO FAZ")
    print("=" * 78)

    # `ativo -> (expectância bruta, risco_pontos de cada operação)`. Guardado para a
    # sensibilidade recalcular o líquido sem simular de novo.
    medidos: dict[str, tuple[float, list[float]]] = {}

    for ativo in args.ativos:
        caminho = Path(args.dados) / f"{ativo}_{args.tf}_real.csv"
        if not caminho.exists():
            print(f"\n{caminho} não existe — pulando {ativo}")
            continue

        serie = ler_arquivo(caminho, ativo, tf)
        res = bt.rodar(serie, capital=args.capital, lim=PADRAO)
        feitas = res.acionadas
        if not feitas:
            print(f"\n{ativo}: nenhuma operação acionada")
            continue

        stops = [o.sinal.risco_pontos for o in feitas]
        custos = [o.custo_em_r for o in feitas]
        medidos[ativo] = (res.expectancia_r, stops)

        print(f"\n----- {ativo} · {len(feitas)} operações acionadas -----")
        print(
            f"  stop (pontos)      mediana {statistics.median(stops):>7.1f}   "
            f"menor {min(stops):>6.1f}   maior {max(stops):>7.1f}"
        )
        print(
            f"  custo por operação mediana {statistics.median(custos):>7.3f}R  "
            f"médio {res.custo_medio_em_r:>6.3f}R"
        )
        print(f"  expectância BRUTA    {res.expectancia_r:>+7.3f}R")
        print(f"  custo médio          {res.custo_medio_em_r:>7.3f}R")
        print(f"  expectância LÍQUIDA  {res.expectancia_r_liquida:>+7.3f}R   <- o que decide")
        print(f"  resultado            R$ {res.resultado_reais:>+9.0f}")

        # Distribuição pura do atrito.
        #
        # A primeira versão desta métrica comparava o custo contra a expectância bruta do
        # próprio motor — e era tautológica: quando a expectância bruta é negativa o corte
        # vira zero e 100% das operações "qualificam", o que não informa nada. Contar a
        # cauda cara diz alguma coisa; comparar contra um corte que colapsa, não.
        caras = [c for c in custos if c > 0.10]
        print(
            f"\n  operações com atrito > 0,10R: {len(caras)}/{len(feitas)} "
            f"({len(caras) / len(feitas):.0%})"
        )
        print(
            f"  para o atrito cair a 0,05R o stop precisaria de "
            f">= {piso_teorico(ativo, 1.0) / 0.05:.0f} pontos — hoje a mediana é "
            f"{statistics.median(stops):.0f}"
        )
        print(
            "  Isto é sabido NO MOMENTO DA EMISSÃO: `risco_pontos` já existe quando o\n"
            "  sinal é montado, então o atrito é filtrável e não uma taxa a suportar."
        )

    print("\n" + "=" * 78)
    print("SENSIBILIDADE AO DESLIZE — o parâmetro que domina o custo e não é medido")
    print("=" * 78)
    print(
        "\nO deslize é ~80% do custo nos dois ativos e vale uma suposição de 1 tick por\n"
        "ponta. Se a conclusão do projeto muda quando ele muda, ela não é uma conclusão\n"
        "sobre o mercado — é uma conclusão sobre o chute.\n"
    )
    print(
        "Sai de graça: o deslize entra como subtração no fecho e o custo em R não depende\n"
        "do número de contratos, então dá para recalcular o líquido de UMA rodada para\n"
        "qualquer suposição, sem simular de novo.\n"
    )

    for ativo, (bruta, riscos) in medidos.items():
        inst = resolver(ativo)
        print(f"  {ativo}  (expectância bruta medida: {bruta:+.3f}R)")
        print(f"    {'deslize':>16}  {'custo médio':>12}  {'exp. LÍQUIDA':>13}")
        for ticks in (0.0, 0.25, 0.5, 1.0, 1.5, 2.0):
            custo_contrato = inst.custo_operacao + ticks * inst.valor_tick * 2
            custos_r = [custo_contrato / (inst.valor_ponto * r) for r in riscos if r > 0]
            medio = sum(custos_r) / len(custos_r) if custos_r else 0.0
            rotulo = "só emolumento" if ticks == 0 else f"{ticks:g} tick/ponta"
            marca = "  <- suposição atual" if ticks == inst.slippage_ticks else ""
            print(f"    {rotulo:>16}  {medio:>11.3f}R  {bruta - medio:>+12.3f}R{marca}")
        print()

    print(
        "Leitura: expectância em R sem custo é medida de qualidade do sinal, não de\n"
        "resultado. As duas divergem exatamente na proporção do atrito, e o atrito é\n"
        "função do tamanho do stop — que o motor escolhe, e portanto pode filtrar."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
