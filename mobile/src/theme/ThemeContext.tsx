import React, { createContext, useContext, useMemo } from "react";
import { useColorScheme } from "react-native";
import { ColorScheme, Colors, palettes } from "./tokens";

interface ThemeContextValue {
  colors: Colors;
  scheme: ColorScheme;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const scheme: ColorScheme = systemScheme === "dark" ? "dark" : "light";

  const value = useMemo(
    () => ({
      colors: palettes[scheme],
      scheme,
    }),
    [scheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme must be used inside ThemeProvider");
  }
  return ctx;
}
