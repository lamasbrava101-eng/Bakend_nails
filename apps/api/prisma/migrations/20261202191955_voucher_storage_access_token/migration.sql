/*
  Warnings:

  - You are about to drop the column `voucher_url` on the `appointments` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "appointments" DROP COLUMN "voucher_url",
ADD COLUMN     "access_token_hash" TEXT;
