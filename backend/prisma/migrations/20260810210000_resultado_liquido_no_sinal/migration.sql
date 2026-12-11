-- Resultado líquido de custo, calculado pelo motor e apenas LIDO pelo backend.
--
-- O backend recalculava a expectância por conta própria (`ALVO -> +rr`, `STOP -> -1`),
-- o que diverge do motor em três frentes: usa o R:R planejado em vez do resultado que
-- aconteceu, assume preenchimento exato no alvo e no stop, e não desconta custo nenhum.
-- Era o número que a tela chamava de "expectância medida".
--
-- Quem sabe converter pontos em reais é `instrumentos.py` — um ponto de WDO vale 50x um
-- de WIN — e duplicar essa tabela no Node é a receita de duas implementações divergindo.
--
-- Aditivo e nulo: sinais já encerrados ficam com NULL até o backfill preencher.
ALTER TABLE "sinais" ADD COLUMN     "custoR" DECIMAL(8,4),
ADD COLUMN     "resultadoR" DECIMAL(8,4);
