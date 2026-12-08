export const DEFAULT_PRIMARY_COLOR = '#007aff';

export function normalizePrimaryColor(color) {
  return typeof color === 'string' && /^#[\da-f]{6}$/i.test(color)
    ? color.toLowerCase()
    : DEFAULT_PRIMARY_COLOR;
}

function getChannels(color) {
  return [1, 3, 5].map((index) => Number.parseInt(color.slice(index, index + 2), 16));
}

function getLuminance(color) {
  const [red, green, blue] = getChannels(color).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return (0.2126 * red) + (0.7152 * green) + (0.0722 * blue);
}

function getContrastAgainstWhite(color) {
  return 1.05 / (getLuminance(color) + 0.05);
}

function darkenColor(color, factor = 0.82) {
  return `#${getChannels(color)
    .map((channel) => Math.round(channel * factor).toString(16).padStart(2, '0'))
    .join('')}`;
}

function getContrastingTextColor(color) {
  const luminance = getLuminance(color);
  const contrastWithWhite = 1.05 / (luminance + 0.05);
  return contrastWithWhite >= 4 ? '#ffffff' : '#000000';
}

function getReadablePrimaryText(color) {
  let readableColor = color;
  let attempts = 0;
  while (getContrastAgainstWhite(readableColor) < 4.5 && attempts < 24) {
    readableColor = darkenColor(readableColor, 0.9);
    attempts += 1;
  }
  return readableColor;
}

export function getPrimaryColorStyle(color) {
  const primary = normalizePrimaryColor(color);
  const primaryDark = darkenColor(primary);

  return {
    '--primary': primary,
    '--primary-dark': primaryDark,
    '--primary-text': getReadablePrimaryText(primary),
    '--primary-foreground': getContrastingTextColor(primary),
    '--primary-dark-foreground': getContrastingTextColor(primaryDark),
  };
}
