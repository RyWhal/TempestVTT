const hex2 = (value: number) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0');

/** Split a stored grid colour, `rgba(0,0,0,0.3)` or `#rrggbbaa`, into a colour and an opacity. */
export const parseGridColor = (color: string): { hex: string; opacity: number } => {
  const rgba = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+))?\s*\)$/i.exec(color.trim());
  if (rgba) {
    return {
      hex: `#${hex2(Number(rgba[1]))}${hex2(Number(rgba[2]))}${hex2(Number(rgba[3]))}`,
      opacity: rgba[4] === undefined ? 1 : Math.min(1, Number(rgba[4])),
    };
  }
  const hex = /^#([\da-f]{6})([\da-f]{2})?$/i.exec(color.trim());
  if (hex) return { hex: `#${hex[1].toLowerCase()}`, opacity: hex[2] ? parseInt(hex[2], 16) / 255 : 1 };
  return { hex: '#000000', opacity: 0.3 };
};

/** The column holds 20 characters, which a long rgba() does not fit. */
export const formatGridColor = (hex: string, opacity: number): string => `${hex}${hex2(opacity * 255)}`;
