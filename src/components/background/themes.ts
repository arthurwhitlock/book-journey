/** One look of the room behind the app: its wall, its shelves, its books and its lamp. */
export type RoomPalette = {
  /** Wall behind the shelves */
  wall: string;
  /** Shelf boards and the inside of the bookcase */
  shelf: string;
  /** Lamp light falling on the room */
  lamp: string;
  /** Book spine colors */
  spines: string[];
  /** Page wash over the room, so text on top stays easy to read */
  wash: string;
};

export type BackgroundTheme = {
  id: string;
  name: string;
  dark: RoomPalette;
  light: RoomPalette;
  /** Accent for small details (the room's lamp light, kept for older callers). */
  orb1: string;
};

export const BACKGROUND_THEMES: BackgroundTheme[] = [
  {
    id: "library",
    name: "Library",
    orb1: "#c8843a",
    dark: {
      wall: "#17110c",
      shelf: "#2b1b10",
      lamp: "#ffb25e",
      spines: ["#5c2420", "#2f3b29", "#1f2a3a", "#6a4a20", "#43283a", "#2a2522", "#7b5a2b", "#3c1d14", "#51462f"],
      wash: "rgba(16, 11, 8, 0.58)",
    },
    light: {
      wall: "#efe6d6",
      shelf: "#c9ab82",
      lamp: "#ffd9a0",
      spines: ["#a2584b", "#6f8063", "#5d6f88", "#b8924f", "#8a6478", "#7b6f66", "#c4a066", "#8c5a44", "#9b9070"],
      wash: "rgba(248, 242, 231, 0.8)",
    },
  },
  {
    id: "study",
    name: "Study",
    orb1: "#c9a14a",
    dark: {
      wall: "#0f1712",
      shelf: "#24180f",
      lamp: "#f2c66d",
      spines: ["#1e3a2c", "#4d1f22", "#2a2f3f", "#5c4a22", "#163126", "#3a2c1c", "#2c2c28", "#5a3b2a"],
      wash: "rgba(10, 15, 12, 0.6)",
    },
    light: {
      wall: "#e7ebe1",
      shelf: "#b99a72",
      lamp: "#f6dfa4",
      spines: ["#5f7d6a", "#9c5a5c", "#6a7088", "#b69b5e", "#4f6f60", "#937458", "#7f7d72", "#ab7a5e"],
      wash: "rgba(244, 246, 239, 0.8)",
    },
  },
  {
    id: "attic",
    name: "Attic",
    orb1: "#b98d55",
    dark: {
      wall: "#1c1a17",
      shelf: "#3a2e22",
      lamp: "#ffe3b8",
      spines: ["#4a4a52", "#5b4636", "#3d4a4f", "#6b5b3e", "#54404a", "#3f3a33", "#606b5a"],
      wash: "rgba(22, 20, 18, 0.58)",
    },
    light: {
      wall: "#f5f0e7",
      shelf: "#dcc6a2",
      lamp: "#fff3dc",
      spines: ["#9ea3ad", "#b8a088", "#8fa1a6", "#cdb98e", "#ad95a1", "#a59d91", "#a9b59f"],
      wash: "rgba(251, 248, 242, 0.82)",
    },
  },
  {
    id: "cafe",
    name: "Café",
    orb1: "#d4793a",
    dark: {
      wall: "#1d1110",
      shelf: "#331f15",
      lamp: "#ff9e52",
      spines: ["#2b4a4a", "#7a3a22", "#7a6322", "#3a2433", "#244034", "#5a2a20", "#4a4a3a", "#6e4a2e"],
      wash: "rgba(20, 12, 10, 0.6)",
    },
    light: {
      wall: "#f1e4d8",
      shelf: "#c79f7d",
      lamp: "#ffd3a8",
      spines: ["#6f9b98", "#c2775a", "#c7ad60", "#93708a", "#6d9682", "#b06c5c", "#a29b80", "#b98a63"],
      wash: "rgba(249, 241, 233, 0.8)",
    },
  },
];

export const DEFAULT_THEME_ID = "library";
