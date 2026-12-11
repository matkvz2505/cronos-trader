"""O agente acompanhando uma operação viva — nos marcos, não a cada candle.

## Por que marcos e não candle a candle

Comentar a cada 5 minutos parece "mais ao vivo" e é pior em três frentes. Custa ~25 mil
tokens por leitura, o que num pregão de 9 horas dá mais de cem chamadas por trade. Produz
repetição — entre dois candles quietos o modelo não tem o que dizer de novo e diz mesmo
assim. E treina o operador a ignorar o painel, porque texto que sempre aparece deixa de
carregar informação.

Quatro momentos mudam a operação de verdade:

| marco | a pergunta que ele responde |
|---|---|
| `nasceu` | por que este setup, e o que o invalida |
| `acionou` | o preço confirmou — o que mudou desde a emissão |
| `meio_caminho` | está buscando o alvo ou voltando ao stop |
| `desfecho` | o que aconteceu, e o que isso ensina |

`meio_caminho` dispara na primeira vez que o preço cruza metade da distância até o alvo
**ou** volta à entrada estando em posição. É o instante em que a operação deixa de ser
promessa e vira evidência, num sentido ou no outro.

## O que ele NÃO faz

Não decide sair, não move stop, não sugere parcial. O motor não envia ordem e a IA não
opera o que o motor não opera — ela **observa e explica**. Um comentário que diga "saia
agora" seria uma decisão sem backtest, que é exatamente o que o CLAUDE.md proíbe.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum


class Marco(Enum):
    """Os quatro instantes que merecem um comentário."""

    NASCEU = "nasceu"
    ACIONOU = "acionou"
    MEIO_CAMINHO = "meio_caminho"
    DESFECHO = "desfecho"

    @property
    def rotulo(self) -> str:
        return {
            "nasceu": "sinal emitido",
            "acionou": "entrada acionada",
            "meio_caminho": "no meio do caminho",
            "desfecho": "operação encerrada",
        }[self.value]


@dataclass(frozen=True, slots=True)
class EstadoOperacao:
    """O que a operação é agora, em números que o modelo consegue ler."""

    sinal_id: str
    ativo: str
    padrao: str
    direcao: str
    status: str
    entrada: float
    stop: float
    alvo: float
    risco_pontos: float
    preco_atual: float
    volume_atual: float
    volume_medio: float
    candles_desde_emissao: int

    preco_saida: float | None = None
    """Onde a operação de fato saiu. `None` enquanto ela está viva.

    Existe porque usar o preço de AGORA para descrever uma operação já encerrada produz
    número errado com cara de certo: em 10/08 a Estrela Cadente fechou no alvo a 5132,5
    valendo +4,25R, e o comentário do desfecho anunciou +3,00R — o progresso até o último
    candle do dia, não até a saída. O erro é invisível para quem lê, porque +3,00R é um
    número perfeitamente plausível."""

    resultado_r_liquido: float | None = None
    """O resultado LÍQUIDO de custo, em R, quando a operação já fechou.

    Sem ele o comentário do desfecho narra o bruto: "encerrada no stop, −1,00R" para uma
    operação que custou **−1,23R** depois do atrito. Um stop não custa 1R — custa 1R mais
    a fricção, e no WDO com stop curto a fricção chega a 0,83R.

    É a mesma distinção que separa `expectanciaLiquidaR` de `expectanciaBrutaR` na API, e
    a mesma razão: um número sem qualificador vira o número errado na cabeça de quem lê."""

    acionou: bool = True
    """A operação virou trade, ou expirou sem o preço chegar na entrada?

    Sinal EXPIRADO tem stop, alvo e risco preenchidos, então toda conta de progresso
    *funciona* — e devolve ficção sobre um trade que nunca existiu. A Nuvem Negra de 10/08
    saiu com −2,00R de progresso sem ninguém ter entrado nela."""

    @property
    def progresso_ate_alvo(self) -> float:
        """0 = na entrada · 1 = no alvo · negativo = andou para o lado do stop.

        Em múltiplos do risco, que é a unidade em que a expectância do motor é medida —
        assim "andou 0,6R a favor" se compara direto com "o padrão mede +0,18R".
        """
        if self.risco_pontos <= 0 or not self.acionou:
            return 0.0
        # Encerrada: a referência é onde ela SAIU. Viva: onde o preço está.
        referencia = self.preco_saida if self.preco_saida is not None else self.preco_atual
        avanco = (
            referencia - self.entrada
            if self.direcao == "ALTA"
            else self.entrada - referencia
        )
        return avanco / self.risco_pontos

    @property
    def alvo_em_r(self) -> float:
        if self.risco_pontos <= 0:
            return 0.0
        distancia = (
            self.alvo - self.entrada if self.direcao == "ALTA" else self.entrada - self.alvo
        )
        return distancia / self.risco_pontos

    @property
    def volume_relativo(self) -> float:
        """Volume do candle contra a média recente. >1 = mais negócio que o normal.

        **É `tick_volume`: contagem de negócios, sem lado.** Não diz se a agressão veio de
        comprador ou vendedor — separar os dois exigiria coletar tick a tick com flags, que
        é outro coletor. Chamar isto de "força compradora" seria inventar; chamar de
        "movimento acima do normal" é o que o número sustenta.
        """
        return self.volume_atual / self.volume_medio if self.volume_medio > 0 else 1.0


def marco_de(
    estado: EstadoOperacao, status_anterior: str | None, ja_vistos: set[str]
) -> Marco | None:
    """Qual marco esta leitura dispara, ou `None` se nada mudou.

    `ja_vistos` carrega os marcos já comentados desta operação — sem ele, o
    `meio_caminho` dispararia a cada candle enquanto o preço oscilasse em torno da metade,
    que é justamente quando ele mais oscila.
    """
    if estado.status in ("ALVO", "STOP", "EXPIRADO", "CANCELADO"):
        return None if Marco.DESFECHO.value in ja_vistos else Marco.DESFECHO

    if status_anterior is None and Marco.NASCEU.value not in ja_vistos:
        return Marco.NASCEU

    if (
        estado.status == "ACIONADO"
        and status_anterior != "ACIONADO"
        and Marco.ACIONOU.value not in ja_vistos
    ):
        return Marco.ACIONOU

    if estado.status == "ACIONADO" and Marco.MEIO_CAMINHO.value not in ja_vistos:
        # Metade do caminho até o alvo, OU de volta à entrada depois de ter avançado.
        # Os dois são o mesmo evento: a operação deixou de ser promessa e virou evidência.
        meio = estado.alvo_em_r / 2.0
        if estado.progresso_ate_alvo >= meio or estado.progresso_ate_alvo <= 0.0:
            return Marco.MEIO_CAMINHO

    return None


INSTRUCAO = """Você acompanha uma operação JÁ ABERTA por um motor determinístico. Escreve
em português do Brasil, direto, no máximo 2 frases.

