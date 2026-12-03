import React from "react";
import { Stack } from "expo-router";
import { useTheme } from "../../../theme/ThemeContext";

export const unstable_settings = {
  anchor: "index",
};

export default function TabsGroupLayout() {
  const { colors } = useTheme();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    />
  );
}
