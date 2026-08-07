-- AlterTable
ALTER TABLE "designs" ADD COLUMN "scenario_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "designs_user_id_scenario_id_key" ON "designs"("user_id", "scenario_id");

-- CreateTable
CREATE TABLE "attempts" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "scenario_id" TEXT NOT NULL,
    "attempt" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attempts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "attempts_user_id_scenario_id_created_at_idx" ON "attempts"("user_id", "scenario_id", "created_at");

-- AddForeignKey
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
