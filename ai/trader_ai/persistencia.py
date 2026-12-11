"""Acesso ao Postgres compartilhado com o backend.

O **backend Node é dono do schema** (Prisma); este módulo apenas lê e escreve nas mesmas
tabelas. Duas consequências práticas que valem lembrar ao mexer aqui:

1. **Colunas são camelCase e precisam de aspas.** Prisma não converte nomes de campo, só
   de tabela (`@@map`). Então é `sinais` (tabela) mas `"padraoId"` (coluna). Sem as aspas
   o Postgres normaliza para minúsculo e a coluna "não existe".

2. **`id` é gerado pelo cliente, não pelo banco.** `@default(uuid())` do Prisma roda no
   Node; a coluna não tem DEFAULT. Quem insere daqui precisa gerar o UUID.

Tudo é opcional: sem `DATABASE_URL` no ambiente, `disponivel()` devolve `False` e o motor
continua funcionando sobre CSV. O banco é para o produto; o motor não depende dele.
"""

from __future__ import annotations

import json
import os
import uuid
from contextlib import contextmanager
from datetime import datetime
from typing import Any

from .instrumentos import resolver
from .tipos import Candle, Serie, Timeframe

_URL_ENV = "DATABASE_URL"


def url() -> str | None:
    return os.environ.get(_URL_ENV) or None


def disponivel() -> bool:
    if not url():
        return False
    try:
        import psycopg  # noqa: F401
    except ImportError:
        return False
    return True


@contextmanager
def conexao():
    """Conexão com autocommit desligado — cada operação decide quando confirmar."""
    import psycopg

    endereco = url()
    if not endereco:
        raise RuntimeError(
            f"{_URL_ENV} não definida. Configure-a ou use os comandos de arquivo da CLI."
        )
    # Prisma usa `?schema=public`, que o libpq não entende como parâmetro de conexão.
    endereco = endereco.split("?")[0]
    with psycopg.connect(endereco) as conn:
        yield conn


def testar() -> tuple[bool, str]:
    """`(ok, detalhe)` — usado pela rota de saúde."""
    if not url():
        return False, f"{_URL_ENV} não configurada"
    try:
        with conexao() as conn, conn.cursor() as cur:
            cur.execute("SELECT 1")
            cur.fetchone()
        return True, "conectado"
    except Exception as erro:  # noqa: BLE001 — a rota de saúde reporta qualquer falha
        return False, str(erro)[:200]


# ---------------------------------------------------------------------------
# Candles
# ---------------------------------------------------------------------------


def gravar_candles(serie: Serie) -> int:
    """Upsert idempotente por `(ativo, timeframe, ts)`.

    Idempotência importa muito aqui: o coletor relê as últimas N barras a cada ciclo, e o
    último candle muda de valor enquanto está em formação. Sem o `DO UPDATE`, ou
    duplicaria, ou congelaria o candle atual no primeiro valor lido.
    """
    if not serie.candles:
        return 0

    linhas = [
        (
            serie.ativo,
            serie.timeframe.name,
            c.ts,
            c.abertura,
            c.maxima,
            c.minima,
            c.fechamento,
            c.volume,
        )
        for c in serie.candles
    ]

    with conexao() as conn, conn.cursor() as cur:
        cur.executemany(
            """
            INSERT INTO candles
                (ativo, timeframe, ts, abertura, maxima, minima, fechamento, volume)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (ativo, timeframe, ts) DO UPDATE SET
                abertura   = EXCLUDED.abertura,
                maxima     = EXCLUDED.maxima,
                minima     = EXCLUDED.minima,
                fechamento = EXCLUDED.fechamento,
                volume     = EXCLUDED.volume
            """,
            linhas,
        )
        conn.commit()
    return len(linhas)


