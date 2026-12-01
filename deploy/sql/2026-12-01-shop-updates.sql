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

-- T-shirts use the same colours as sweatshirts and hoodies: Navy, Maroon, Grey Melange, Black, White.
-- Purple / Sky Blue / Yellow are switched off (not deleted — older orders still show them).
INSERT INTO product_attribute_values ("attributeId", value, label, "priceModifier", "metadataJson", "isActive", "sortOrder")
SELECT a.id, c.value, c.label, 0, jsonb_build_object('hex', c.hex), true, c.ord
FROM product_attributes a JOIN products p ON p.id = a."productId",
     (VALUES ('navy', 'Navy', '#1E2A4A', 0), ('maroon', 'Maroon', '#7A1F2B', 1), ('grey_melange', 'Grey Melange', '#A3A3A3', 2)) AS c(value, label, hex, ord)
WHERE p.slug = 'hero_apparel' AND a.slug = 'color'
  AND NOT EXISTS (SELECT 1 FROM product_attribute_values v WHERE v."attributeId" = a.id AND v.value = c.value);

UPDATE product_attribute_values v
SET "isActive" = (v.value IN ('navy', 'maroon', 'grey_melange', 'black', 'white')),
    "sortOrder" = CASE v.value WHEN 'navy' THEN 0 WHEN 'maroon' THEN 1 WHEN 'grey_melange' THEN 2 WHEN 'black' THEN 3 WHEN 'white' THEN 4 ELSE 9 END
FROM product_attributes a JOIN products p ON p.id = a."productId"
WHERE v."attributeId" = a.id AND p.slug = 'hero_apparel' AND a.slug = 'color';
