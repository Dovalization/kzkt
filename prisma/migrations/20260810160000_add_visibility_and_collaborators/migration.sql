-- CreateEnum
CREATE TYPE "design_visibility" AS ENUM ('private', 'restricted', 'public');

-- CreateEnum
CREATE TYPE "collaborator_role" AS ENUM ('viewer', 'editor');

-- AlterTable
ALTER TABLE "designs" ADD COLUMN     "public_role" "collaborator_role",
ADD COLUMN     "visibility" "design_visibility" NOT NULL DEFAULT 'private';

-- CreateTable
CREATE TABLE "design_collaborators" (
    "id" TEXT NOT NULL,
    "design_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role" "collaborator_role" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "design_collaborators_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "design_collaborators_user_id_idx" ON "design_collaborators"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "design_collaborators_design_id_user_id_key" ON "design_collaborators"("design_id", "user_id");

-- AddForeignKey
ALTER TABLE "design_collaborators" ADD CONSTRAINT "design_collaborators_design_id_fkey" FOREIGN KEY ("design_id") REFERENCES "designs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_collaborators" ADD CONSTRAINT "design_collaborators_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
