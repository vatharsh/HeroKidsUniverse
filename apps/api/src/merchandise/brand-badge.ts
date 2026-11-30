import { readFileSync } from 'fs';
import { join } from 'path';

let cached: Buffer | null | undefined;

/**
 * The round HeroKids Universe badge (src/assets/brand-badge.png, copied into dist by nest-cli) printed
 * small on every product. Null if the file is missing — products still print, just without it.
 */
export function brandBadge(): Buffer | null {
  if (cached !== undefined) return cached;
  try {
    cached = readFileSync(join(__dirname, '..', 'assets', 'brand-badge.png'));
  } catch {
    cached = null;
  }
  return cached;
}
