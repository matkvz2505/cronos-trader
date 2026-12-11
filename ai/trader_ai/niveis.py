"""A régua do dia — os preços que o pregão inteiro observa.

## Por que isto é uma camada e não um detalhe da tela

O motor detecta geometria e mede confluência, mas operava sem saber onde estão os preços
que **todo mundo** está olhando. Máxima de ontem, VWAP, POC, número redondo: não são
indicadores, são pontos de Schelling — funcionam porque muita gente os enxerga ao mesmo
tempo e coloca ordem neles.

Um sinal que nasce a 2 pontos da máxima de ontem tem um obstáculo à frente que a geometria
do candle não vê. É esse buraco que este módulo fecha.

## O que entra, e por quê cada um

| nível | por que importa |
|---|---|
| máx/mín/fech de ontem | referência universal, aparece em todo home broker |
| abertura de hoje | separa quem está ganhando de quem está perdendo no dia |
| VWAP | o preço médio ponderado — referência de institucional no intradiário |
| POC / VAH / VAL | onde o volume de fato negociou; ímã e barreira |
| janelas de PTAX | o BC consulta às 10h, 11h, 12h e 13h, 10 min cada |
| números redondos | 5.200 no WDO, 140.000 no WIN — ordem se acumula ali |
| gap de abertura | enquanto aberto, é alvo natural |

**PTAX:** o Banco Central faz quatro consultas diárias com dealers — 10h00–10h10,
11h00–11h10, 12h00–12h10 e 13h00–13h10 — e a taxa do dia é a média aritmética das quatro.
Nas janelas há interesse real de grandes participantes em defender preço, e isso aparece
como suporte e resistência intradiário no WDO. Não modelamos a taxa (ela vem do BC, não do
MT5); modelamos **as janelas**, que é o que muda o comportamento do preço.

## O que este módulo NÃO faz

Não pontua e não decide. Produz a régua; quem cruza isso com o sinal é a confluência, e
só depois de medido. Adicionar bônus por proximidade de nível sem walk-forward seria
repetir o erro do peso de janela.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, time

from .instrumentos import Instrumento, resolver
from .tipos import Serie

JANELAS_PTAX = (
    (time(10, 0), time(10, 10)),
    (time(11, 0), time(11, 10)),
    (time(12, 0), time(12, 10)),
    (time(13, 0), time(13, 10)),
)
"""As quatro consultas do Banco Central aos dealers, 10 minutos cada.

Fonte: BCB, *A taxa de câmbio de referência Ptax*. A taxa do dia é a média aritmética das
quatro; cada consulta reflete o preço no instante de abertura da janela.
"""

PASSO_REDONDO = {"WDO": (10.0, 50.0), "WIN": (500.0, 1000.0)}
"""Passos de número redondo por ativo: (menor, maior).

