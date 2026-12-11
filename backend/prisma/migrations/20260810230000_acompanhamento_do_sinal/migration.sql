-- CreateTable
CREATE TABLE "acompanhamentos_sinal" (
    "id" TEXT NOT NULL,
    "sinalId" TEXT NOT NULL,
    "marco" TEXT NOT NULL,
    "leitura" TEXT NOT NULL,
    "atencao" TEXT NOT NULL,
    "progressoR" DECIMAL(8,4) NOT NULL,
    "volumeRelativo" DECIMAL(8,3) NOT NULL,
    "modelo" TEXT NOT NULL,
    "tokens" INTEGER NOT NULL DEFAULT 0,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "acompanhamentos_sinal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "acompanhamentos_sinal_sinalId_criadoEm_idx" ON "acompanhamentos_sinal"("sinalId", "criadoEm");

-- CreateIndex
CREATE UNIQUE INDEX "acompanhamentos_sinal_sinalId_marco_key" ON "acompanhamentos_sinal"("sinalId", "marco");

-- AddForeignKey
ALTER TABLE "acompanhamentos_sinal" ADD CONSTRAINT "acompanhamentos_sinal_sinalId_fkey" FOREIGN KEY ("sinalId") REFERENCES "sinais"("id") ON DELETE CASCADE ON UPDATE CASCADE;

