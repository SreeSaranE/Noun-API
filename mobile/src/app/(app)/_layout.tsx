import React from "react";
import { View } from "react-native";
import { Stack } from "expo-router";
import { Sidebar } from "../../components/sidebar/Sidebar";
import { SidebarProvider, useSidebar } from "../../context/SidebarContext";
import { useTheme } from "../../theme/ThemeContext";

function AppShell() {
  const { colors } = useTheme();
  const { visible, closeSidebar } = useSidebar();

  return (
    <View style={{ flex: 1, backgroundColor: colors.grouped }}>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.grouped },
        }}
      />
      <Sidebar visible={visible} onClose={closeSidebar} />
    </View>
  );
}

export default function AppLayout() {
  return (
    <SidebarProvider>
      <AppShell />
    </SidebarProvider>
  );
}