WDO negocia em torno de 5.000 com tick de 0,5 — redondo relevante é a dezena e a
cinquentena. WIN negocia em torno de 140.000 com tick de 5 — a escala é outra, e usar o
mesmo passo nos dois produziria 10 mil níveis num e três no outro.
"""


@dataclass(frozen=True, slots=True)
class Nivel:
    """Um preço de referência, com o motivo de ele existir."""

    preco: float
    rotulo: str
    origem: str

    def distancia(self, atual: float) -> float:
        return self.preco - atual


@dataclass
class ReguaDoDia:
    ativo: str
    momento: datetime
    preco_atual: float
    niveis: list[Nivel] = field(default_factory=list)
    gap_aberto: bool = False
    janela_ptax: bool = False

    def acima(self, n: int = 4) -> list[Nivel]:
        """Os obstáculos à frente numa compra, do mais próximo ao mais distante."""
        return sorted(
            (x for x in self.niveis if x.preco > self.preco_atual), key=lambda x: x.preco
        )[:n]

    def abaixo(self, n: int = 4) -> list[Nivel]:
        return sorted(
            (x for x in self.niveis if x.preco < self.preco_atual),
            key=lambda x: -x.preco,
        )[:n]

    def mais_proximo(self) -> Nivel | None:
        if not self.niveis:
            return None
        return min(self.niveis, key=lambda x: abs(x.preco - self.preco_atual))


def _perfil_de_volume(candles, inst: Instrumento, fatias: int = 40):
    """POC, VAH e VAL por histograma de volume em faixas de preço.

    Aproximação consciente: distribui o volume do candle **uniformemente** entre mínima e
    máxima, porque o MT5 não entrega volume por preço dentro da barra. É o suficiente para
    achar a região onde o negócio se concentrou, que é a pergunta; não serve para leitura
    fina de perfil, e o nome do campo não promete isso.
    """
    if not candles:
        return None, None, None

    topo = max(c.maxima for c in candles)
    fundo = min(c.minima for c in candles)
    if topo <= fundo:
        return None, None, None

    largura = (topo - fundo) / fatias
    baldes = [0.0] * fatias
    for c in candles:
        lo = max(0, min(fatias - 1, int((c.minima - fundo) / largura)))
        hi = max(0, min(fatias - 1, int((c.maxima - fundo) / largura)))
        alcance = hi - lo + 1
        por_fatia = c.volume / alcance if alcance else c.volume
        for k in range(lo, hi + 1):
            baldes[k] += por_fatia

    total = sum(baldes)
    if total <= 0:
        return None, None, None

    i_poc = baldes.index(max(baldes))
    poc = fundo + (i_poc + 0.5) * largura

    # Área de valor: expande do POC para os lados até cobrir 70% do volume — a convenção
    # do perfil de volume clássico.
    acumulado = baldes[i_poc]
    lo = hi = i_poc
    while acumulado < 0.70 * total and (lo > 0 or hi < fatias - 1):
        esq = baldes[lo - 1] if lo > 0 else -1.0
        dir_ = baldes[hi + 1] if hi < fatias - 1 else -1.0
        if dir_ >= esq:
            hi += 1
            acumulado += baldes[hi]
        else:
            lo -= 1
            acumulado += baldes[lo]

    val = fundo + lo * largura
    vah = fundo + (hi + 1) * largura
    return inst.arredondar(poc), inst.arredondar(vah), inst.arredondar(val)


def _redondos(preco: float, ativo: str, inst: Instrumento, quantos: int = 3) -> list[Nivel]:
    passos = PASSO_REDONDO.get(ativo.upper()[:3], (10.0, 50.0))
    saida: list[Nivel] = []
    for passo in passos:
        base = round(preco / passo) * passo
        for k in range(-quantos, quantos + 1):
            valor = base + k * passo
            if valor <= 0:
                continue
            rotulo = "redondo" if passo == passos[0] else "redondo forte"
            saida.append(Nivel(inst.arredondar(valor), rotulo, f"múltiplo de {passo:g}"))
    return saida


def montar(
    serie: Serie, vwap_atual: float | None = None, momento: datetime | None = None
) -> ReguaDoDia:
    """A régua do ativo no instante `momento`.

    Todos os preços saem **arredondados ao tick válido** do contrato. Um nível fora do
    tick é um preço que não existe no book: a corretora rejeita ou arredonda para o lado
    que quiser, e a tela teria mostrado um número inexequível como se fosse operável.
    """
    agora = momento or datetime.now()
    inst = resolver(serie.ativo)
    hoje: date = agora.date()

    do_dia = [c for c in serie.candles if c.ts.date() == hoje]
    anteriores = [c for c in serie.candles if c.ts.date() < hoje]
    if not anteriores:
        dia_anterior = None
    else:
        dia_anterior = anteriores[-1].ts.date()

    atual = (do_dia or serie.candles)[-1].fechamento if serie.candles else 0.0
    niveis: list[Nivel] = []

    if dia_anterior is not None:
        de_ontem = [c for c in anteriores if c.ts.date() == dia_anterior]
        if de_ontem:
            anterior_ohlc = (
                (max(c.maxima for c in de_ontem), "máxima de ontem"),
                (min(c.minima for c in de_ontem), "mínima de ontem"),
                (de_ontem[-1].fechamento, "fechamento de ontem"),
            )
            for valor, rotulo in anterior_ohlc:
                niveis.append(Nivel(inst.arredondar(valor), rotulo, "pregão anterior"))

            poc, vah, val = _perfil_de_volume(de_ontem, inst)
            de_ontem_vp = (
                (poc, "POC de ontem"),
                (vah, "VAH de ontem"),
                (val, "VAL de ontem"),
            )
            for valor, rotulo in de_ontem_vp:
                if valor is not None:
                    niveis.append(Nivel(valor, rotulo, "perfil de volume"))

    gap = False
    if do_dia:
        abertura = do_dia[0].abertura
        niveis.append(Nivel(inst.arredondar(abertura), "abertura de hoje", "sessão"))
        if dia_anterior is not None:
            fech_ontem = [c for c in anteriores if c.ts.date() == dia_anterior]
            if fech_ontem:
                anterior = fech_ontem[-1].fechamento
                # Gap segue aberto enquanto o preço não voltou a tocar o fechamento.
                gap = (abertura > anterior and min(c.minima for c in do_dia) > anterior) or (
                    abertura < anterior and max(c.maxima for c in do_dia) < anterior
                )

        poc, vah, val = _perfil_de_volume(do_dia, inst)
        de_hoje_vp = ((poc, "POC de hoje"), (vah, "VAH de hoje"), (val, "VAL de hoje"))
        for valor, rotulo in de_hoje_vp:
            if valor is not None:
                niveis.append(Nivel(valor, rotulo, "perfil de volume"))

    if vwap_atual is not None and vwap_atual > 0:
        niveis.append(Nivel(inst.arredondar(vwap_atual), "VWAP", "sessão"))

    niveis.extend(_redondos(atual, serie.ativo, inst))

    # Deduplica por preço mantendo o rótulo mais específico — dois níveis no mesmo preço
    # é confluência, mas exibir "5.200 redondo" e "5.200 POC" em linhas separadas faz a
    # régua parecer o dobro do que é.
    por_preco: dict[float, Nivel] = {}
    for n in niveis:
        atual_n = por_preco.get(n.preco)
        if atual_n is None or atual_n.rotulo.startswith("redondo"):
            por_preco[n.preco] = n

    return ReguaDoDia(
        ativo=serie.ativo,
        momento=agora,
        preco_atual=atual,
        niveis=sorted(por_preco.values(), key=lambda x: x.preco),
        gap_aberto=gap,
        janela_ptax=em_janela_ptax(agora),
    )


def em_janela_ptax(momento: datetime | None = None) -> bool:
    """O BC está consultando dealers agora?

    Nas janelas há interesse real de grandes participantes em defender preço. Não é sinal
    de direção — é aviso de que o preço pode não estar se movendo por fluxo genuíno.
    """
    t = (momento or datetime.now()).time()
    return any(inicio <= t < fim for inicio, fim in JANELAS_PTAX)


def _nivel_dict(n: Nivel, atual: float) -> dict:
    return {
        "preco": n.preco,
        "rotulo": n.rotulo,
        "origem": n.origem,
        "distancia": round(n.distancia(atual), 2),
    }


def para_dict(r: ReguaDoDia) -> dict:
    return {
        "ativo": r.ativo,
        "momento": r.momento.isoformat(),
        "precoAtual": r.preco_atual,
        "gapAberto": r.gap_aberto,
        "janelaPtax": r.janela_ptax,
        "maisProximo": (
            {"preco": r.mais_proximo().preco, "rotulo": r.mais_proximo().rotulo}
            if r.mais_proximo()
            else None
        ),
        "acima": [_nivel_dict(n, r.preco_atual) for n in r.acima()],
        "abaixo": [_nivel_dict(n, r.preco_atual) for n in r.abaixo()],
        "todos": [
            {"preco": n.preco, "rotulo": n.rotulo, "origem": n.origem}
            for n in r.niveis
        ],
    }
