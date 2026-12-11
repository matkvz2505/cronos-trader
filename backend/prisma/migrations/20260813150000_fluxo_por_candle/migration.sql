-- CreateTable
CREATE TABLE "fluxo_candles" (
    "ativo" TEXT NOT NULL,
    "timeframe" TEXT NOT NULL,
    "ts" TIMESTAMP(3) NOT NULL,
    "volumeCompra" DECIMAL(16,2) NOT NULL,
    "volumeVenda" DECIMAL(16,2) NOT NULL,
    "negocios" INTEGER NOT NULL,
    "fonte" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fluxo_candles_pkey" PRIMARY KEY ("ativo","timeframe","ts")
);

-- CreateIndex
CREATE INDEX "fluxo_candles_ativo_timeframe_ts_idx" ON "fluxo_candles"("ativo", "timeframe", "ts" DESC);

