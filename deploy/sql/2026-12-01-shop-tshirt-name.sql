-- Shop: the T-shirt is "Hero T-shirt" (matches Hero Sweatshirt / Hero Hoodie). Only if still the old name,
-- so an admin's own renaming is kept. Safe to run more than once.
UPDATE products
SET name = 'Hero T-shirt',
    description = 'A soft cotton T-shirt with a character from your child''s story — and their name.'
WHERE slug = 'hero_apparel' AND name = 'HeroKids Universe Apparel';