def ler_candles(ativo: str, timeframe: Timeframe, limite: int = 5000) -> Serie:
    """Os `limite` candles mais recentes, em ordem cronológica."""
    with conexao() as conn, conn.cursor() as cur:
        cur.execute(
            """
            SELECT ts, abertura, maxima, minima, fechamento, volume
            FROM candles
            WHERE ativo = %s AND timeframe = %s
            ORDER BY ts DESC
            LIMIT %s
            """,
            (ativo, timeframe.name, limite),
        )
        linhas = cur.fetchall()

    candles = [
        Candle(
            ts=linha[0],
            abertura=float(linha[1]),
            maxima=float(linha[2]),
            minima=float(linha[3]),
            fechamento=float(linha[4]),
            volume=float(linha[5]),
        )
        for linha in reversed(linhas)
    ]
    return Serie(ativo, timeframe, candles)


def ler_sinais_periodo(ativo: str, inicio: datetime, fim: datetime) -> list[dict[str, Any]]:
    """Sinais do ativo no intervalo, para o relatório de fechamento.

    Traz `viesMtf` junto porque a janela do pregão em que o sinal nasceu está gravada ali
    — é o que permite o relatório dizer "a abertura americana rendeu X" sem reprocessar
    a série inteira.
    """
    with conexao() as conn, conn.cursor() as cur:
        cur.execute(
            """
            SELECT id, ativo, timeframe, ts, direcao::text, "padraoId", "padraoNome",
                   entrada, stop, alvo, "riscoPontos", "retornoPontos", rr, contratos,
                   score, confiabilidade, status::text, "precoSaida", "resultadoPontos",
                   "zonaQuente", "viesMtf", fatores
            FROM sinais
            WHERE ativo = %s AND ts >= %s AND ts <= %s
            ORDER BY ts DESC
            """,
            (ativo, inicio, fim),
        )
        colunas = [d[0] for d in cur.description]
        linhas = [dict(zip(colunas, linha, strict=False)) for linha in cur.fetchall()]

    # A janela do pregão não é coluna própria — vem do fator `horario` que a confluência
    # gravou no JSON. Extrair aqui evita recalcular contexto para cada sinal do período.
    for linha in linhas:
        linha["janelaPregao"] = _janela_do_sinal(linha.get("fatores"))
    return linhas


def _janela_do_sinal(fatores: Any) -> str:
    if not isinstance(fatores, list):
        return ""
    for f in fatores:
        if isinstance(f, dict) and f.get("nome") == "horario":
            return str(f.get("detalhe") or "")
    return ""


def resumo_candles() -> list[dict[str, Any]]:
    with conexao() as conn, conn.cursor() as cur:
        cur.execute(
            """
            SELECT ativo, timeframe, COUNT(*), MIN(ts), MAX(ts)
            FROM candles GROUP BY ativo, timeframe ORDER BY ativo, timeframe
            """
        )
        return [
            {
                "ativo": linha[0],
                "timeframe": linha[1],
                "total": linha[2],
                "primeiro": linha[3].isoformat() if linha[3] else None,
                "ultimo": linha[4].isoformat() if linha[4] else None,
            }
            for linha in cur.fetchall()
        ]


# ---------------------------------------------------------------------------
# Sinais e detecções
# ---------------------------------------------------------------------------


