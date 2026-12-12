export function fieldLayout(width: number, height: number) {
  const portrait = width < height * .88
  return {
    x: width * (portrait ? .53 : .696), y: height * (portrait ? .294 : .456),
    scale: portrait ? Math.min(width / 603, height / 930) : Math.min(width / 1360, height / 740),
    portrait,
  }
}
