import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSidebar } from "../../context/SidebarContext";
import { useTopBarState } from "../../context/TopBarContext";
import { useTheme } from "../../theme/ThemeContext";
import { spacing, type } from "../../theme/tokens";
import { Button } from "../ui/Button";

export function TopBar() {
  const { colors } = useTheme();
  const { openSidebar } = useSidebar();
  const config = useTopBarState();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const handleBack =
    config.onBack ??
    (() => {
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace("/");
      }
    });

  const isMinimal = Boolean(config.minimal);

  return (
    <View
      style={[
        styles.wrapper,
        {
          paddingTop: insets.top,
          backgroundColor: isMinimal ? colors.background : colors.grouped,
          borderBottomColor: isMinimal ? "transparent" : colors.separator,
          borderBottomWidth: isMinimal ? 0 : StyleSheet.hairlineWidth,
        },
      ]}
    >
      <View style={styles.container}>
        {config.showBack ? (
          <Pressable
            onPress={handleBack}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            style={({ pressed }) => [styles.iconBtn, { opacity: pressed ? 0.5 : 1 }]}
          >
            <Ionicons name="chevron-back" size={24} color={colors.text} />
          </Pressable>
        ) : (
          <Pressable
            onPress={openSidebar}
            accessibilityRole="button"
            accessibilityLabel="Open menu"
            style={({ pressed }) => [styles.iconBtn, { opacity: pressed ? 0.5 : 1 }]}
          >
            {isMinimal ? (
              <View style={styles.minimalMenu}>
                <View style={[styles.minimalMenuBar, { backgroundColor: colors.text }]} />
                <View style={[styles.minimalMenuBar, { backgroundColor: colors.text }]} />
              </View>
            ) : (
              <Ionicons name="menu-outline" size={24} color={colors.text} />
            )}
          </Pressable>
        )}

        <View style={styles.textCol}>
          {!isMinimal ? (
            <>
              <Text style={[type.headline, { color: colors.text }]} numberOfLines={1}>
                {config.title}
              </Text>
              {config.subtitle ? (
                <Text style={[type.caption, { color: colors.textSecondary }]} numberOfLines={1}>
                  {config.subtitle}
                </Text>
              ) : null}
            </>
          ) : null}
        </View>

        {isMinimal && config.statusLabel ? (
          <Pressable
            onPress={config.onStatusPress}
            disabled={!config.onStatusPress}
            accessibilityRole={config.onStatusPress ? "button" : "text"}
            accessibilityLabel={`Gateway status: ${config.statusLabel}`}
            style={({ pressed }) => [
              styles.statusPill,
              { opacity: pressed && config.onStatusPress ? 0.6 : 1 },
            ]}
          >
            <View
              style={[
                styles.statusDot,
                { backgroundColor: config.statusColor || colors.success },
              ]}
            />
            <Text style={[styles.statusText, { color: colors.text }]}>
              {config.statusLabel}
            </Text>
          </Pressable>
        ) : null}

        {config.actions && config.actions.length > 0 ? (
          <View style={styles.actions}>
            {config.actions.map((action) =>
              action.label ? (
                <Button
                  key={action.key}
                  title={action.label}
                  size="sm"
                  variant={action.tone === "danger" ? "danger" : "primary"}
                  disabled={action.disabled}
                  onPress={action.onPress}
                />
              ) : action.icon ? (
                <Pressable
                  key={action.key}
                  onPress={action.onPress}
                  disabled={action.disabled}
                  accessibilityRole="button"
                  accessibilityLabel={action.accessibilityLabel || action.key}
                  style={({ pressed }) => [
                    styles.actionIconBtn,
                    { opacity: action.disabled ? 0.4 : pressed ? 0.6 : 1 },
                  ]}
                >
                  <Ionicons
                    name={action.icon}
                    size={20}
                    color={action.tone === "danger" ? colors.danger : colors.text}
                  />
                </Pressable>
              ) : null
            )}
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  container: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 52,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    gap: spacing.sm,
  },
  iconBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: -spacing.xs,
  },
  textCol: {
    flex: 1,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  actionIconBtn: {
    padding: spacing.xs,
    alignItems: "center",
    justifyContent: "center",
  },
  minimalMenu: {
    width: 20,
    gap: 5,
    justifyContent: "center",
  },
  minimalMenuBar: {
    height: 1.75,
    width: 18,
    borderRadius: 1,
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusText: {
    fontSize: 13,
    fontWeight: "500",
  },
});
