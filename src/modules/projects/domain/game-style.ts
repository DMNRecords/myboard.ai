export const gameVisualStyleOptions = [
  { id: "classic", title: "Классика", icon: "♔" },
  { id: "retro", title: "Ретро", icon: "✺" },
  { id: "comic", title: "Мультик", icon: "☻" },
  { id: "anime", title: "Аниме", icon: "✧" },
  { id: "future", title: "Футуризм", icon: "◌" },
  { id: "noir", title: "Нуар", icon: "◐" },
  { id: "fantasy", title: "Фэнтези", icon: "✦" },
  { id: "mystic", title: "Мистика", icon: "◒" }
] as const;

export type GameVisualStyle = (typeof gameVisualStyleOptions)[number]["id"];

export function isGameVisualStyle(value: string): value is GameVisualStyle {
  return gameVisualStyleOptions.some((style) => style.id === value);
}

export function getGameVisualStyleTitle(value: string | null | undefined): string {
  return gameVisualStyleOptions.find((style) => style.id === value)?.title ?? "Классика";
}
