/** AMZ's current orange and graphite defaults. */
export const BRAND_ORANGE = '#c84208';
export const BRAND_BLACK = '#24211e';

const LEGACY_ORANGE = /^#(?:f26522|ff6d00)$/i;
const LEGACY_SECONDARY = /^#(?:2e2e2e|0747a3)$/i;

export function migrateThemeColors(theme) {
  const colors = theme && typeof theme === 'object' ? { ...theme } : {};
  if (!colors.primary || LEGACY_ORANGE.test(String(colors.primary))) colors.primary = BRAND_ORANGE;
  if (!colors.secondary || LEGACY_SECONDARY.test(String(colors.secondary))) colors.secondary = BRAND_BLACK;
  return colors;
}
