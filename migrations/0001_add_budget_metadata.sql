-- Additive, backward-compatible migration for 60/10/20/10 budget metadata (2026-12+)
-- Existing rows remain untouched with NULL values (handled by frontend fallback classifier).
ALTER TABLE transactions ADD COLUMN incomeKind TEXT;
ALTER TABLE transactions ADD COLUMN budgetBucket TEXT;
ALTER TABLE transactions ADD COLUMN allocationMonth TEXT;
