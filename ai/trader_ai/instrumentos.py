"""Especificação dos dois contratos do escopo: WIN e WDO.

Sem isto não existe dimensionamento de posição — "arriscar 1% do capital" só vira número
de contratos quando se sabe quanto vale um ponto. E é aqui que mora a diferença mais
traiçoeira entre os dois ativos: **um ponto de WIN vale R$ 0,20 e um ponto de WDO vale
R$ 10,00**, cinquenta vezes mais. Um sizing que ignore isso erra por 50×.

> ⚠️ Valores conferidos contra a especificação padrão da B3, mas contratos mudam.
> Confirme margem e valor do ponto no site da B3 antes de operar dinheiro real —
> especialmente `margem_estimada`, que a corretora ajusta livremente.
"""

from __future__ import annotations

import math
from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class Instrumento:
    codigo: str
    nome: str
    tick: float
    """Menor variação de preço possível."""

    valor_ponto: float
    """Reais por ponto, por contrato."""

    emolumentos_ida_volta: float
    """Taxas da B3 por contrato, ida e volta: negociação + registro + liquidação.

    **Isto é fato cobrado**, não escolha nem estimativa — e por isso vive separado da
    corretagem e do deslize. O custo total era um número só, e num número só não dá para
    ver que 83% dele (no WDO) é uma suposição.

    Fonte: emolumentos + registro em day trade de minicontrato, ~R$ 0,25/ponta no WIN e
    ~R$ 1,20/ponta no WDO (múltiplas corretoras concordam; a B3 não publica a tabela num
    formato consultável por máquina). **O do WDO varia com a cotação do dólar no
    fechamento do mês anterior** — é percentual sobre o valor nocional, não um fixo, e o
    valor aqui é o de um dólar em torno de 5,1.
    """

    corretagem_ida_volta: float
    """Corretagem por contrato, ida e volta. **Escolha da corretora, não da B3.**

    Zero é o default porque day trade de minicontrato com corretagem zero é o padrão de
    mercado hoje. Quem paga corretagem deve subir este número — e vai descobrir que ele
    muda o resultado, o que é exatamente a informação desejada.
    """

    slippage_ticks: float
    """Deslize esperado na execução, em ticks por ponta.

    ⚠️ **É o maior termo do custo e o único que não é medido.** No WDO, 1 tick por ponta
    = R$ 10,00 ida e volta, contra R$ 2,40 de emolumento — ou seja, **81% do custo total
    do backtest é esta suposição**. Trocá-la por 0,5 tick corta o atrito quase pela
    metade e muda o sinal de conclusões inteiras.

    A entrada do motor é ordem de rompimento, que desliza de verdade; zero seria
    otimista. Mas 1 tick é chute conservador, não medição, e enquanto for chute toda
    conclusão sobre dinheiro carrega essa incerteza junto. Ver a análise de sensibilidade
    em `scripts/estudo_custo.py --sensibilidade`.
    """

    margem_estimada: float
    """Margem mínima de garantia por contrato em day trade.

    Fonte: B3, Manual de Procedimentos Operacionais de Negociação — página de margem
    mínima requerida para minicontratos. WIN R$ 155,00 · WDO R$ 140,00.

    O valor anterior do WDO neste arquivo era R$ 250,00, **79% acima do real**. Conferido:
    não muda sizing nenhum no capital atual, porque o limite que morde é o risco por trade
    (1% de R$ 20.000 = R$ 200) e não a margem — com stop de 9 pontos o WDO já sai com 1
    contrato por risco, contra 142 que a margem permitiria. Corrigido porque estava errado,
    não porque mudou resultado.

    Corretoras ajustam a margem livremente para cima. Confirme com a sua.
    """

    @property
    def custo_operacao(self) -> float:
        """Custo fixo por contrato ida e volta, sem o deslize. Emolumento + corretagem."""
        return self.emolumentos_ida_volta + self.corretagem_ida_volta

    @property
    def valor_tick(self) -> float:
        return self.tick * self.valor_ponto

    def arredondar(self, preco: float) -> float:
        """Ajusta um preço para um múltiplo válido do tick.

        Obrigatório em qualquer preço que vire ordem: uma entrada em 130.002,7 no WIN
        não existe, e um stop calculado fora do tick é rejeitado ou arredondado pela
        corretora — para o lado que ela quiser.
        """
        return round(preco / self.tick) * self.tick

    def arredondar_para_baixo(self, preco: float) -> float:
        return math.floor(preco / self.tick) * self.tick

    def arredondar_para_cima(self, preco: float) -> float:
        return math.ceil(preco / self.tick) * self.tick

    def reais(self, pontos: float, contratos: int = 1) -> float:
        return pontos * self.valor_ponto * contratos

    def custo_total(self, contratos: int) -> float:
        """Custo de ida e volta, incluindo o slippage estimado nas duas pontas."""
        deslize = self.slippage_ticks * self.valor_tick * 2
        return (self.custo_operacao + deslize) * contratos

    def custo_em_r(self, risco_pontos: float) -> float:
        """O atrito de uma operação em múltiplos do risco.

        **Não depende do número de contratos** — eles se cancelam entre numerador e
        denominador —, então é função só da distância do stop. Um stop de 9 pontos no WDO
        custa 0,157R; um de 20 pontos custa 0,062R. Mesmo motor, mesma taxa, 2,5× o atrito.
        """
        if risco_pontos <= 0:
            return 0.0
        return self.custo_total(1) / (self.valor_ponto * risco_pontos)

    def resultado_em_r(self, pontos: float, risco_pontos: float) -> float:
        """Resultado de uma operação em R, **líquido de custo**.

        Existe para haver **uma** implementação desta conta. Havia quatro, e todas as
        outras eram brutas: `backtest.Operacao`, `diario`, `pregao` e o `desempenho` do
        backend em TypeScript — este último com uma fórmula própria (`ALVO → +rr`,
        `STOP → −1`) que nem usava o resultado que aconteceu.

        O sintoma era o mesmo em todo lugar: R bruto exibido ao lado de dinheiro líquido,
        os dois chamados de "resultado", e a diferença entre eles atribuída a mistério.
        Ver docs/ESTUDOS.md §8.
        """
        if risco_pontos <= 0:
            return 0.0
        return pontos / risco_pontos - self.custo_em_r(risco_pontos)