def gravar_sinais(
    sinais: list[Any], vies: str | None = None, teses: dict[int, Any] | None = None
) -> int:
    """Persiste sinais do motor. Devolve quantos foram **novos**.

    `ON CONFLICT DO NOTHING` pela chave `(ativo, timeframe, ts, padraoId)`: reprocessar o
    mesmo candle — restart do coletor, análise manual repetida — não pode gerar sinal
    duplicado nem sobrescrever o status de um sinal que já está sendo acompanhado.
    """
    if not sinais:
        return 0

    teses = teses or {}
    linhas = []
    for s in sinais:
        fatores = [
            {"nome": f.nome, "multiplicador": f.multiplicador, "detalhe": f.detalhe}
            for f in s.avaliacao.fatores
        ]
        tese = teses.get(s.indice)
        linhas.append(
            (
                str(uuid.uuid4()),
                s.ativo,
                s.timeframe.name,
                s.ts,
                s.direcao.value.upper(),
                s.padrao_id,
                s.padrao_nome,
                s.entrada,
                s.stop,
                s.alvo,
                s.origem_alvo,
                s.risco_pontos,
                s.retorno_pontos,
                s.rr,
                s.contratos,
                s.score,
                s.confiabilidade,
                json.dumps(fatores, ensure_ascii=False),
                list(s.observacoes),
                s.avaliacao.zona_quente,
                vies,
                json.dumps(tese.para_dict(), ensure_ascii=False) if tese else None,
            )
        )

    with conexao() as conn, conn.cursor() as cur:
        cur.executemany(
            """
            INSERT INTO sinais (
                id, ativo, timeframe, ts, direcao, "padraoId", "padraoNome",
                entrada, stop, alvo, "origemAlvo", "riscoPontos", "retornoPontos", rr,
                contratos, score, confiabilidade, fatores, observacoes, "zonaQuente",
                "viesMtf", tese, status
            ) VALUES (
                %s, %s, %s, %s, %s::"Direcao", %s, %s,
                %s, %s, %s, %s, %s, %s, %s,
                %s, %s, %s, %s::jsonb, %s, %s,
                %s, %s::jsonb, 'ABERTO'::"StatusSinal"
            )
            ON CONFLICT (ativo, timeframe, ts, "padraoId") DO NOTHING
            """,
            linhas,
        )
        gravados = cur.rowcount
        conn.commit()
    return max(0, gravados)


def gravar_deteccoes(ativo: str, timeframe: Timeframe, deteccoes: list[Any], serie: Serie) -> int:
    """Detecções para marcar no gráfico — inclui as que não viraram sinal."""
    if not deteccoes:
        return 0

    linhas = [
        (
            str(uuid.uuid4()),
            ativo,
            timeframe.name,
            serie[d.indice_fim].ts,
            d.padrao_id,
            d.nome,
            d.direcao.value,
            d.forca,
            d.score_bruto,
        )
        for d in deteccoes
        if d.indice_fim < len(serie)
    ]

    with conexao() as conn, conn.cursor() as cur:
        cur.executemany(
            """
            INSERT INTO deteccoes
                (id, ativo, timeframe, ts, "padraoId", "padraoNome", direcao, forca, "scoreBruto")
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (ativo, timeframe, ts, "padraoId") DO NOTHING
            """,
            linhas,
        )
        conn.commit()
    return len(linhas)


