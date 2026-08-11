-- CreateTable
CREATE TABLE "design_revisions" (
    "id" TEXT NOT NULL,
    "design_id" TEXT NOT NULL,
    "log_position" INTEGER NOT NULL,
    "author_id" TEXT,
    "command" JSONB NOT NULL,
    "label" TEXT NOT NULL,
    "undoes_log_position" INTEGER,
    "snapshot" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "design_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "design_revisions_author_id_idx" ON "design_revisions"("author_id");

-- CreateIndex
CREATE UNIQUE INDEX "design_revisions_design_id_log_position_key" ON "design_revisions"("design_id", "log_position");

-- AddForeignKey
ALTER TABLE "design_revisions" ADD CONSTRAINT "design_revisions_design_id_fkey" FOREIGN KEY ("design_id") REFERENCES "designs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_revisions" ADD CONSTRAINT "design_revisions_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

