/*
  Warnings:

  - You are about to drop the `attempts` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropForeignKey
ALTER TABLE "attempts" DROP CONSTRAINT "attempts_user_id_fkey";

-- DropTable
DROP TABLE "attempts";