def atualizar_sinais_abertos(ativo: str, timeframe: Timeframe, serie: Serie) -> dict[str, int]:
    """Acompanha os sinais vivos contra os candles novos.

    É o que fecha o ciclo: sem isto, todo sinal ficaria ABERTO para sempre e a taxa de
    acerto na tela seria zero.

    Aplica a mesma regra conservadora do backtest — **candle que contém stop e alvo conta
    como stop**. Sem tick a tick não há como saber a ordem, e supor o alvo inflaria a
    estatística de toda estratégia de alvo curto.
    """
    if not serie.candles:
        return {}

    with conexao() as conn, conn.cursor() as cur:
        cur.execute(
            """
            SELECT id, direcao::text, entrada, stop, alvo, status::text, ts
            FROM sinais
            WHERE ativo = %s AND timeframe = %s AND status IN ('ABERTO', 'ACIONADO')
            """,
            (ativo, timeframe.name),
        )
        abertos = cur.fetchall()
        if not abertos:
            return {}

        contagem = {"acionado": 0, "alvo": 0, "stop": 0, "expirado": 0}
        agora = datetime.now()

        for sinal_id, direcao, entrada, stop, alvo, status, ts_sinal in abertos:
            entrada, stop, alvo = float(entrada), float(stop), float(alvo)
            compra = direcao == "ALTA"
            posteriores = [c for c in serie.candles if c.ts > ts_sinal]
            if not posteriores:
                continue

            acionado = status == "ACIONADO"
            novo_status: str | None = None
            preco_saida: float | None = None

            for candle in posteriores:
                if not acionado:
                    tocou = candle.maxima >= entrada if compra else candle.minima <= entrada
                    if tocou:
                        acionado = True
                        contagem["acionado"] += 1
                    else:
                        continue

                bateu_stop = candle.minima <= stop if compra else candle.maxima >= stop
                bateu_alvo = candle.maxima >= alvo if compra else candle.minima <= alvo
                if bateu_stop:
                    novo_status, preco_saida = "STOP", stop
                    break
                if bateu_alvo:
                    novo_status, preco_saida = "ALVO", alvo
                    break

            # Sinal antigo que nunca acionou expira: o contexto que o gerou já passou.
            if novo_status is None and not acionado:
                idade_min = (agora - ts_sinal).total_seconds() / 60
                if idade_min > timeframe.value * 4:
                    novo_status = "EXPIRADO"

            if novo_status:
                resultado = None
                resultado_r = None
                custo_r = None
                if preco_saida is not None:
                    resultado = (preco_saida - entrada) if compra else (entrada - preco_saida)
                    # O R LÍQUIDO é gravado aqui, e não recalculado pelo backend.
                    #
                    # Converter ponto em real é conhecimento de `instrumentos.py` — um
                    # ponto de WDO vale 50× um de WIN — e o custo em R depende só da
                    # distância do stop. Duplicar essas duas regras no Node produziria
                    # duas implementações da mesma conta, e elas divergem em uma semana.
                    risco = abs(entrada - stop)
                    if risco > 0:
                        inst = resolver(ativo)
                        custo_r = inst.custo_em_r(risco)
                        resultado_r = inst.resultado_em_r(resultado, risco)
                cur.execute(
                    """
                    UPDATE sinais
                    SET status = %s::"StatusSinal", "precoSaida" = %s,
                        "resultadoPontos" = %s, "resultadoR" = %s, "custoR" = %s,
                        "fechadoEm" = NOW()
                    WHERE id = %s
                    """,
                    (novo_status, preco_saida, resultado, resultado_r, custo_r, sinal_id),
                )
                contagem[novo_status.lower()] = contagem.get(novo_status.lower(), 0) + 1
            elif acionado and status != "ACIONADO":
                cur.execute(
                    """UPDATE sinais SET status = 'ACIONADO'::"StatusSinal" WHERE id = %s""",
                    (sinal_id,),
                )

        conn.commit()
        return {k: v for k, v in contagem.items() if v}



def preencher_resultado_r() -> int:
    """Calcula `resultadoR`/`custoR` dos sinais já fechados que não os têm.

    Roda uma vez depois da migration. Sem isto o histórico existente sai do placar: a
    consulta de desempenho passou a exigir `resultadoR` — de propósito, para não misturar
    duas fórmulas na mesma média — e sinais fechados antes da coluna existir ficariam de
    fora para sempre.

    Não é reprocessamento nem reinterpretação: `resultadoPontos` e `riscoPontos` já estão
    gravados e são o que aconteceu. O que faltava era a conversão para R líquido, que
    depende de `instrumentos.py`.

        python -c "from trader_ai import persistencia; print(persistencia.preencher_resultado_r())"
    """
    with conexao() as conn, conn.cursor() as cur:
        cur.execute(
            """
            SELECT id, ativo, "resultadoPontos", "riscoPontos"
            FROM sinais
            WHERE "resultadoR" IS NULL
              AND "resultadoPontos" IS NOT NULL
              AND "riscoPontos" > 0
            """
        )
        pendentes = cur.fetchall()
        atualizados = 0
        for sinal_id, ativo, resultado_pontos, risco_pontos in pendentes:
            risco = float(risco_pontos)
            inst = resolver(ativo)
            custo_r = inst.custo_em_r(risco)
            resultado_r = inst.resultado_em_r(float(resultado_pontos), risco)
            cur.execute(
                'UPDATE sinais SET "resultadoR" = %s, "custoR" = %s WHERE id = %s',
                (resultado_r, custo_r, sinal_id),
            )
            atualizados += 1
        conn.commit()
        return atualizados


