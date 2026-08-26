-- DropForeignKey
ALTER TABLE "design_collaborators" DROP CONSTRAINT "design_collaborators_design_id_fkey";

-- DropForeignKey
ALTER TABLE "design_collaborators" DROP CONSTRAINT "design_collaborators_user_id_fkey";

-- AlterTable
ALTER TABLE "designs" DROP COLUMN "public_role",
DROP COLUMN "visibility";

-- DropTable
DROP TABLE "design_collaborators";

-- DropEnum
DROP TYPE "design_visibility";

-- DropEnum
DROP TYPE "collaborator_role";

