"""O funil visível — todo setup que apareceu, em todos os tempos, e onde cada um morreu.

## Por que existe

Em 13/08/2026 o WDO teve 27 detecções em 5min, 8 em 15min, 8 em 30min e 7 em 60min. Duas
viraram sinal. A tela mostrava **as duas**, e o operador olhava um dia de 24 pontos de
range concluindo que o motor estava cego.

Ele não estava: avaliou 50 setups e recusou 48, vários por três centésimos de score. Mas
recusa invisível é indistinguível de cegueira, e essa é a diferença entre um produto que
ensina e um que só emite.

> Um operador aprende mais vendo por que 48 setups foram recusados do que vendo os 2
> aprovados. — a razão de `Raciocinio.vigiando` existir; isto é a mesma ideia estendida
> para todos os tempos e para uma janela de tempo, em vez de um candle só.

## O que ele NÃO é

Não é uma lista de entradas alternativas. Um setup que morreu no corte **não é uma entrada
que você deveria ter feito** — é uma que o motor mediu e recusou. Apresentá-lo como
oportunidade perdida inverteria o sentido do funil e convidaria o operador a operar
justamente o que a medição reprova.

Por isso o campo se chama `faltou` e não "quase entrou", e por isso `estagio` diz em qual
camada morreu: quem lê precisa saber que a recusa foi uma decisão, não um descuido.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime

from . import confluencia, multitimeframe, padroes
from . import contexto as ctx_mod
from .decisao import montar
from .limiares import PADRAO, Limiares
from .tipos import Serie, Timeframe

TIMEFRAMES = (Timeframe.M5, Timeframe.M15, Timeframe.M30, Timeframe.H1)

CANDLES_POR_TF = {Timeframe.M5: 24, Timeframe.M15: 12, Timeframe.M30: 8, Timeframe.H1: 6}
"""Quantos candles recentes varrer em cada tempo.

