import React from "react";
import { StyleSheet } from "react-native";
import { Tabs } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useTheme } from "../../../theme/ThemeContext";
import { fonts } from "../../../theme/tokens";

export default function TabsLayout() {
  const { colors } = useTheme();

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.textTertiary,
        tabBarStyle: {
          backgroundColor: colors.card,
          borderTopColor: colors.separator,
          borderTopWidth: StyleSheet.hairlineWidth,
        },
        tabBarLabelStyle: {
          fontFamily: fonts.medium,
          fontSize: 11,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Overview",
          tabBarIcon: ({ focused, size }) => (
            <Ionicons
              name="stats-chart-outline"
              size={size}
              color={focused ? colors.accent : colors.textTertiary}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="providers"
        options={{
          title: "Providers",
          tabBarIcon: ({ focused, size }) => (
            <Ionicons
              name="key-outline"
              size={size}
              color={focused ? colors.accent : colors.textTertiary}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="applications"
        options={{
          title: "Apps",
          tabBarIcon: ({ focused, size }) => (
            <Ionicons
              name="apps-outline"
              size={size}
              color={focused ? colors.accent : colors.textTertiary}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="logs"
        options={{
          title: "Logs",
          tabBarIcon: ({ focused, size }) => (
            <Ionicons
              name="list-outline"
              size={size}
              color={focused ? colors.accent : colors.textTertiary}
            />
          ),
        }}
      />
    </Tabs>
  );
}
