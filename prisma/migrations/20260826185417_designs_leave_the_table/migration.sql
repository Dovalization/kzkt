-- DropForeignKey
ALTER TABLE "designs" DROP CONSTRAINT "designs_user_id_fkey";

-- DropForeignKey
ALTER TABLE "design_history" DROP CONSTRAINT "design_history_design_id_fkey";

-- DropForeignKey
ALTER TABLE "design_history" DROP CONSTRAINT "design_history_author_id_fkey";

-- DropTable
DROP TABLE "designs";

-- DropTable
DROP TABLE "design_history";