# ---------------------------------------------------------------------------
# Backtest e calibração
# ---------------------------------------------------------------------------


def gravar_execucao_backtest(
    ativo: str,
    timeframe: Timeframe,
    capital: float,
    modo: str,
    resultado: Any,
    inicio: datetime,
    fim: datetime,
) -> str:
    por_padrao = {
        pid: {
            "nome": e.nome,
            "n": e.n,
            "acertos": e.acertos,
            "taxaAcerto": e.taxa_acerto,
            "expectanciaR": e.expectancia_r,
            "resultadoReais": e.resultado_reais,
        }
        for pid, e in resultado.por_padrao.items()
    }
    por_janela = {
        janela: {
            "n": e.n,
            "taxaAcerto": e.taxa_acerto,
            "expectanciaR": e.expectancia_r,
            "resultadoReais": e.resultado_reais,
        }
        for janela, e in resultado.por_janela.items()
    }

    execucao_id = str(uuid.uuid4())
    with conexao() as conn, conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO execucoes_backtest (
                id, ativo, timeframe, inicio, fim, capital, modo,
                "sinaisGerados", acionados, "taxaAcerto", "expectanciaR",
                "resultadoReais", "rebaixamentoMax", "porPadrao", "porJanela"
            ) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s::jsonb,%s::jsonb)
            """,
            (
                execucao_id,
                ativo,
                timeframe.name,
                inicio,
                fim,
                capital,
                modo,
                len(resultado.operacoes),
                len(resultado.acionadas),
                resultado.taxa_acerto,
                resultado.expectancia_r,
                resultado.resultado_reais,
                resultado.rebaixamento_maximo,
                json.dumps(por_padrao, ensure_ascii=False),
                json.dumps(por_janela, ensure_ascii=False),
            ),
        )
        conn.commit()
    return execucao_id


def gravar_calibracoes(ativo: str, timeframe: Timeframe, resultado: Any, minimo: int) -> int:
    """Escreve a confiabilidade **medida** por padrão.

    Grava também os insuficientes, com `suficiente = false`: a tela precisa poder mostrar
    "3 ocorrências, sem evidência" em vez de simplesmente omitir o padrão.
    """
    linhas = [
        (
            pid,
            ativo,
            timeframe.name,
            e.taxa_acerto,
            e.expectancia_r,
            e.n,
            e.n >= minimo,
        )
        for pid, e in resultado.por_padrao.items()
    ]
    if not linhas:
        return 0

    with conexao() as conn, conn.cursor() as cur:
        cur.executemany(
            """
            INSERT INTO calibracoes_padrao
                ("padraoId", ativo, timeframe, "taxaAcerto", "expectanciaR",
                 ocorrencias, suficiente, "atualizadoEm")
            VALUES (%s, %s, %s, %s, %s, %s, %s, NOW())
            ON CONFLICT ("padraoId", ativo, timeframe) DO UPDATE SET
                "taxaAcerto"   = EXCLUDED."taxaAcerto",
                "expectanciaR" = EXCLUDED."expectanciaR",
                ocorrencias    = EXCLUDED.ocorrencias,
                suficiente     = EXCLUDED.suficiente,
                "atualizadoEm" = NOW()
            """,
            linhas,
        )
        conn.commit()
    return len(linhas)


def carregar_calibracao(ativo: str, timeframe: Timeframe) -> dict[str, tuple[float, int]]:
    """Alimenta `padroes.CALIBRACAO` no boot do serviço.

    É o que faz o motor usar evidência em vez do prior do ebook assim que existir
    histórico medido.
    """
    with conexao() as conn, conn.cursor() as cur:
        cur.execute(
            """
            SELECT "padraoId", "taxaAcerto", ocorrencias, "expectanciaR"
            FROM calibracoes_padrao
            WHERE ativo = %s AND timeframe = %s AND suficiente = true
            """,
            (ativo, timeframe.name),
        )
        return {
            linha[0]: (float(linha[1]), int(linha[2]), float(linha[3]))
            for linha in cur.fetchall()
        }


def sinais_para_acompanhar(ativo: str) -> list[dict[str, Any]]:
    """Sinais vivos ou recém-encerrados, com os marcos que já foram comentados.

    Traz os encerrados de hoje junto porque o marco `desfecho` só existe depois de o sinal
    fechar — filtrar por status aberto perderia exatamente o comentário mais útil, que é o
    que fecha a conta da operação.
    """
    with conexao() as conn, conn.cursor() as cur:
        cur.execute(
            """
            SELECT s.id, s.ativo, s."padraoNome", s.direcao::text, s.status::text,
                   s.entrada, s.stop, s.alvo, s."riscoPontos", s.ts, s."precoSaida", s."resultadoR",
                   COALESCE(
                       ARRAY_AGG(a.marco) FILTER (WHERE a.marco IS NOT NULL),
                       ARRAY[]::text[]
                   ) AS marcos
            FROM sinais s
            LEFT JOIN acompanhamentos_sinal a ON a."sinalId" = s.id
            WHERE s.ativo = %s
              AND (s.status IN ('ABERTO', 'ACIONADO') OR s."fechadoEm" >= %s)
            GROUP BY s.id
            ORDER BY s.ts DESC
            """,
            (ativo, datetime.now().replace(hour=0, minute=0, second=0, microsecond=0)),
        )
        colunas = [d[0] for d in cur.description]
        return [dict(zip(colunas, linha, strict=False)) for linha in cur.fetchall()]


def ultima_leitura(sinal_id: str) -> str | None:
    """O texto do último marco comentado — vai no prompt para o modelo não se repetir."""
    with conexao() as conn, conn.cursor() as cur:
        cur.execute(
            'SELECT leitura FROM acompanhamentos_sinal WHERE "sinalId" = %s '
            "ORDER BY \"criadoEm\" DESC LIMIT 1",
            (sinal_id,),
        )
        linha = cur.fetchone()
        return linha[0] if linha else None


def gravar_acompanhamento(
    sinal_id: str, comentario: dict[str, Any], progresso_r: float, volume_relativo: float
) -> bool:
    """Grava um comentário de marco. Devolve `False` se aquele marco já existia.

    `ON CONFLICT DO NOTHING` na chave `(sinalId, marco)` é a trava que impede o
    `meio_caminho` de virar spam: o preço oscila em torno da metade do caminho justamente
    quando está na metade do caminho, e sem isto cada oscilação viraria uma chamada de LLM.
    """
    with conexao() as conn, conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO acompanhamentos_sinal
                (id, "sinalId", marco, leitura, atencao, "progressoR",
                 "volumeRelativo", modelo, tokens)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT ("sinalId", marco) DO NOTHING
            """,
            (
                str(uuid.uuid4()),
                sinal_id,
                comentario["marco"],
                comentario.get("leitura", ""),
                comentario.get("atencao", ""),
                round(progresso_r, 4),
                round(volume_relativo, 3),
                comentario.get("modelo", "?"),
                int(comentario.get("tokens", 0)),
            ),
        )
        return cur.rowcount > 0


