export function formatCountLabel(count, singular, plural) {
  const numericCount = Number(count);
  return `${numericCount} ${numericCount === 1 ? singular : plural}`;
}
