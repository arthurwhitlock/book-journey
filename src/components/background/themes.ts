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
  /** A Book Journey Plus room: only members can pick it. */
  plus?: boolean;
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
  {
    id: "midnight",
    name: "Midnight",
    orb1: "#8aa6ff",
    plus: true,
    dark: {
      wall: "#0b0f1c",
      shelf: "#1b2236",
      lamp: "#a9c1ff",
      spines: ["#24345e", "#5a2d4f", "#2f4f5a", "#6b5a2a", "#3b2a5c", "#1f2a3a", "#7a6a9a", "#30405f"],
      wash: "rgba(8, 11, 22, 0.6)",
    },
    light: {
      wall: "#e4e8f3",
      shelf: "#a9b2c8",
      lamp: "#d7e2ff",
      spines: ["#5d6f9e", "#9a6a8f", "#6a8f9a", "#b7a46a", "#7d6a9e", "#6a7488", "#a79ac4", "#6f7f9f"],
      wash: "rgba(240, 243, 250, 0.8)",
    },
  },
  {
    id: "rosewood",
    name: "Rosewood",
    orb1: "#e08a8a",
    plus: true,
    dark: {
      wall: "#1a0e10",
      shelf: "#3a1c1f",
      lamp: "#ffb1a1",
      spines: ["#6e2a33", "#3d2a3a", "#7a4a3a", "#2f3a3a", "#5a3045", "#8a5a4a", "#4a2228", "#6a5a50"],
      wash: "rgba(20, 10, 12, 0.6)",
    },
    light: {
      wall: "#f4e6e4",
      shelf: "#c99a94",
      lamp: "#ffd6cc",
      spines: ["#b06a72", "#8a6a80", "#c08a76", "#6f8a8a", "#a7708a", "#cf9a86", "#9a5a62", "#ab9a90"],
      wash: "rgba(250, 242, 241, 0.8)",
    },
  },
  {
    id: "sage",
    name: "Sage",
    orb1: "#9cc39a",
    plus: true,
    dark: {
      wall: "#0f1512",
      shelf: "#2a3328",
      lamp: "#e8f0c8",
      spines: ["#3f5a45", "#6a5a3a", "#2f4a50", "#5a4a5a", "#7a8a5a", "#2a3a30", "#8a7a5a", "#4a5a4a"],
      wash: "rgba(12, 17, 14, 0.58)",
    },
    light: {
      wall: "#edf1e8",
      shelf: "#b4bfa4",
      lamp: "#f4f8e0",
      spines: ["#7e9a84", "#ab9a74", "#6f8a90", "#9a8a9a", "#a9b98a", "#6f8070", "#c2b28c", "#8a9a8a"],
      wash: "rgba(246, 248, 242, 0.82)",
    },
  },
  {
    id: "ember",
    name: "Ember",
    orb1: "#ff8a3d",
    plus: true,
    dark: {
      wall: "#140b07",
      shelf: "#2e1609",
      lamp: "#ff7a2e",
      spines: ["#7a2a12", "#4a1f10", "#8a5a1a", "#2a2a2a", "#5a1a1a", "#9a6a2a", "#3a2418", "#6a3a1a"],
      wash: "rgba(18, 9, 5, 0.6)",
    },
    light: {
      wall: "#f6e7da",
      shelf: "#c9926a",
      lamp: "#ffc48f",
      spines: ["#c0623e", "#9a5a3e", "#c99a4a", "#7a7a7a", "#ab5a4a", "#d6a466", "#8a6650", "#b97a4e"],
      wash: "rgba(251, 243, 235, 0.8)",
    },
  },
];

export const DEFAULT_THEME_ID = "library";