def gravar_fluxo(ativo: str, timeframe: Timeframe, candles: list[Any]) -> int:
    """Persiste a agressão consolidada. Upsert por `(ativo, timeframe, ts)`.

    Sobrescreve em vez de ignorar conflito, ao contrário de `gravar_sinais`: o candle vivo
    é regravado a cada ciclo e a leitura mais recente é a mais completa. Um sinal é uma
    decisão congelada; fluxo é uma contagem que só cresce até o candle fechar.
    """
    if not candles:
        return 0

    with conexao() as conn, conn.cursor() as cur:
        for c in candles:
            cur.execute(
                """
                INSERT INTO fluxo_candles
                    (ativo, timeframe, ts, "volumeCompra", "volumeVenda", negocios, fonte)
                VALUES (%s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (ativo, timeframe, ts) DO UPDATE SET
                    "volumeCompra" = EXCLUDED."volumeCompra",
                    "volumeVenda"  = EXCLUDED."volumeVenda",
                    negocios       = EXCLUDED.negocios,
                    fonte          = EXCLUDED.fonte
                """,
                (
                    ativo,
                    timeframe.name,
                    c.ts,
                    c.volume_compra,
                    c.volume_venda,
                    c.negocios,
                    c.fonte.value,
                ),
            )
        return len(candles)


