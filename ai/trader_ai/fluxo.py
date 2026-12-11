"""Leitura de fluxo — quem agrediu, quanto, e o que isso desmente no preço.

## O que muda em relação ao volume que já existia

Até aqui o motor tinha `tick_volume`: **contagem de negócios, sem lado**. Ele responde
"houve movimento?" e não responde "quem estava com pressa?". Toda a tela foi escrita com
esse cuidado — o prompt do agente proíbe literalmente escrever "compradores agrediram",
porque o dado não sustentava.

Agora sustenta. O MT5 marca cada negócio com `TICK_FLAG_BUY` (32) ou `TICK_FLAG_SELL`
(64), que dizem qual ponta **agrediu** — quem executou a mercado contra a ordem limitada
de alguém. Isso é informação diferente de volume, e é a única camada nova deste motor que
não sai de geometria de candle.

## Os três fenômenos, e por que nesta ordem

**Delta** é a conta bruta: agressão compradora menos vendedora. Sozinho, diz pouco — um
delta positivo grande num candle que subiu é tautologia.

**Divergência de delta** já é informação: preço faz máxima nova e o delta não acompanha
significa que a alta está sendo feita por menos gente com pressa do que a anterior.

**Absorção** é o que vale mais, e é contraintuitivo: agressão forte e contínua numa
direção **com o preço parado**. Alguém está do outro lado, passivo, absorvendo tudo com
ordem limitada. É o oposto de exaustão — não é falta de força, é força encontrando um
muro. No WDO, com a liquidez institucional que ele tem, é dos poucos sinais de reversão
com fundamento estrutural, e não estatístico.

## O que este módulo NÃO faz

Não decide trade. Produz medidas; se elas entram no score é o `experimento.py` que
responde, isolando uma de cada vez nos dois ativos. Delta é a primeira coisa em anos que
não é geometria de candle, e isso é motivo para medir com **mais** cuidado, não menos.

**Nenhum limiar aqui está calibrado.** Os valores nascem de ordem de grandeza plausível e
existem para serem varridos.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from enum import Enum


class FonteAgressao(Enum):
    """De onde saiu a classificação comprador/vendedor. **Sempre declarada no output.**

    A distinção não é acadêmica: `FLAGS` é o que a bolsa carimbou, `TICK_RULE` é uma
    inferência nossa que erra em mercado rápido e em negócio no meio do spread. Apresentar
    as duas com a mesma confiança seria o mesmo erro do prior do ebook virando "medição".
    """

    FLAGS = "flags"
    """`TICK_FLAG_BUY`/`TICK_FLAG_SELL` do MT5 — a bolsa diz quem agrediu."""

    TICK_RULE = "tick_rule"
    """Inferido: negócio no ask (ou acima do último) = compra agrediu. Aproximação."""

    INDISPONIVEL = "indisponivel"
    """Sem tick a tick. O motor opera sem fluxo e a tela precisa dizer isso."""


@dataclass(frozen=True, slots=True)
class FluxoCandle:
    """A agressão consolidada de um candle."""

    ts: datetime
    volume_compra: float
    volume_venda: float
    negocios: int
    fonte: FonteAgressao

    preco_abertura: float = 0.0
    preco_maxima: float = 0.0
    preco_minima: float = 0.0
    preco_fechamento: float = 0.0

    @property
    def delta(self) -> float:
        """Agressão compradora menos vendedora, em contratos."""
        return self.volume_compra - self.volume_venda

    @property
    def volume_total(self) -> float:
        return self.volume_compra + self.volume_venda

    @property
    def delta_relativo(self) -> float:
        """Delta como fração do volume do candle: −1 (só venda) a +1 (só compra).

        É o número comparável entre candles e entre ativos. Delta bruto de 800 contratos
        não significa nada sem saber se o candle negociou 900 ou 90.000 — e um limiar
        absoluto quebraria entre WIN e WDO exatamente como um limiar em pontos quebra
        (regra 1 do CLAUDE.md, aplicada a fluxo)."""
        total = self.volume_total
        return (self.delta / total) if total > 0 else 0.0

    @property
    def amplitude(self) -> float:
        return self.preco_maxima - self.preco_minima

    @property
    def confiavel(self) -> bool:
        return self.fonte is FonteAgressao.FLAGS


def classificar_tick(
    flags: int, last: float, bid: float, ask: float, anterior: float | None
) -> str:
    """`compra` · `venda` · `indefinido` para um negócio.

    Ordem de preferência: o carimbo da bolsa primeiro, a inferência depois. Nunca o
    contrário — quando `flags` diz, não há o que inferir.
    """
    from .fontes.mt5 import TICK_FLAG_BUY, TICK_FLAG_SELL

    if flags & TICK_FLAG_BUY:
        return "compra"
    if flags & TICK_FLAG_SELL:
        return "venda"

    # Tick rule. Negócio no ask = comprador pagou a oferta; no bid = vendedor bateu na
    # compra. No meio do spread, cai no desempate pelo movimento contra o negócio anterior
    # — que é onde esta regra mais erra, e por isso a fonte vai marcada como inferência.
    if ask > 0 and last >= ask:
        return "compra"
    if bid > 0 and last <= bid:
        return "venda"
    if anterior is not None:
        if last > anterior:
            return "compra"
        if last < anterior:
            return "venda"
    return "indefinido"


def consolidar(ticks: list[dict], inicio: datetime, minutos: int) -> FluxoCandle | None:
    """Agrega os negócios de uma janela num `FluxoCandle`.

    Consolida **na coleta** em vez de guardar tick a tick. Um pregão de WDO passa de
    100 mil negócios; guardar tudo cresceria o banco em ordens de grandeza para servir a
    uma pergunta que é sempre por candle. O que se perde é poder reprocessar a
    classificação depois — aceitável, porque quando `flags` existe não há o que
    reprocessar, e quando não existe o dado já nasce aproximado.
    """
    if not ticks:
        return None

    from .fontes.mt5 import TICK_FLAG_BUY, TICK_FLAG_SELL

    compra = venda = 0.0
    negocios = 0
    anterior: float | None = None
    usou_flags = False
    precos: list[float] = []

    for t in ticks:
        last = float(t.get("last") or 0.0)
        if last <= 0:
            continue
        flags = int(t.get("flags") or 0)
        vol = float(t.get("volume") or 0.0) or 1.0

        lado = classificar_tick(
            flags,
            last,
            float(t.get("bid") or 0.0),
            float(t.get("ask") or 0.0),
            anterior,
        )
        if flags & (TICK_FLAG_BUY | TICK_FLAG_SELL):
            usou_flags = True

        if lado == "compra":
            compra += vol
        elif lado == "venda":
            venda += vol
        negocios += 1
        precos.append(last)
        anterior = last

    if not precos:
        return None

    return FluxoCandle(
        ts=inicio,
        volume_compra=compra,
        volume_venda=venda,
        negocios=negocios,
        fonte=FonteAgressao.FLAGS if usou_flags else FonteAgressao.TICK_RULE,
        preco_abertura=precos[0],
        preco_maxima=max(precos),
        preco_minima=min(precos),
        preco_fechamento=precos[-1],
    )


@dataclass(frozen=True, slots=True)
class LeituraFluxo:
    """O que o fluxo diz sobre o candle atual, no contexto dos anteriores."""

    fonte: FonteAgressao
    delta: float
    delta_relativo: float
    delta_cumulativo: float
    volume_relativo: float

    absorcao: str | None = None
    """`compradora` · `vendedora` · `None`. A direção é de quem **absorveu**, não de quem
    agrediu: agressão vendedora contra preço parado significa que alguém está comprando
    passivamente, e a absorção é compradora."""

    exaustao: bool = False
    divergencia_delta: str | None = None

    @property
    def veredito(self) -> str:
        if self.fonte is FonteAgressao.INDISPONIVEL:
            return "sem leitura de fluxo — tick a tick indisponível"
        if self.absorcao:
            return f"absorção {self.absorcao} — agressão forte com preço parado"
        if self.exaustao:
            return "exaustão — pico de volume com rejeição"
        if self.divergencia_delta:
            return f"divergência: {self.divergencia_delta}"
        if abs(self.delta_relativo) < 0.10:
            return "agressão equilibrada"
        return "agressão compradora" if self.delta > 0 else "agressão vendedora"


def ler(
    candles: list[FluxoCandle],
    atr: float,
    delta_forte: float = 0.35,
    absorcao_amplitude_atr: float = 0.30,
    volume_alto: float = 1.5,
    janela_media: int = 20,
) -> LeituraFluxo:
    """Interpreta o fluxo do último candle contra os anteriores.

    Os limiares chegam por parâmetro (e vêm de `limiares.py` em produção) porque **nenhum
    deles está calibrado** — são ordem de grandeza plausível esperando o walk-forward.
    """
    if not candles:
        return LeituraFluxo(FonteAgressao.INDISPONIVEL, 0.0, 0.0, 0.0, 0.0)

    atual = candles[-1]
    if atual.fonte is FonteAgressao.INDISPONIVEL:
        return LeituraFluxo(FonteAgressao.INDISPONIVEL, 0.0, 0.0, 0.0, 0.0)

    historico = candles[-janela_media - 1 : -1] or candles[:-1]
    media_volume = (
        sum(c.volume_total for c in historico) / len(historico) if historico else 0.0
    )
    vol_rel = atual.volume_total / media_volume if media_volume > 0 else 1.0
    cumulativo = sum(c.delta for c in candles)

    # Absorção: muita agressão de um lado E o preço quase não andou E o volume está acima
    # do normal. As três condições juntas — sem a terceira, um candle morto de baixa
    # liquidez passaria por absorção, que é o oposto do que ela significa.
    absorcao = None
    if (
        abs(atual.delta_relativo) >= delta_forte
        and atr > 0
        and atual.amplitude <= absorcao_amplitude_atr * atr
        and vol_rel >= volume_alto
    ):
        # Quem absorveu está do lado CONTRÁRIO de quem agrediu.
        absorcao = "compradora" if atual.delta < 0 else "vendedora"

    # Exaustão: volume muito acima do normal, preço rejeitando o extremo — o candle foi
    # até lá e voltou. Diferente de absorção: aqui o preço ANDOU e não sustentou.
    exaustao = False
    if vol_rel >= volume_alto and atual.amplitude > 0:
        fechamento_no_range = (atual.preco_fechamento - atual.preco_minima) / atual.amplitude
        subiu = atual.preco_fechamento >= atual.preco_abertura
        exaustao = (subiu and fechamento_no_range < 0.35) or (
            not subiu and fechamento_no_range > 0.65
        )

    # Divergência: o preço fez extremo novo e o delta não acompanhou.
    divergencia = None
    if len(candles) >= 3:
        anterior = candles[-2]
        if atual.preco_maxima > anterior.preco_maxima and atual.delta < anterior.delta:
            divergencia = "máxima nova sem delta acompanhando"
        elif atual.preco_minima < anterior.preco_minima and atual.delta > anterior.delta:
            divergencia = "mínima nova sem delta acompanhando"

    return LeituraFluxo(
        fonte=atual.fonte,
        delta=atual.delta,
        delta_relativo=round(atual.delta_relativo, 4),
        delta_cumulativo=cumulativo,
        volume_relativo=round(vol_rel, 3),
        absorcao=absorcao,
        exaustao=exaustao,
        divergencia_delta=divergencia,
    )
