import React from "react";
import { ActivityIndicator, Pressable, StyleProp, StyleSheet, Text, ViewStyle } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { radius, spacing, type } from "../../theme/tokens";

type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";
type ButtonSize = "sm" | "md";

interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function Button({
  title,
  onPress,
  variant = "primary",
  size = "md",
  disabled = false,
  loading = false,
  style,
}: ButtonProps) {
  const { colors } = useTheme();

  const bgColor =
    variant === "primary"
      ? colors.accent
      : variant === "danger"
      ? colors.danger
      : "transparent";

  const textColor =
    variant === "primary"
      ? colors.onAccent
      : variant === "danger"
      ? colors.onDanger
      : variant === "ghost"
      ? colors.textSecondary
      : colors.text;

  const borderColor =
    variant === "secondary" ? colors.separator : "transparent";

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      style={({ pressed }) => [
        styles.base,
        size === "sm" ? styles.sm : styles.md,
        {
          backgroundColor: bgColor,
          borderColor,
          borderWidth: variant === "secondary" ? StyleSheet.hairlineWidth : 0,
          opacity: disabled || loading ? 0.5 : pressed ? 0.75 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={textColor} />
      ) : (
        <Text style={[size === "sm" ? type.caption : type.label, { color: textColor, fontWeight: "600" }]}>
          {title}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.sm,
  },
  sm: {
    height: 34,
    paddingHorizontal: spacing.sm + 4,
  },
  md: {
    height: 44,
    paddingHorizontal: spacing.md,
  },
});
