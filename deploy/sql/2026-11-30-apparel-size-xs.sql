-- T-shirts: add adult size XS (between 15-16Y and S) to the size options and the size chart.
-- Safe to run more than once.
BEGIN;

-- Size option
INSERT INTO product_attribute_values ("attributeId", value, label, "priceModifier", "metadataJson", "isActive", "sortOrder")
SELECT a.id, 'XS', 'XS', 0, NULL, true, 8
FROM product_attributes a JOIN products p ON p.id = a."productId"
WHERE p.slug = 'hero_apparel' AND a.slug = 'size'
  AND NOT EXISTS (SELECT 1 FROM product_attribute_values v WHERE v."attributeId" = a.id AND v.value = 'XS');

UPDATE product_attribute_values v SET "sortOrder" = o.ord
FROM product_attributes a JOIN products p ON p.id = a."productId",
     (VALUES ('XS', 8), ('S', 9), ('M', 10), ('L', 11), ('XL', 12), ('XXL', 13)) AS o(val, ord)
WHERE v."attributeId" = a.id AND p.slug = 'hero_apparel' AND a.slug = 'size' AND v.value = o.val;

-- Size chart row (inches; cm worked out)
INSERT INTO merchandise_size_charts ("productId", "sizeLabel", "ageRange", "chestInches", "lengthInches", "shoulderInches", "chestCm", "lengthCm", "shoulderCm", "sortOrder", "isActive")
SELECT p.id, 'XS', 'Adult', 36.0, 26.0, 16.0, 91.4, 66.0, 40.6, 8, true
FROM products p
WHERE p.slug = 'hero_apparel'
  AND NOT EXISTS (SELECT 1 FROM merchandise_size_charts c WHERE c."productId" = p.id AND c."sizeLabel" = 'XS');

UPDATE merchandise_size_charts c SET "sortOrder" = o.ord
FROM products p, (VALUES ('XS', 8), ('S', 9), ('M', 10), ('L', 11), ('XL', 12), ('XXL', 13)) AS o(lbl, ord)
WHERE c."productId" = p.id AND p.slug = 'hero_apparel' AND c."sizeLabel" = o.lbl;

COMMIT;
