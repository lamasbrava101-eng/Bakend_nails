/*
  Warnings:

  - You are about to drop the column `deleted_at` on the `nail_lengths` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "catalog_effects" ADD COLUMN     "sort_order" SERIAL NOT NULL;

-- AlterTable
ALTER TABLE "catalog_services" ADD COLUMN     "sort_order" SERIAL NOT NULL;

-- AlterTable
ALTER TABLE "nail_lengths" DROP COLUMN "deleted_at",
ADD COLUMN     "sort_order" SERIAL NOT NULL;
