import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * One checkout per user and cart contents. A second Idempotency-Key on the
 * same items must not insert a second order.
 */
export class CheckoutHash1726800000000 implements MigrationInterface {
  name = 'CheckoutHash1726800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "orders"
        ADD COLUMN "checkout_hash" char(64)
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "orders_user_checkout_uidx"
        ON "orders" ("user_id", "checkout_hash")
        WHERE "checkout_hash" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "orders_user_checkout_uidx"`);
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN IF EXISTS "checkout_hash"`);
  }
}