WIN = Instrumento(
    codigo="WIN",
    nome="Mini Índice Bovespa Futuro",
    tick=5.0,
    valor_ponto=0.20,
    emolumentos_ida_volta=0.50,  # ~R$ 0,25 por ponta
    corretagem_ida_volta=0.0,
    slippage_ticks=1.0,
    margem_estimada=155.0,  # B3
)

WDO = Instrumento(
    codigo="WDO",
    nome="Mini Dólar Futuro",
    tick=0.5,
    valor_ponto=10.00,
    emolumentos_ida_volta=2.40,  # ~R$ 1,20 por ponta, varia com a cotação do dólar
    corretagem_ida_volta=0.0,
    slippage_ticks=1.0,
    margem_estimada=140.0,  # B3
)

INSTRUMENTOS = {"WIN": WIN, "WDO": WDO}


def resolver(ativo: str) -> Instrumento:
    """Aceita `WIN`, `WINQ26`, `WIN$N`, `win` — tudo mapeia para o mesmo instrumento.

    O coletor grava o código do contrato vigente, que muda a cada vencimento; o motor só
    precisa saber qual dos dois ativos é.
    """
    chave = ativo.strip().upper()
    for prefixo, instrumento in INSTRUMENTOS.items():
        if chave.startswith(prefixo):
            return instrumento
    raise ValueError(
        f"ativo fora do escopo: {ativo!r}. Este motor cobre apenas WIN e mini-dólar (WDO)."
    )
