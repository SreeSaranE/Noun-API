import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useTheme } from "../../theme/ThemeContext";
import { fonts, radius, spacing } from "../../theme/tokens";

export interface SidebarRowProps {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  active?: boolean;
  onPress: () => void;
}

export const SidebarRow: React.FC<SidebarRowProps> = ({
  icon,
  label,
  active = false,
  onPress,
}) => {
  const { colors } = useTheme();

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      style={({ pressed }) => [
        styles.row,
        active && { backgroundColor: colors.surface },
        pressed && styles.pressedRow,
      ]}
    >
      <Ionicons
        name={icon}
        size={19}
        color={active ? colors.text : colors.textSecondary}
        style={styles.rowIcon}
      />
      <Text
        style={[
          styles.rowLabel,
          {
            color: active ? colors.text : colors.textSecondary,
            fontFamily: active ? fonts.semiBold : fonts.medium,
          },
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
      {active ? (
        <View style={[styles.activeDot, { backgroundColor: colors.text }]} />
      ) : null}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 44,
    paddingHorizontal: spacing.md - 2,
    marginHorizontal: spacing.sm + 4,
    marginVertical: 2,
    borderRadius: radius.md,
  },
  pressedRow: {
    opacity: 0.65,
  },
  rowIcon: {
    width: 22,
    marginRight: spacing.sm + 4,
    textAlign: "center",
  },
  rowLabel: {
    flex: 1,
    fontSize: 15,
    letterSpacing: -0.1,
  },
  activeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
});