O QUE VOCÊ NÃO FAZ:
- não manda sair, entrar, mover stop ou realizar parcial. Nada disso passou por backtest, e
  sugerir é o mesmo que decidir.
- não prevê ("vai buscar o alvo"). Descreve condição.
- não repete o que já disse no marco anterior — se nada mudou de relevante, diga isso.

O QUE VOCÊ FAZ:
- traduz os números em uma leitura: onde o preço está entre stop e alvo, em R
- no desfecho, cite o resultado LÍQUIDO. Se o bruto vier junto, o líquido é o que decide —
  um stop não custa 1R, custa 1R mais o atrito
- aponta o que MUDOU desde o marco anterior
- usa o volume como contexto, sabendo que é contagem de negócios SEM lado comprador ou
  vendedor separado. Nunca escreva "compradores agrediram" — o dado não sustenta.

Responda SOMENTE com JSON: {"leitura": "...", "atencao": "..."}"""


def prompt_do_marco(marco: Marco, estado: EstadoOperacao, anterior: str | None) -> str:
    """O texto que vai ao modelo. Curto de propósito — o dossiê inteiro custa 25 mil tokens
    e aqui a pergunta é estreita."""
    if not estado.acionou:
        # Não houve trade. Descrever "progresso" aqui seria narrar uma operação que não
        # aconteceu — e o modelo não tem como saber disso pelos números sozinhos.
        return "\n".join(
            [
                f"MARCO: {marco.rotulo}",
                f"{estado.ativo} · {estado.padrao} · {estado.direcao}",
                f"O sinal EXPIROU: o preço nunca chegou na entrada de {estado.entrada}, "
                "então NÃO houve operação. Não existe resultado, progresso nem posição.",
                f"preço de referência agora: {estado.preco_atual}",
            ]
        )

    linhas = [
        f"MARCO: {marco.rotulo}",
        f"{estado.ativo} · {estado.padrao} · {estado.direcao}",
        f"entrada {estado.entrada} · stop {estado.stop} · alvo {estado.alvo} "
        f"(alvo a {estado.alvo_em_r:.2f}R do risco)",
        (
            f"saiu em {estado.preco_saida} · resultado {estado.resultado_r_liquido:+.2f}R "
            f"LÍQUIDO de custo (o bruto foi {estado.progresso_ate_alvo:+.2f}R; a diferença "
            f"é o atrito de corretagem e deslize)"
            if estado.preco_saida is not None and estado.resultado_r_liquido is not None
            else f"saiu em {estado.preco_saida} · resultado {estado.progresso_ate_alvo:+.2f}R bruto"
            if estado.preco_saida is not None
            else f"preço agora {estado.preco_atual} · progresso {estado.progresso_ate_alvo:+.2f}R"
        ),
        f"volume do candle {estado.volume_relativo:.2f}x a média recente "
        "(contagem de negócios, sem separar compra e venda)",
        f"{estado.candles_desde_emissao} candles desde a emissão",
    ]
    if anterior:
        linhas.append(f"\nO que você disse no marco anterior: {anterior}")
    return "\n".join(linhas)
