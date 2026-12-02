-- AlterTable
ALTER TABLE `pricing_configs` MODIFY `base_fare_usd` DOUBLE NOT NULL DEFAULT 0.1,
    MODIFY `km_value_usd` DOUBLE NOT NULL DEFAULT 1.1,
    MODIFY `commission_rate` DOUBLE NOT NULL DEFAULT 0.27,
    MODIFY `cancellation_fee_rate` DOUBLE NOT NULL DEFAULT 0.17;

-- AlterTable
ALTER TABLE `wallet_transactions` ADD COLUMN `fee` DOUBLE NOT NULL DEFAULT 0.0;