def ler_fluxo(ativo: str, timeframe: Timeframe, limite: int = 60) -> list[Any]:
    """Os últimos `FluxoCandle` do ativo, do mais antigo para o mais novo.

    Devolve lista vazia quando não há fluxo — e isso é estado normal, não erro: nem toda
    corretora entrega tick a tick, e o motor opera sem essa camada.
    """
    from .fluxo import FluxoCandle, FonteAgressao

    with conexao() as conn, conn.cursor() as cur:
        cur.execute(
            """
            SELECT f.ts, f."volumeCompra", f."volumeVenda", f.negocios, f.fonte,
                   c.abertura, c.maxima, c.minima, c.fechamento
            FROM fluxo_candles f
            LEFT JOIN candles c
              ON c.ativo = f.ativo AND c.timeframe = f.timeframe AND c.ts = f.ts
            WHERE f.ativo = %s AND f.timeframe = %s
            ORDER BY f.ts DESC
            LIMIT %s
            """,
            (ativo, timeframe.name, limite),
        )
        linhas = cur.fetchall()

    saida = []
    for ts, compra, venda, negocios, fonte, ab, mx, mn, fc in reversed(linhas):
        saida.append(
            FluxoCandle(
                ts=ts,
                volume_compra=float(compra),
                volume_venda=float(venda),
                negocios=int(negocios),
                fonte=FonteAgressao(fonte),
                preco_abertura=float(ab or 0.0),
                preco_maxima=float(mx or 0.0),
                preco_minima=float(mn or 0.0),
                preco_fechamento=float(fc or 0.0),
            )
        )
    return saida


def estado_do_dia(ativo: str, capital: float) -> Any:
    """Reconstrói o `EstadoDoDia` a partir do que já foi operado hoje.

    Existe porque os limites de risco — perda diária máxima e teto de trades — só valiam
    no **backtest**. O caminho ao vivo chamava `montar()` sem `estado`, então o motor
    seguia emitindo sinal depois do sétimo trade e depois de estourar a perda do dia.

    Sai do banco e não de memória de propósito: o coletor reinicia, o container reinicia,
    e o operador não. Um limite de risco que zera quando o processo cai não é limite.
    """
    from .decisao import EstadoDoDia

    hoje = datetime.now().replace(hour=0, minute=0, second=0, microsecond=0)
    with conexao() as conn, conn.cursor() as cur:
        cur.execute(
            """
            SELECT COALESCE(SUM(
                       CASE WHEN "resultadoPontos" IS NULL THEN 0
                            ELSE "resultadoPontos" * contratos END), 0),
                   COUNT(*)
            FROM sinais
            WHERE ativo = %s AND ts >= %s AND status IN ('ALVO', 'STOP')
            """,
            (ativo, hoje),
        )
        pontos, trades = cur.fetchone()

    from .instrumentos import resolver

    inst = resolver(ativo)
    estado = EstadoDoDia(dia=hoje.date(), capital=capital)
    estado.resultado_reais = float(pontos or 0.0) * inst.valor_ponto
    estado.trades = int(trades or 0)
    return estado
