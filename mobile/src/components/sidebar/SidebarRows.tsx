import React from "react";
import { Pressable, StyleSheet, Text } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useTheme } from "../../theme/ThemeContext";
import { radius, spacing, type } from "../../theme/tokens";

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
        size={20}
        color={active ? colors.accent : colors.textSecondary}
        style={styles.rowIcon}
      />
      <Text
        style={[
          type.label,
          styles.rowLabel,
          { color: active ? colors.accent : colors.text },
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 44,
    paddingHorizontal: spacing.md,
    marginHorizontal: spacing.sm,
    marginVertical: 2,
    borderRadius: radius.sm,
  },
  pressedRow: {
    opacity: 0.65,
  },
  rowIcon: {
    width: 24,
    marginRight: spacing.sm + 2,
    textAlign: "center",
  },
  rowLabel: {
    flex: 1,
  },
});
