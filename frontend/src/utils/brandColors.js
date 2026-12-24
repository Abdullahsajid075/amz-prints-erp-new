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

function luminance(hex) {
  const match = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(String(hex || ''));
  if (!match) return null;
  const [r, g, b] = match.slice(1).map((part) => {
    const value = parseInt(part, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Black or white, whichever reads better on this colour. */
export function textColorOn(hex) {
  return (luminance(hex) ?? 0) > 0.3 ? '#1d1d1f' : '#ffffff';
}

/** A theme colour used for headings and dark fills, or the fallback when it is too light to read. */
export function inkColor(hex, fallback = BRAND_BLACK) {
  const value = luminance(hex);
  return value !== null && value < 0.18 ? hex : fallback;
}
