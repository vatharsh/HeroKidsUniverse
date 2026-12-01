-- Shop: the T-shirt is "Hero T-shirt" (matches Hero Sweatshirt / Hero Hoodie). Only if still the old name,
-- so an admin's own renaming is kept. Safe to run more than once.
UPDATE products
SET name = 'Hero T-shirt',
    description = 'A soft cotton T-shirt with a character from your child''s story — and their name.'
WHERE slug = 'hero_apparel' AND name = 'HeroKids Universe Apparel';

-- Garments print on one side only (front OR back) — "Front + Back" roughly doubles the print cost.
-- Switched off, not deleted, so older orders that used it still show it.
UPDATE product_attribute_values v
SET "isActive" = false
FROM product_attributes a JOIN products p ON p.id = a."productId"
WHERE v."attributeId" = a.id AND a.slug = 'placement' AND v.value = 'front_back'
  AND p.slug IN ('hero_apparel', 'hero_sweatshirt', 'hero_hoodie');