Escala com a duração: 24 candles de 5min são 2 horas; 6 de 60min são 6 horas. Uma janela
fixa em número de candles daria 2 horas num tempo e 30 horas no outro, e a lista ficaria
dominada por setups velhos dos tempos maiores.
"""


@dataclass(frozen=True, slots=True)
class Candidato:
    """Um setup que o motor viu, com o veredito e a distância até virar entrada."""

    ativo: str
    timeframe: str
    ts: str
    hora: str
    padrao: str
    padrao_id: str
    direcao: str
    forca: float
    score: float
    corte: float

    estagio: str
    """Onde morreu: `vetado` · `score` · `mtf` · `rr` · `aprovado`.

    A camada importa mais que o número. Morrer no `score` é estar perto de tudo e faltar
    confluência; morrer no `mtf` é ter confluência e estar contra o tempo maior — o
    segundo é um setup bom na direção errada, e são erros diferentes.
    """

    motivo: str
    faltou: str
    tendencia: str
    janela_pregao: str

    entrada: float | None = None
    stop: float | None = None
    alvo: float | None = None
    rr: float | None = None

    @property
    def distancia_do_corte(self) -> float:
        """Quanto falta de score para passar. Negativo = passou do corte.

        É a chave de ordenação da lista: o que interessa não é o setup com maior score
        absoluto, é o que chegou mais perto de virar entrada sem virar.
        """
        return self.corte - self.score


@dataclass
class Varredura:
    ativo: str
    momento: str
    candidatos: list[Candidato] = field(default_factory=list)
    por_estagio: dict[str, int] = field(default_factory=dict)

    @property
    def aprovados(self) -> list[Candidato]:
        return [c for c in self.candidatos if c.estagio == "aprovado"]

    @property
    def no_fio(self) -> list[Candidato]:
        """Recusados a menos de 0,05 de score do corte.

        O número não é limiar de decisão — nada aqui decide nada. É recorte de leitura:
        um setup que faltou 0,03 e um que faltou 0,40 são fenômenos diferentes, e listar
        os dois juntos como "recusado" esconde justamente a informação útil.
        """
        return [
            c
            for c in self.candidatos
            if c.estagio != "aprovado" and 0 < c.distancia_do_corte <= 0.05
        ]


def _classificar(
    serie: Serie, i: int, deteccao, ctx, lim: Limiares, conjunto: dict, capital: float
) -> tuple[str, str, str, object]:
    """Roda o setup pelo funil e devolve (estagio, motivo, faltou, sinal_ou_none).

    Reconstrói a recusa em vez de pedir o motivo ao motor: `decisao.montar` devolve `None`
    sem explicar, e mudá-lo para devolver motivo poluiria a assinatura do caminho quente
    por causa de uma tela.
    """
    avaliacao = confluencia.avaliar(serie, i, deteccao, ctx, lim)

    if avaliacao.vetos:
        return "vetado", "vetado pelo motor", avaliacao.vetos[0], None

    if avaliacao.score < lim.score_minimo_sinal:
        falta = lim.score_minimo_sinal - avaliacao.score
        return (
            "score",
            "confluência insuficiente",
            f"faltaram {falta:.2f} de score para o corte de {lim.score_minimo_sinal:.2f}",
            None,
        )

    if conjunto:
        vies = multitimeframe.calcular_vies(conjunto, serie[i].ts, lim)
        ajustada = multitimeframe.aplicar(avaliacao, vies, lim)
        if not ajustada.aprovado_com(lim):
            return "mtf", "contra o viés dos tempos maiores", vies.descrever(), None
        avaliacao = ajustada

    sinal = montar(serie, i, avaliacao, ctx, capital, lim)
    if sinal is None:
        return (
            "rr",
            "nenhum alvo à frente paga o risco",
            f"R:R abaixo do mínimo de {lim.rr_minimo:.1f}",
            None,
        )

    return "aprovado", "virou entrada", "passou em todas as camadas", sinal


def varrer(
    series: dict[Timeframe, Serie],
    ativo: str,
    capital: float = 20_000.0,
    lim: Limiares = PADRAO,
    agora: datetime | None = None,
) -> Varredura:
    """Todo setup recente, em todos os tempos, com o veredito de cada um.

    As séries chegam **já podadas** do candle em formação por `analisar`/`somente_fechados`
    — aqui a poda é refeita porque este caminho não passa por eles, e um setup listado a
    partir de um candle pela metade some no fechamento. Uma lista que muda sozinha entre
    dois olhares destrói a confiança na tela inteira.
    """
    varredura = Varredura(
        ativo=ativo, momento=(agora or datetime.now()).strftime("%d/%m %H:%M")
    )

    for tf in TIMEFRAMES:
        serie = series.get(tf)
        if serie is None:
            continue
        serie = multitimeframe.somente_fechados(serie, agora)

        limiares = lim.para_timeframe(tf)
        if len(serie) < limiares.tendencia_min_candles + 2:
            continue

        conjunto = multitimeframe.montar_conjunto(serie)
        inicio = max(limiares.tendencia_min_candles, len(serie) - CANDLES_POR_TF[tf])

        for i in range(inicio, len(serie)):
            ctx = ctx_mod.ler(serie, i, limiares)
            for deteccao in padroes.detectar_em(serie, i, ctx, limiares):
                estagio, motivo, faltou, sinal = _classificar(
                    serie, i, deteccao, ctx, limiares, conjunto, capital
                )
                varredura.candidatos.append(
                    Candidato(
                        ativo=ativo,
                        timeframe=tf.rotulo,
                        ts=serie[i].ts.isoformat(),
                        hora=serie[i].ts.strftime("%H:%M"),
                        padrao=deteccao.nome,
                        padrao_id=deteccao.padrao_id,
                        direcao=deteccao.direcao.value,
                        forca=round(deteccao.forca, 2),
                        score=round(
                            confluencia.avaliar(serie, i, deteccao, ctx, limiares).score, 3
                        ),
                        corte=limiares.score_minimo_sinal,
                        estagio=estagio,
                        motivo=motivo,
                        faltou=faltou,
                        tendencia=ctx.tendencia.value,
                        janela_pregao=ctx.janela_pregao,
                        entrada=getattr(sinal, "entrada", None),
                        stop=getattr(sinal, "stop", None),
                        alvo=getattr(sinal, "alvo", None),
                        rr=round(sinal.rr, 2) if sinal is not None else None,
                    )
                )

    for c in varredura.candidatos:
        varredura.por_estagio[c.estagio] = varredura.por_estagio.get(c.estagio, 0) + 1

    # Aprovado primeiro, depois o que chegou mais perto do corte, depois o mais recente.
    # A ordem é a leitura: "o que virou entrada, o que quase virou, e o resto".
    varredura.candidatos.sort(
        key=lambda c: (c.estagio != "aprovado", c.distancia_do_corte, c.ts), reverse=False
    )
    return varredura


def para_dict(v: Varredura) -> dict:
    return {
        "ativo": v.ativo,
        "momento": v.momento,
        "total": len(v.candidatos),
        "porEstagio": v.por_estagio,
        "aprovados": len(v.aprovados),
        "noFio": len(v.no_fio),
        "candidatos": [
            {
                "ativo": c.ativo,
                "timeframe": c.timeframe,
                "ts": c.ts,
                "hora": c.hora,
                "padrao": c.padrao,
                "padraoId": c.padrao_id,
                "direcao": c.direcao,
                "forca": c.forca,
                "score": c.score,
                "corte": c.corte,
                "faltouScore": round(c.distancia_do_corte, 3),
                "estagio": c.estagio,
                "motivo": c.motivo,
                "faltou": c.faltou,
                "tendencia": c.tendencia,
                "janelaPregao": c.janela_pregao,
                "entrada": c.entrada,
                "stop": c.stop,
                "alvo": c.alvo,
                "rr": c.rr,
            }
            for c in v.candidatos
        ],
    }
